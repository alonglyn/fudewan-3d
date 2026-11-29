import * as THREE from 'three';
import { applyNearestPixelFilter } from '../terrain/terrainSystem.js';

const POI_SHORT_LABELS = {
  gate: '🏮 老街入口',
  rouyan: '🍜 肉燕老铺',
  slogan: '🧱 阶梯古巷',
  furnace: '🔥 炼矾古炉',
  mine: '⛏️ 古矿硐口',
  pavilion: '⛰️ 山顶观景',
};

function createVillageSignTexture(title, subtitle, bg = '#2e1b10', border = '#d4a353', fg = '#f8e7c2') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px "Songti SC", "PingFang SC", serif';
  ctx.fillText(title, 128, subtitle ? 39 : 48);
  if (subtitle) {
    ctx.font = '14px "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#e6c589';
    ctx.fillText(subtitle, 128, 71);
  }
  const tex = new THREE.CanvasTexture(canvas);
  return applyNearestPixelFilter(tex);
}

function tagInspectHierarchy(rootObj, meta) {
  rootObj.userData.inspectMeta = meta;
  rootObj.userData.isPrefabInstance = true;
  rootObj.traverse((child) => {
    child.userData.instanceRoot = rootObj;
  });
}

export function createWorldBuilder({ scene, assetManager, terrainSystem, baseUrl }) {
  const villageGroup = new THREE.Group();
  const prefabWorldGroup = new THREE.Group();
  scene.add(villageGroup);
  scene.add(prefabWorldGroup);

  let worldData = null;
  const loadedPrefabs = new Map(); // prefabId -> { stamp, prefabData, rootGroup, instanceMap, lightList }
  const lanternLights = [];
  const glowingMaterials = [];
  const poiBeacons = [];
  const animHooks = {
    pinwheels: [],
    chimes: [],
    steamPuffs: [],
    embers: [],
    lanternMats: [],
    bulbMats: [],
  };

  function resetAnimHooks() {
    animHooks.pinwheels.length = 0;
    animHooks.chimes.length = 0;
    animHooks.steamPuffs.length = 0;
    animHooks.embers.length = 0;
    animHooks.lanternMats.length = 0;
    animHooks.bulbMats.length = 0;
  }

  async function loadWorldAndPrefabs() {
    const wRes = await fetch(`${baseUrl}scenes/world_fudewan.json`);
    if (!wRes.ok) throw new Error(`Failed to load world_fudewan.json: HTTP ${wRes.status}`);
    worldData = await wRes.json();

    const stampEntries = [];
    for (const stamp of worldData.plotStamps || []) {
      const pRes = await fetch(`${baseUrl}${stamp.prefabPath}`);
      if (!pRes.ok) throw new Error(`Failed to load ${stamp.prefabPath}: HTTP ${pRes.status}`);
      const prefabData = await pRes.json();
      stampEntries.push({ stamp, prefab: prefabData });
    }

    terrainSystem.setPlotStamps(stampEntries);

    resetAnimHooks();
    while (prefabWorldGroup.children.length > 0) {
      prefabWorldGroup.remove(prefabWorldGroup.children[0]);
    }
    loadedPrefabs.clear();

    for (const { stamp, prefab } of stampEntries) {
      const built = buildWalkablePrefab(stamp, prefab);
      loadedPrefabs.set(prefab.id, built);
      prefabWorldGroup.add(built.rootGroup);
    }

    rebuildSurroundingVillage();
    return { worldData, loadedPrefabs };
  }

  function buildWalkablePrefab(stamp, prefabData) {
    const rootGroup = new THREE.Group();
    rootGroup.name = `prefab_${prefabData.id}`;
    const placement = terrainSystem.getPlotPlacement(stamp.id);
    if (placement) {
      rootGroup.position.set(placement.x, placement.y, placement.z);
      rootGroup.rotation.set(stamp.rotation[0] || 0, stamp.rotation[1] || 0, stamp.rotation[2] || 0);
    }

    const shellGroup = new THREE.Group();
    shellGroup.name = 'shell';
    rootGroup.add(shellGroup);

    const instancesGroup = new THREE.Group();
    instancesGroup.name = 'instances';
    rootGroup.add(instancesGroup);

    const mats = prefabData.shell.materials;
    const paverMat = assetManager.createTiledMaterial(mats.floor, 4.5, 4.5, { roughness: 0.9 });
    const landingMat = assetManager.createTiledMaterial(mats.floor, 4.5, 0.7, { roughness: 0.9 });
    const brickOuter = assetManager.createTiledMaterial(mats.brickwork, 4.2, 2.6, { roughness: 0.9 });
    const brickSide = assetManager.createTiledMaterial(mats.brickwork, 3.8, 2.6, { roughness: 0.9 });
    const plasterInner = assetManager.createTiledMaterial(mats.plaster, 4.0, 2.4, { roughness: 0.92 });
    const plinthMat = assetManager.createTiledMaterial(mats.plinth, 5.0, 2.5, { roughness: 0.95 });
    const timberMat = assetManager.createTiledMaterial(mats.timber, 2.2, 2.4, { roughness: 0.85 });
    const roofTileMat = assetManager.createTiledMaterial(mats.roof, 5.5, 3.6, { roughness: 0.82 });
    const darkBeamMat = new THREE.MeshStandardMaterial({ color: '#3b2819', roughness: 0.88 });

    const addShellMesh = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      shellGroup.add(m);
      return m;
    };

    // 1. Deep Rubble Plinth Foundation + Walkable Bluestone Room Floor & Front Landing (top surface strictly at y = 0)
    addShellMesh(new THREE.BoxGeometry(6.1, 4.8, 6.0), plinthMat, 0, -2.54, -2.2);
    addShellMesh(new THREE.BoxGeometry(5.64, 0.14, 5.02), paverMat, 0, -0.07, -2.5);
    addShellMesh(new THREE.BoxGeometry(5.64, 0.14, 0.62), landingMat, 0, -0.07, 0.3);

    // 2. Back Wall (interior face at z = -5.004 so decals at z = -5 never z-fight)
    const wallH = 3.05;
    const wallT = 0.2;
    addShellMesh(
      new THREE.BoxGeometry(6.0, wallH, wallT),
      [brickOuter, brickOuter, brickOuter, brickOuter, plasterInner, brickOuter],
      0,
      wallH / 2,
      -5.004 - wallT / 2,
    );
    // Lower dark wooden wainscot / skirting along back wall
    addShellMesh(new THREE.BoxGeometry(5.6, 0.12, 0.015), darkBeamMat, 0, 0.06, -5.002);

    // 3. Left Wall (interior face at x = -2.804)
    addShellMesh(
      new THREE.BoxGeometry(wallT, wallH, 5.04),
      [plasterInner, brickSide, brickSide, brickSide, brickSide, brickSide],
      -2.804 - wallT / 2,
      wallH / 2,
      -2.5,
    );

    // 4. Right Wall (interior face at x = +2.804)
    addShellMesh(
      new THREE.BoxGeometry(wallT, wallH, 5.04),
      [brickSide, plasterInner, brickSide, brickSide, brickSide, brickSide],
      2.804 + wallT / 2,
      wallH / 2,
      -2.5,
    );

    // 5. Front Facade (exterior face at z = -0.004; open doorway x∈[-0.75, 0.75], y∈[0, 2.25])
    const frontT = 0.16;
    const frontZ = -0.004 - frontT / 2;

    // 5a. Facade Left (x∈[-2.8, -0.75]): Authentic Open Sales Window (敞口售卖窗)
    // Lower blue-brick half-wall up to counter height y = 0.96
    const brickHalfMat = assetManager.createTiledMaterial(mats.brickwork, 2.0, 1.1, { roughness: 0.9 });
    addShellMesh(
      new THREE.BoxGeometry(2.06, 0.95, frontT),
      [brickHalfMat, brickHalfMat, darkBeamMat, brickHalfMat, brickHalfMat, plasterInner],
      -1.78,
      0.475,
      frontZ,
    );
    // Worn cedar window counter sill
    addShellMesh(new THREE.BoxGeometry(1.48, 0.045, frontT + 0.06), timberMat, -1.91, 0.96, frontZ + 0.01);
    // Right solid cedar pier (x∈[-1.24, -0.75]) supporting 林燕肉燕 vertical sign & left door-god
    addShellMesh(new THREE.BoxGeometry(0.49, 2.1, frontT), timberMat, -0.995, 2.0, frontZ);
    // Far-left corner pier (x∈[-2.82, -2.56])
    addShellMesh(new THREE.BoxGeometry(0.26, 2.1, frontT), timberMat, -2.69, 2.0, frontZ);
    // Upper cedar transom above sales window (y∈[2.22, 3.05])
    addShellMesh(new THREE.BoxGeometry(1.36, 0.83, frontT), timberMat, -1.9, 2.635, frontZ);
    // Slim window lattice mullions inside the open sales window for owl papercut (x=-1.75) & pinwheel (x=-2.05)
    addShellMesh(new THREE.BoxGeometry(0.036, 1.26, 0.036), darkBeamMat, -1.75, 1.59, -0.02);
    addShellMesh(new THREE.BoxGeometry(0.03, 1.26, 0.03), darkBeamMat, -2.05, 1.59, -0.02);
    addShellMesh(new THREE.BoxGeometry(1.32, 0.032, 0.032), darkBeamMat, -1.9, 1.92, -0.02);

    // 5b. Doorway timber posts & header (doorway opening strictly x∈[-0.75, 0.75], y∈[0, 2.25])
    addShellMesh(new THREE.BoxGeometry(0.09, 2.3, frontT + 0.03), darkBeamMat, -0.795, 1.15, frontZ);
    addShellMesh(new THREE.BoxGeometry(0.09, 2.3, frontT + 0.03), darkBeamMat, 0.795, 1.15, frontZ);
    addShellMesh(new THREE.BoxGeometry(1.68, 0.09, frontT + 0.04), darkBeamMat, 0, 2.295, frontZ);
    // Facade header above doorway (y∈[2.25, 3.05])
    addShellMesh(new THREE.BoxGeometry(1.5, 0.8, frontT), timberMat, 0, 2.65, frontZ);

    // 5c. Facade Right (x∈[0.75, 2.8]): Blue brick lower + aged cedar shuttered planks upper
    // Door pier x∈[0.75, 1.12]
    addShellMesh(new THREE.BoxGeometry(0.37, 3.05, frontT), timberMat, 0.935, 1.525, frontZ);
    // Lower blue-brick masonry (x∈[1.12, 2.82], y∈[0, 1.52]) behind PVC pipe & tap
    addShellMesh(
      new THREE.BoxGeometry(1.7, 1.52, frontT),
      [brickHalfMat, brickHalfMat, brickHalfMat, brickHalfMat, brickHalfMat, plasterInner],
      1.97,
      0.76,
      frontZ,
    );
    // Upper aged cedar boards (老杉木排门, y∈[1.52, 3.05]) behind 矾山马蹄松 sign & meter box
    addShellMesh(
      new THREE.BoxGeometry(1.7, 1.53, frontT),
      [timberMat, timberMat, timberMat, timberMat, timberMat, plasterInner],
      1.97,
      2.285,
      frontZ,
    );

    // 5d. Front Awning Beam (y = 2.885)
    addShellMesh(new THREE.BoxGeometry(5.88, 0.22, 0.12), darkBeamMat, 0, 2.885, -0.064);

    // 6. Room Ceiling (bottom face at y = 3.052) + Exposed Timber Beams + Double-Pitched Curved Tile Roof
    addShellMesh(new THREE.BoxGeometry(5.84, 0.08, 5.2), timberMat, 0, 3.092, -2.5);
    for (const bz of [-0.93, -2.5, -3.9]) {
      addShellMesh(new THREE.BoxGeometry(5.6, 0.09, 0.11), darkBeamMat, 0, 3.05, bz);
    }

    const roofRidgeY = 4.22;
    const roofBaseY = 3.08;
    const frontSpanZ = 3.45; // covers z∈[-2.5, +0.95] overhanging street landing
    const backSpanZ = 3.15;  // covers z∈[-5.65, -2.5]
    const riseH = roofRidgeY - roofBaseY;

    const frontSlopeLen = Math.hypot(frontSpanZ, riseH);
    const frontAngle = Math.atan2(riseH, frontSpanZ);
    addShellMesh(
      new THREE.BoxGeometry(6.36, 0.12, frontSlopeLen),
      roofTileMat,
      0,
      roofBaseY + riseH / 2,
      -2.5 + frontSpanZ / 2,
      frontAngle,
      0,
      0,
    );

    const backSlopeLen = Math.hypot(backSpanZ, riseH);
    const backAngle = Math.atan2(riseH, backSpanZ);
    addShellMesh(
      new THREE.BoxGeometry(6.36, 0.12, backSlopeLen),
      roofTileMat,
      0,
      roofBaseY + riseH / 2,
      -2.5 - backSpanZ / 2,
      -backAngle,
      0,
      0,
    );

    // Roof ridge beam & stepped gable walls (马头/山墙三角收口)
    addShellMesh(new THREE.BoxGeometry(6.48, 0.22, 0.26), plinthMat, 0, roofRidgeY + 0.06, -2.5);
    for (const gx of [-2.9, 2.9]) {
      addShellMesh(new THREE.BoxGeometry(0.18, 0.58, 3.4), brickSide, gx, 3.36, -2.5);
      addShellMesh(new THREE.BoxGeometry(0.18, 0.48, 1.8), brickSide, gx, 3.84, -2.5);
    }

    // 7. 15-Meter Descending Bluestone Stepped Street (shell.street)
    const street = prefabData.shell.street;
    const stepCount = Math.round(street.length / street.treadDepth);
    const stepW = street.x[1] - street.x[0];
    const stepCenterX = (street.x[0] + street.x[1]) / 2;
    const stepPaverMat = assetManager.createTiledMaterial(mats.floor, 4.2, 0.65, { roughness: 0.91 });

    for (let i = 1; i <= stepCount; i++) {
      const topSurfaceY = street.topY - street.rise * i;
      const cz = street.startZ + street.treadDepth * (i - 0.5);
      // Stone tread slab with deep stone substructure so hillside never gaps
      const slabH = 0.28;
      addShellMesh(
        new THREE.BoxGeometry(stepW, slabH, street.treadDepth + 0.04),
        stepPaverMat,
        stepCenterX,
        topSurfaceY - slabH / 2,
        cz,
      );
      addShellMesh(
        new THREE.BoxGeometry(stepW + 0.32, 2.4, street.treadDepth + 0.04),
        plinthMat,
        stepCenterX,
        topSurfaceY - slabH - 1.2,
        cz,
      );

      // Low chiseled stone side curbs every step
      for (const side of [-1, 1]) {
        addShellMesh(
          new THREE.BoxGeometry(0.24, 0.22, street.treadDepth + 0.02),
          plinthMat,
          stepCenterX + side * (stepW / 2 + 0.12),
          topSurfaceY + 0.06,
          cz,
        );
      }
    }

    // 8. Warm Indoor & Eave Point Lights (prefabData.lights)
    const lightList = [];
    for (const lightDef of prefabData.lights || []) {
      const pt = new THREE.PointLight(
        lightDef.color || '#ffbe5c',
        lightDef.intensity || 1.2,
        lightDef.distance || 4.8,
        1.5,
      );
      pt.position.set(...lightDef.position);
      pt.userData.baseIntensity = lightDef.intensity || 1.2;
      rootGroup.add(pt);
      lightList.push(pt);
    }

    // 9. Instantiate all 48 high-density authentic props & furniture
    const instanceMap = new Map();

    function spawnInstance(inst) {
      const asset = assetManager.getAsset(inst.assetId);
      const obj = assetManager.createAssetInstance(inst.assetId, animHooks);
      obj.position.set(inst.position[0], inst.position[1], inst.position[2]);
      obj.rotation.set(inst.rotation[0] || 0, inst.rotation[1] || 0, inst.rotation[2] || 0);
      const sc = typeof inst.scale === 'number' ? inst.scale : 1;
      obj.scale.setScalar(sc);

      if (asset) {
        tagInspectHierarchy(obj, {
          instanceId: inst.id,
          prefabId: prefabData.id,
          assetId: asset.id,
          name: asset.name,
          category: asset.category,
          tier: asset.tier,
          dims_m: asset.dims_m,
          pivot: asset.pivot,
          mount: asset.mount,
          lore: asset.lore,
          verbatim_text: asset.render.verbatim_text,
          sourceRef: asset.sourceRef,
          status: asset.status,
        });
      }

      instancesGroup.add(obj);
      instanceMap.set(inst.id, { data: inst, object: obj, asset });
      return obj;
    }

    for (const inst of prefabData.instances || []) {
      spawnInstance(inst);
    }

    return {
      stamp,
      prefabData,
      rootGroup,
      instancesGroup,
      instanceMap,
      lightList,
      spawnInstance,
    };
  }

  function refreshPrefabElevations() {
    for (const [, entry] of loadedPrefabs) {
      const placement = terrainSystem.getPlotPlacement(entry.stamp.id);
      if (placement) {
        entry.rootGroup.position.set(placement.x, placement.y, placement.z);
      }
    }
  }

  function rebuildSurroundingVillage() {
    while (villageGroup.children.length > 0) {
      villageGroup.remove(villageGroup.children[0]);
    }
    lanternLights.length = 0;
    glowingMaterials.length = 0;
    poiBeacons.length = 0;

    refreshPrefabElevations();

    const { getTerrainHeight, streetCenterX, isInsidePlotExclusion } = terrainSystem;

    const stoneMat = assetManager.createTiledMaterial('bluestone_pavers', 2.4, 1.2, { roughness: 0.92 });
    const darkStoneMat = assetManager.createTiledMaterial('rubble_plinth', 2.0, 2.0, { roughness: 0.95 });
    const plasterMat1 = assetManager.createTiledMaterial('lime_plaster', 3.0, 2.4, { roughness: 0.9 });
    const plasterMat2 = assetManager.createTiledMaterial('blue_brick', 3.5, 2.6, { roughness: 0.9 });
    const timberMat = assetManager.createTiledMaterial('cedar_planks', 2.5, 2.0, { roughness: 0.85 });
    const roofMat = assetManager.createTiledMaterial('curved_roof_tile', 4.0, 3.0, { roughness: 0.82 });
    const kilnBrickMat = new THREE.MeshStandardMaterial({ color: 0x7c4f3d, roughness: 0.9 });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xd9381e,
      emissive: 0xff4518,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0x3b2f23,
      emissive: 0xffb84d,
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    glowingMaterials.push(lanternMat, windowMat);

    // 1. Cobblestone Old Street (strictly skipping plotStamps room + 15m stone stairs!)
    const stepGeo = new THREE.BoxGeometry(4.4, 0.32, 1.85);
    const curbGeo = new THREE.BoxGeometry(0.42, 0.68, 1.9);
    for (let z = -74; z <= 74; z += 1.75) {
      const cx = streetCenterX(z);
      if (isInsidePlotExclusion(cx, z, 1.2, 0.8, 0.6)) continue;

      const nextCx = streetCenterX(z - 1.75);
      const yaw = Math.atan2(nextCx - cx, -1.75);
      const y = getTerrainHeight(cx, z);

      const slab = new THREE.Mesh(stepGeo, stoneMat);
      slab.position.set(cx, y - 0.1, z);
      slab.rotation.y = yaw;
      slab.receiveShadow = true;
      villageGroup.add(slab);

      if (Math.abs(z) % 3.5 < 1.75) {
        for (const side of [-1, 1]) {
          const curb = new THREE.Mesh(curbGeo, darkStoneMat);
          curb.position.set(cx + side * 2.35, y + 0.18, z);
          curb.rotation.y = yaw;
          curb.castShadow = true;
          curb.receiveShadow = true;
          villageGroup.add(curb);
        }
      }
    }

    // 2. Background Terraced Mountain Houses (strictly skipping plotStamps!)
    function createHouse(x, z, w, d, h, rotY, signInfo = null, withLantern = false) {
      // Check center and corners so no part of a background house ever overlaps or blocks rouyan_shop!
      const halfSpan = Math.max(w, d) * 0.62;
      if (
        isInsidePlotExclusion(x, z, halfSpan + 1.8, halfSpan + 1.8, halfSpan + 1.2)
      ) {
        return;
      }

      const g = new THREE.Group();
      const y = getTerrainHeight(x, z);
      g.position.set(x, y, z);
      g.rotation.y = rotY;

      const found = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 6.0, d + 0.4), darkStoneMat);
      found.position.y = -2.2;
      found.receiveShadow = true;
      found.castShadow = true;
      g.add(found);

      const wallMat = (Math.abs(Math.round(x + z)) % 3 === 0) ? plasterMat2 : plasterMat1;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      body.position.y = 0.8 + h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 2.2, 0.2), timberMat);
      frontTrim.position.set(0, 1.9, d / 2 + 0.06);
      g.add(frontTrim);

      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 1.05, 0.16), windowMat);
      win.position.set(0, 0.8 + h * 0.68, d / 2 + 0.05);
      g.add(win);

      const roofPeak = 1.65;
      const slopeLen = Math.hypot(d / 2 + 0.7, roofPeak);
      const slopeAngle = Math.atan2(roofPeak, d / 2 + 0.7);
      const roofPanelGeo = new THREE.BoxGeometry(w + 1.1, 0.18, slopeLen);

      const roofFront = new THREE.Mesh(roofPanelGeo, roofMat);
      roofFront.position.set(0, 0.8 + h + roofPeak / 2 - 0.08, (d / 2 + 0.7) / 2);
      roofFront.rotation.x = slopeAngle;
      roofFront.castShadow = true;
      g.add(roofFront);

      const roofBack = new THREE.Mesh(roofPanelGeo, roofMat);
      roofBack.position.set(0, 0.8 + h + roofPeak / 2 - 0.08, -(d / 2 + 0.7) / 2);
      roofBack.rotation.x = -slopeAngle;
      roofBack.castShadow = true;
      g.add(roofBack);

      const ridge = new THREE.Mesh(new THREE.BoxGeometry(w + 1.25, 0.25, 0.3), darkStoneMat);
      ridge.position.set(0, 0.8 + h + roofPeak, 0);
      g.add(ridge);

      if (signInfo) {
        const signTex = createVillageSignTexture(signInfo.title, signInfo.sub, signInfo.bg);
        const signMesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 0.96, 0.12),
          new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.68 }),
        );
        signMesh.position.set(0, 3.25, d / 2 + 0.25);
        g.add(signMesh);
      }

      if (withLantern) {
        const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), lanternMat);
        lantern.scale.set(1, 1.28, 1);
        lantern.position.set(w * 0.28, 3.15, d / 2 + 0.68);
        g.add(lantern);
        if (lanternLights.length < 10) {
          const pt = new THREE.PointLight(0xff6b2b, 0.0, 14, 1.8);
          pt.position.copy(lantern.position);
          g.add(pt);
          lanternLights.push(pt);
        }
      }

      villageGroup.add(g);
    }

    const shopSigns = [
      { z: 54, side: -1, title: '福德湾古村', sub: '世界矾都 · 千年矿村', bg: '#4a1712' },
      { z: 18, side: -1, title: '古村老茶馆', sub: '观山品茗 · 听风', bg: '#1e2c22' },
      { z: 2, side: 1, title: '矾山百货铺', sub: '老街杂货茶食', bg: '#382213' },
      { z: -16, side: -1, title: '为人民服务', sub: '矾矿工业年代墙', bg: '#7a1c14' },
      { z: -34, side: 1, title: '矾矿陈列馆', sub: '采矾炼矾历史展', bg: '#1c2a38' },
    ];

    let houseIdx = 0;
    for (let z = 62; z >= -64; z -= 10.5) {
      const cx = streetCenterX(z);
      for (const side of [-1, 1]) {
        const sign = shopSigns.find((s) => Math.abs(s.z - z) < 5.2 && s.side === side) || null;
        const hx = cx + side * 6.9;
        const w = 6.2 + (houseIdx % 3) * 0.6;
        const d = 5.4 + ((houseIdx + 1) % 2) * 0.8;
        const h = 4.0 + (houseIdx % 3) * 0.85;
        const rotY = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        createHouse(hx, z + side * 1.4, w, d, h, rotY, sign, houseIdx % 2 === 0);
        houseIdx++;
      }
    }

    for (let z = 54; z >= -62; z -= 15) {
      const cx = streetCenterX(z);
      for (const side of [-1, 1]) {
        createHouse(cx + side * 16.5, z + 3, 7.2, 6.0, 4.6, side === -1 ? Math.PI / 2 : -Math.PI / 2, null, false);
        if (Math.abs(z) < 42) {
          createHouse(cx + side * 26.5, z - 4, 6.8, 5.8, 4.2, side === -1 ? Math.PI / 2 : -Math.PI / 2, null, false);
        }
      }
    }

    // 3. Ancient Alum Calcining Furnace Site (炼矾古炉灶遗址)
    {
      const fx = -42;
      const fz = -44;
      const fy = getTerrainHeight(fx, fz);
      const fg = new THREE.Group();
      fg.position.set(fx, fy, fz);

      const terrace = new THREE.Mesh(new THREE.CylinderGeometry(11, 12.5, 4.5, 14), darkStoneMat);
      terrace.position.y = -2.0;
      terrace.receiveShadow = true;
      fg.add(terrace);

      for (const ox of [-3.4, 3.2]) {
        const kiln = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.5, 4.2, 12), kilnBrickMat);
        kiln.position.set(ox, 2.1, -1.5);
        kiln.castShadow = true;
        fg.add(kiln);

        const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 5.2, 10), darkStoneMat);
        chimney.position.set(ox, 5.6, -2.1);
        chimney.castShadow = true;
        fg.add(chimney);
      }

      const poolRim = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.0, 4.4), stoneMat);
      poolRim.position.set(0, 0.5, 4.4);
      fg.add(poolRim);
      const poolWater = new THREE.Mesh(
        new THREE.PlaneGeometry(6.4, 3.6),
        new THREE.MeshStandardMaterial({ color: 0x7bc2c7, roughness: 0.18, metalness: 0.25 }),
      );
      poolWater.rotation.x = -Math.PI / 2;
      poolWater.position.set(0, 1.03, 4.4);
      fg.add(poolWater);

      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(3.5, 1.15, 0.14),
        new THREE.MeshStandardMaterial({ map: createVillageSignTexture('炼矾古炉灶遗址', '明清采炼工艺遗存', '#3a2216') }),
      );
      sign.position.set(0, 2.4, 7.6);
      fg.add(sign);
      villageGroup.add(fg);
    }

    // 4. Jilong Mountain Old Mine Tunnel Portal (鸡笼山古矿硐口)
    {
      const mx = 34;
      const mz = -48;
      const my = getTerrainHeight(mx, mz);
      const mg = new THREE.Group();
      mg.position.set(mx, my, mz);
      mg.rotation.y = -Math.PI * 0.25;

      const arch = new THREE.Mesh(new THREE.BoxGeometry(6.8, 5.4, 4.5), darkStoneMat);
      arch.position.set(0, 2.2, 0);
      arch.castShadow = true;
      mg.add(arch);

      const voidMouth = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 3.6, 4.7),
        new THREE.MeshBasicMaterial({ color: 0x07090d }),
      );
      voidMouth.position.set(0, 1.7, 0.1);
      mg.add(voidMouth);

      for (const px of [-2.0, 2.0]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.38, 3.8, 0.38), timberMat);
        post.position.set(px, 1.9, 2.4);
        mg.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.42, 0.42), timberMat);
      beam.position.set(0, 3.8, 2.4);
      mg.add(beam);

      for (const rx of [-0.55, 0.55]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.1, 10),
          new THREE.MeshStandardMaterial({ color: 0x5c4638, metalness: 0.7, roughness: 0.5 }),
        );
        rail.position.set(rx, 0.08, 6.2);
        mg.add(rail);
      }
      const cart = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 1.0, 1.9),
        new THREE.MeshStandardMaterial({ color: 0x453b36, metalness: 0.6, roughness: 0.6 }),
      );
      cart.position.set(0, 0.7, 6.8);
      cart.castShadow = true;
      mg.add(cart);

      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 1.15, 0.14),
        new THREE.MeshStandardMaterial({ map: createVillageSignTexture('鸡笼山古矿硐', '运矿轨道 · 采矿遗迹', '#1f2833') }),
      );
      sign.position.set(0, 4.7, 2.35);
      mg.add(sign);
      villageGroup.add(mg);
    }

    // 5. Summit Viewing Pavilion (鸡笼山顶观景凉亭)
    {
      const px = 4;
      const pz = -95;
      const py = getTerrainHeight(px, pz);
      const pg = new THREE.Group();
      pg.position.set(px, py, pz);

      const deck = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.2, 4.0, 8), stoneMat);
      deck.position.y = -1.7;
      deck.receiveShadow = true;
      pg.add(deck);

      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x7c251c, roughness: 0.72 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 3.8, 8), pillarMat);
        pillar.position.set(Math.cos(a) * 3.8, 2.2, Math.sin(a) * 3.8);
        pillar.castShadow = true;
        pg.add(pillar);
      }
      const pavilionRoof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.6, 6), roofMat);
      pavilionRoof.position.y = 5.3;
      pavilionRoof.castShadow = true;
      pg.add(pavilionRoof);
      villageGroup.add(pg);
    }

    // 6. Mountain Foliage (Instanced low-poly trees, keeping street & plotStamps clear)
    const treeCount = 260;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.95 });
    const crownGeo = new THREE.ConeGeometry(2.3, 5.2, 6);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f5a37, roughness: 0.88 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    trunks.castShadow = true;
    crowns.castShadow = true;

    const dummy = new THREE.Object3D();
    let placed = 0;
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let guard = 0;
    while (placed < treeCount && guard < 4000) {
      guard++;
      const tx = (rand() - 0.5) * 420;
      const tz = (rand() - 0.5) * 420;
      if (tz > -80 && tz < 80 && Math.abs(tx - streetCenterX(tz)) < 22) continue;
      if (isInsidePlotExclusion(tx, tz, 14, 14, 14)) continue;
      if (Math.hypot(tx + 30, tz + 42) < 16) continue;
      if (Math.hypot(tx - 34, tz + 48) < 14) continue;
      if (Math.hypot(tx - 4, tz + 95) < 12) continue;

      const ty = getTerrainHeight(tx, tz);
      const scale = 0.75 + rand() * 0.95;
      dummy.position.set(tx, ty + 1.4 * scale, tz);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.y = rand() * Math.PI * 2;
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(tx, ty + 4.4 * scale, tz);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    trunks.count = placed;
    crowns.count = placed;
    villageGroup.add(trunks, crowns);

    // 7. POI Sightseeing Beacons
    const beaconGeo = new THREE.OctahedronGeometry(0.55, 0);
    for (const poi of getPois()) {
      // Raise rouyan beacon gently above the tiled roof ridge so it doesn't float inside the doorway
      const lift = poi.id === 'rouyan' ? 6.4 : 5.6;
      const by = getTerrainHeight(poi.x, poi.z) + lift;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.75,
        roughness: 0.25,
      });
      const mesh = new THREE.Mesh(beaconGeo, mat);
      mesh.position.set(poi.x, by, poi.z);
      mesh.userData = { baseY: by, poi };
      villageGroup.add(mesh);
      poiBeacons.push(mesh);
    }
  }

  function getPois() {
    if (!worldData?.pois) return [];
    return worldData.pois.map((p) => ({
      id: p.id,
      name: p.name,
      short: POI_SHORT_LABELS[p.id] || `📍 ${p.name}`,
      x: p.position[0],
      y: p.position[1],
      z: p.position[2],
      desc: p.desc,
    }));
  }

  function updateEnvironmentLighting(nightFactor) {
    lanternLights.forEach((l) => {
      l.intensity = nightFactor * 5.0;
    });
    glowingMaterials.forEach((m) => {
      m.emissiveIntensity = 0.22 + nightFactor * 1.4;
    });
    for (const [, entry] of loadedPrefabs) {
      for (const pt of entry.lightList) {
        pt.intensity = pt.userData.baseIntensity * (0.95 + nightFactor * 0.85);
      }
    }
    for (const mat of animHooks.lanternMats) {
      mat.emissiveIntensity = 0.45 + nightFactor * 1.45;
    }
    for (const mat of animHooks.bulbMats) {
      mat.emissiveIntensity = 1.15 + nightFactor * 1.1;
    }
  }

  function updateAmbientAnimations(elapsed, dt) {
    poiBeacons.forEach((b, idx) => {
      b.rotation.y = elapsed * 1.3 + idx;
      b.position.y = b.userData.baseY + Math.sin(elapsed * 2.1 + idx) * 0.38;
    });
    for (const rotor of animHooks.pinwheels) {
      rotor.rotation.z -= dt * 3.4;
    }
    for (const chime of animHooks.chimes) {
      chime.rotation.z = Math.sin(elapsed * 2.3) * 0.08;
      chime.rotation.x = Math.cos(elapsed * 1.7) * 0.05;
    }
    for (const puff of animHooks.steamPuffs) {
      const cycle = (elapsed * 0.55 + (puff.userData.phase || 0)) % 1;
      puff.position.y = puff.userData.baseY + cycle * 0.24;
      const s = 0.75 + cycle * 0.65;
      puff.scale.setScalar(s);
      puff.material.opacity = Math.sin(cycle * Math.PI) * 0.36;
      puff.rotation.y = elapsed * 0.8;
    }
    for (const emberMat of animHooks.embers) {
      emberMat.emissiveIntensity = 1.15 + Math.sin(elapsed * 5.2) * 0.3;
    }
  }

  return {
    loadWorldAndPrefabs,
    rebuildSurroundingVillage,
    getPois,
    getWorldData: () => worldData,
    getLoadedPrefabs: () => loadedPrefabs,
    getPrefabEntry: (prefabId = 'rouyan_shop') => loadedPrefabs.get(prefabId),
    getPrefabWorldGroup: () => prefabWorldGroup,
    updateEnvironmentLighting,
    updateAmbientAnimations,
  };
}
