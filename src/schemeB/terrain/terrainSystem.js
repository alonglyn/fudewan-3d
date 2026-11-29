import * as THREE from 'three';

export const TERRAIN_SIZE = 1200;
export const GRID_RES = 240;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

export function applyNearestPixelFilter(tex) {
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function streetCenterX(z) {
  return Math.sin(z * 0.045) * 6.5;
}

function rectSignedDist(lx, lz, minX, maxX, minZ, maxZ) {
  const dx = Math.max(minX - lx, 0, lx - maxX);
  const dz = Math.max(minZ - lz, 0, lz - maxZ);
  return Math.hypot(dx, dz);
}

export function createTerrainSystem({ scene, baseUrl }) {
  const heightGrid = new Float32Array((GRID_RES + 1) * (GRID_RES + 1));
  let baseRealElevation = 310;
  let satelliteCanvas = null;
  let currentSatTex = null;
  let terrainMesh = null;
  let plotRecords = [];

  function fallbackHeight(x, z) {
    const slope = -z * 0.17;
    const ridge = Math.sin(x * 0.015) * 10 + Math.cos(z * 0.012) * 8;
    const basin = (x * x) * 0.00018;
    return slope + ridge + basin;
  }

  for (let iz = 0; iz <= GRID_RES; iz++) {
    for (let ix = 0; ix <= GRID_RES; ix++) {
      const x = (ix / GRID_RES - 0.5) * TERRAIN_SIZE;
      const z = (iz / GRID_RES - 0.5) * TERRAIN_SIZE;
      heightGrid[iz * (GRID_RES + 1) + ix] = fallbackHeight(x, z);
    }
  }

  function sampleRawDem(x, z) {
    const u = THREE.MathUtils.clamp(x / TERRAIN_SIZE + 0.5, 0, 1) * GRID_RES;
    const v = THREE.MathUtils.clamp(z / TERRAIN_SIZE + 0.5, 0, 1) * GRID_RES;
    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const x1 = Math.min(GRID_RES, x0 + 1);
    const z1 = Math.min(GRID_RES, z0 + 1);
    const fx = u - x0;
    const fz = v - z0;
    const stride = GRID_RES + 1;
    const h00 = heightGrid[z0 * stride + x0];
    const h10 = heightGrid[z0 * stride + x1];
    const h01 = heightGrid[z1 * stride + x0];
    const h11 = heightGrid[z1 * stride + x1];
    const hx0 = h00 * (1 - fx) + h10 * fx;
    const hx1 = h01 * (1 - fx) + h11 * fx;
    return hx0 * (1 - fz) + hx1 * fz;
  }

  function getNaturalCorridorHeight(x, z) {
    const h = sampleRawDem(x, z);
    if (z > -80 && z < 80) {
      const cx = streetCenterX(z);
      const dist = Math.abs(x - cx);
      if (dist < 6.5) {
        const centerH = sampleRawDem(cx, z);
        const blend = THREE.MathUtils.smoothstep(dist, 2.2, 6.5);
        return centerH * (1 - blend) + h * blend;
      }
    }
    return h;
  }

  function worldToPlotLocal(x, z, rec) {
    const dx = x - rec.px;
    const dz = z - rec.pz;
    const c = Math.cos(rec.yaw);
    const s = Math.sin(rec.yaw);
    return {
      lx: dx * c - dz * s,
      lz: dx * s + dz * c,
    };
  }

  function evaluatePlotHeight(x, z, naturalH, forMesh = false) {
    let h = naturalH;
    for (const rec of plotRecords) {
      const { lx, lz } = worldToPlotLocal(x, z, rec);
      const minX = rec.minX;
      const maxX = rec.maxX;
      const minZ = rec.roomMinZ;
      const landingMaxZ = rec.startZ;
      const streetEndZ = rec.startZ + rec.streetLength;

      const dist = rectSignedDist(lx, lz, minX, maxX, minZ, streetEndZ);
      const skirt = 6.0;
      if (dist >= skirt) continue;

      let targetY = rec.baseTopY;
      if (lz <= landingMaxZ) {
        // Strictly flat terrace inside room [-5, 0] and front landing [0, 0.6]
        targetY = rec.baseTopY;
      } else if (lz <= streetEndZ) {
        const sDist = lz - rec.startZ;
        if (forMesh) {
          targetY = rec.baseTopY - (sDist / rec.treadDepth) * rec.rise;
        } else {
          const stepIndex = THREE.MathUtils.clamp(
            Math.ceil(sDist / rec.treadDepth),
            1,
            rec.stepCount,
          );
          targetY = rec.baseTopY - stepIndex * rec.rise;
        }
      } else {
        targetY = rec.baseTopY - rec.stepCount * rec.rise;
      }

      if (forMesh) {
        // Recess underlying DEM mesh slightly under floor slabs & stone steps so triangles never poke through
        const innerPad = rectSignedDist(lx, lz, minX - 0.6, maxX + 0.6, minZ - 0.6, streetEndZ + 0.3);
        if (innerPad <= 0) {
          targetY -= 0.28;
        } else if (innerPad < 2.2) {
          targetY -= 0.28 * (1 - innerPad / 2.2);
        }
      }

      if (dist <= 0) {
        h = targetY;
      } else {
        const t = THREE.MathUtils.smoothstep(dist, 0, skirt);
        h = targetY * (1 - t) + h * t;
      }
    }
    return h;
  }

  function getTerrainHeight(x, z) {
    const nat = getNaturalCorridorHeight(x, z);
    return evaluatePlotHeight(x, z, nat, false);
  }

  function getMeshVertexHeight(x, z) {
    const nat = getNaturalCorridorHeight(x, z);
    return evaluatePlotHeight(x, z, nat, true);
  }

  function refreshPlotElevations() {
    for (const rec of plotRecords) {
      rec.baseTopY = getNaturalCorridorHeight(rec.px, rec.pz) + rec.offsetY + rec.topY;
    }
  }

  function setPlotStamps(entries = []) {
    plotRecords = entries.map(({ stamp, prefab }) => {
      const street = prefab?.shell?.street || {
        x: [-2.8, 2.8],
        startZ: 0.6,
        topY: 0,
        length: 15,
        treadDepth: 0.6,
        rise: 0.1,
      };
      const px = stamp.position[0] || 0;
      const offsetY = stamp.position[1] || 0;
      const pz = stamp.position[2] || 0;
      const yaw = stamp.rotation?.[1] || 0;
      const stepCount = Math.max(1, Math.round(street.length / street.treadDepth));
      return {
        id: stamp.id,
        prefabId: stamp.prefabId,
        px,
        offsetY,
        pz,
        yaw,
        topY: street.topY || 0,
        minX: street.x[0],
        maxX: street.x[1],
        roomMinZ: -5.0,
        startZ: street.startZ,
        streetLength: street.length,
        treadDepth: street.treadDepth,
        rise: street.rise,
        stepCount,
        baseTopY: getNaturalCorridorHeight(px, pz) + offsetY + (street.topY || 0),
      };
    });
    buildTerrainMesh(currentSatTex);
  }

  function getPlotPlacement(stampId) {
    const rec = plotRecords.find((r) => r.id === stampId) || plotRecords[0];
    if (!rec) return null;
    return {
      x: rec.px,
      y: rec.baseTopY,
      z: rec.pz,
      yaw: rec.yaw,
      record: rec,
    };
  }

  function isInsidePlotExclusion(x, z, marginX = 3.2, marginBack = 2.2, marginFront = 1.6) {
    for (const rec of plotRecords) {
      const { lx, lz } = worldToPlotLocal(x, z, rec);
      if (
        lx >= rec.minX - marginX &&
        lx <= rec.maxX + marginX &&
        lz >= rec.roomMinZ - marginBack &&
        lz <= rec.startZ + rec.streetLength + marginFront
      ) {
        return true;
      }
    }
    return false;
  }

  function createPixelatedSatelliteTexture(sourceCanvas) {
    // Downsample to crisp PS1/HD-2D pixel grid while preserving authentic satellite colors
    const pxCanvas = document.createElement('canvas');
    pxCanvas.width = 512;
    pxCanvas.height = 512;
    const pctx = pxCanvas.getContext('2d');
    pctx.imageSmoothingEnabled = false;
    pctx.drawImage(sourceCanvas, 0, 0, 512, 512);
    const imgData = pctx.getImageData(0, 0, 512, 512);
    const d = imgData.data;
    // Subtle 5-bit PS1 color quantization for cohesive retro pixel terrain aesthetic
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(255, (d[i] & 0xf8) + 4);
      d[i + 1] = Math.min(255, (d[i + 1] & 0xf8) + 4);
      d[i + 2] = Math.min(255, (d[i + 2] & 0xf8) + 4);
    }
    pctx.putImageData(imgData, 0, 0);
    const tex = new THREE.CanvasTexture(pxCanvas);
    return applyNearestPixelFilter(tex);
  }

  function buildTerrainMesh(satTex = currentSatTex) {
    currentSatTex = satTex;
    if (terrainMesh) {
      scene.remove(terrainMesh);
      terrainMesh.geometry.dispose();
      terrainMesh.material.dispose();
    }
    const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, GRID_RES, GRID_RES);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getMeshVertexHeight(x, z));
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: satTex || null,
      color: satTex ? 0xffffff : 0x4b6344,
      roughness: 0.95,
      metalness: 0.02,
    });
    terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);
  }

  buildTerrainMesh(null);

  async function loadRealGisData({ onStatus, onRebuilt } = {}) {
    try {
      const meta = await fetch(`${baseUrl}gis/meta.json`).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      });

      const satCanvas = document.createElement('canvas');
      satCanvas.width = 768;
      satCanvas.height = 768;
      const sctx = satCanvas.getContext('2d');

      const satJobs = [];
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          satJobs.push(
            loadImage(`${baseUrl}gis/sat_16_${dx}_${dy}.jpg`).then((img) => {
              sctx.drawImage(img, dx * 256, dy * 256, 256, 256);
            }),
          );
        }
      }

      const demCanvas = document.createElement('canvas');
      demCanvas.width = 768;
      demCanvas.height = 768;
      const dctx = demCanvas.getContext('2d');

      const demJobs = [];
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          demJobs.push(
            loadImage(`${baseUrl}gis/dem_15_${dx}_${dy}.png`).then((img) => {
              dctx.drawImage(img, dx * 256, dy * 256, 256, 256);
            }),
          );
        }
      }

      await Promise.all([...satJobs, ...demJobs]);

      const satMetersPerPx = meta.z16.metersPerTile / 256;
      const satCenterPxX = (1 + meta.z16.fracX) * 256;
      const satCenterPxY = (1 + meta.z16.fracY) * 256;
      const satHalfPx = (TERRAIN_SIZE / 2) / satMetersPerPx;

      const croppedSat = document.createElement('canvas');
      croppedSat.width = 1024;
      croppedSat.height = 1024;
      const cctx = croppedSat.getContext('2d');
      cctx.drawImage(
        satCanvas,
        satCenterPxX - satHalfPx,
        satCenterPxY - satHalfPx,
        satHalfPx * 2,
        satHalfPx * 2,
        0,
        0,
        1024,
        1024,
      );
      satelliteCanvas = croppedSat;

      const satTex = createPixelatedSatelliteTexture(croppedSat);

      const demImgData = dctx.getImageData(0, 0, 768, 768).data;
      const demMetersPerPx = meta.z15.metersPerTile / 256;
      const demCenterPxX = (1 + meta.z15.fracX) * 256;
      const demCenterPxY = (1 + meta.z15.fracY) * 256;

      function decodeTerrariumPx(px, py) {
        const ix = THREE.MathUtils.clamp(Math.round(px), 0, 767);
        const iy = THREE.MathUtils.clamp(Math.round(py), 0, 767);
        const idx = (iy * 768 + ix) * 4;
        const r = demImgData[idx];
        const g = demImgData[idx + 1];
        const b = demImgData[idx + 2];
        return r * 256 + g + b / 256 - 32768;
      }

      baseRealElevation = decodeTerrariumPx(demCenterPxX, demCenterPxY);
      const rawHeights = new Float32Array((GRID_RES + 1) * (GRID_RES + 1));
      for (let iz = 0; iz <= GRID_RES; iz++) {
        for (let ix = 0; ix <= GRID_RES; ix++) {
          const wx = (ix / GRID_RES - 0.5) * TERRAIN_SIZE;
          const wz = (iz / GRID_RES - 0.5) * TERRAIN_SIZE;
          const px = demCenterPxX + wx / demMetersPerPx;
          const py = demCenterPxY + wz / demMetersPerPx;
          rawHeights[iz * (GRID_RES + 1) + ix] = decodeTerrariumPx(px, py) - baseRealElevation;
        }
      }

      const stride = GRID_RES + 1;
      for (let iz = 0; iz <= GRID_RES; iz++) {
        for (let ix = 0; ix <= GRID_RES; ix++) {
          let sum = 0;
          let cnt = 0;
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = ix + dx;
              const nz = iz + dz;
              if (nx >= 0 && nx <= GRID_RES && nz >= 0 && nz <= GRID_RES) {
                sum += rawHeights[nz * stride + nx];
                cnt++;
              }
            }
          }
          heightGrid[iz * stride + ix] = sum / cnt;
        }
      }

      refreshPlotElevations();
      buildTerrainMesh(satTex);

      onStatus?.({
        ok: true,
        text: `真实 DEM + 像素卫星图已就绪 (基准 ${Math.round(baseRealElevation)}m)`,
      });
      onRebuilt?.();
    } catch (err) {
      console.warn('GIS load fallback:', err);
      refreshPlotElevations();
      buildTerrainMesh(null);
      onStatus?.({
        ok: false,
        text: '离线山地地形模式',
      });
      onRebuilt?.();
    }
  }

  return {
    TERRAIN_SIZE,
    streetCenterX,
    getTerrainHeight,
    getNaturalCorridorHeight,
    setPlotStamps,
    getPlotPlacement,
    isInsidePlotExclusion,
    loadRealGisData,
    getBaseRealElevation: () => baseRealElevation,
    getSatelliteCanvas: () => satelliteCanvas,
  };
}
