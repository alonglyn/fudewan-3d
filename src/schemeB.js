import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = import.meta.env.BASE_URL;

const POIS = [
  {
    id: 'gate',
    name: '福德湾老街入口',
    short: '🏮 老街入口',
    x: 0.9,
    z: 66,
    desc: '顺着鸡笼山山势拾级而上，眼前这条宽约 3 米的块石老街就是福德湾古村的核心中轴。两侧保留了大量清末民初砖木民居与矿工老铺。',
  },
  {
    id: 'rouyan',
    name: '非遗肉燕与老茶馆',
    short: '🍜 肉燕老铺',
    x: 4.5,
    z: 22,
    desc: '苍南矾山肉燕是当地著名的非遗小吃，薄如纸、滑如丝。老街中段聚集着肉燕铺、马蹄松饼店和古村茶馆，最适合慢节奏逛吃看风景。',
  },
  {
    id: 'slogan',
    name: '老街石阶与年代标语墙',
    short: '🧱 阶梯古巷',
    x: -4.2,
    z: -18,
    desc: '依山就势、层层叠叠的石阶和石砌挡土墙，见证了“世界矾都”六百余年采矾炼矾的工业岁月。',
  },
  {
    id: 'furnace',
    name: '古代炼矾炉灶遗址',
    short: '🔥 炼矾古炉',
    x: -36,
    z: -32,
    desc: '福德湾“村矿合一”的代表遗迹：昔日矿工在这里煅烧明矾石、加水风化、入锅煎煮、入池结晶，完整保留了古代明矾冶炼工艺痕迹。',
  },
  {
    id: 'mine',
    name: '鸡笼山古矿硐口',
    short: '⛏️ 古矿硐口',
    x: 26,
    z: -36,
    desc: '深入鸡笼山山腹的采矿老硐口，内部纵横交错、冬暖夏凉如天然空调房，门口仍保留着当年的轨道与运矿车意象。',
  },
  {
    id: 'pavilion',
    name: '鸡笼山高处观景台',
    short: '⛰️ 山顶观景',
    x: 4,
    z: -86,
    desc: '登上古村高处观景凉亭，回头可俯瞰福德湾青瓦梯田式民居全貌，远眺矾山镇连绵矿山与独特工业废土风貌。',
  },
];

const WEATHER_PRESETS = {
  morning: {
    sky: 0x8fb4c9,
    fog: 0xa6c3d4,
    fogDensity: 0.0022,
    sunColor: 0xfff0d4,
    sunIntensity: 1.55,
    sunPos: [160, 110, 120],
    hemiSky: 0xb9dcff,
    hemiGround: 0x3b4d3b,
    hemiIntensity: 0.85,
    nightFactor: 0.15,
  },
  sunny: {
    sky: 0x5ca4e6,
    fog: 0x9ec7ea,
    fogDensity: 0.0011,
    sunColor: 0xfff7e6,
    sunIntensity: 2.1,
    sunPos: [120, 220, 90],
    hemiSky: 0x9fd2ff,
    hemiGround: 0x4b5c3e,
    hemiIntensity: 0.9,
    nightFactor: 0.0,
  },
  sunset: {
    sky: 0xc96b4b,
    fog: 0xd9875c,
    fogDensity: 0.0020,
    sunColor: 0xff8f4d,
    sunIntensity: 1.85,
    sunPos: [-220, 52, -90],
    hemiSky: 0xffb380,
    hemiGround: 0x352520,
    hemiIntensity: 0.65,
    nightFactor: 0.72,
  },
  night: {
    sky: 0x0b1526,
    fog: 0x101c30,
    fogDensity: 0.0028,
    sunColor: 0x7ca2d6,
    sunIntensity: 0.35,
    sunPos: [-90, 140, 80],
    hemiSky: 0x263f6b,
    hemiGround: 0x10141c,
    hemiIntensity: 0.38,
    nightFactor: 1.0,
  },
};

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function createSignTexture(title, subtitle, bg = '#2e1b10', border = '#d4a353', fg = '#f8e7c2') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = border;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 64px "PingFang SC", "Noto Sans SC", serif';
  ctx.fillText(title, 256, subtitle ? 78 : 98);
  if (subtitle) {
    ctx.font = '28px "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#e6c589';
    ctx.fillText(subtitle, 256, 142);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function initSchemeB(container) {
  let isActive = false;
  let rafId = null;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(WEATHER_PRESETS.morning.sky);
  scene.fog = new THREE.FogExp2(WEATHER_PRESETS.morning.fog, WEATHER_PRESETS.morning.fogDensity);

  const camera = new THREE.PerspectiveCamera(
    60,
    (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
    0.2,
    2400,
  );

  // Lighting
  const hemiLight = new THREE.HemisphereLight(0xb9dcff, 0x3b4d3b, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.55);
  sunLight.position.set(160, 110, 120);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 650;
  const dShadow = 175;
  sunLight.shadow.camera.left = -dShadow;
  sunLight.shadow.camera.right = dShadow;
  sunLight.shadow.camera.top = dShadow;
  sunLight.shadow.camera.bottom = -dShadow;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  // Terrain State (real GIS heightfield + satellite texture)
  const TERRAIN_SIZE = 1200; // 1.2 km x 1.2 km real area centered on Fudewan
  const GRID_RES = 180;
  let heightGrid = new Float32Array((GRID_RES + 1) * (GRID_RES + 1));
  let baseRealElevation = 310;
  let satelliteCanvas = null;
  let terrainMesh = null;

  // Fallback procedural Jilong Mountain elevation before GIS tiles finish decoding
  function fallbackHeight(x, z) {
    // South-to-north mountain slope mimicking Jilong Mountain climbing toward -Z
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

  // Smooth terraced corridor for Fudewan Old Street so walking on steps feels crisp and GTA-friendly
  function streetCenterX(z) {
    return Math.sin(z * 0.045) * 6.5;
  }

  function getTerrainHeight(x, z) {
    const h = sampleRawDem(x, z);
    // Gently level the 6m-wide old street spine onto the real mountain slope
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

  function buildTerrainMesh(satTex) {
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
      pos.setY(i, getTerrainHeight(x, z));
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: satTex || null,
      color: satTex ? 0xffffff : 0x4b6344,
      roughness: 0.94,
      metalness: 0.02,
    });
    terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);
  }

  buildTerrainMesh(null);

  // Village Group (rebuilt once real GIS heightmap loads so every building hugs the true DEM)
  const villageGroup = new THREE.Group();
  scene.add(villageGroup);

  const lanternLights = [];
  const glowingMaterials = [];
  const poiBeacons = [];

  function clearGroup(group) {
    while (group.children.length > 0) {
      const obj = group.children[0];
      group.remove(obj);
    }
    lanternLights.length = 0;
    glowingMaterials.length = 0;
    poiBeacons.length = 0;
  }

  function buildFudewanVillage() {
    clearGroup(villageGroup);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6f7378, roughness: 0.92 });
    const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x4b4f54, roughness: 0.95 });
    const plasterMat1 = new THREE.MeshStandardMaterial({ color: 0xd9d2c3, roughness: 0.88 });
    const plasterMat2 = new THREE.MeshStandardMaterial({ color: 0xc5b8a2, roughness: 0.9 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x523724, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.82 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0x7c4f3d, roughness: 0.9 });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xd9381e,
      emissive: 0xff4518,
      emissiveIntensity: 0.4,
      roughness: 0.4,
    });
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0x3b2f23,
      emissive: 0xffb84d,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    glowingMaterials.push(lanternMat, windowMat);

    // 1. Cobblestone Old Street (福德湾青石板阶梯老街)
    const stepGeo = new THREE.BoxGeometry(4.4, 0.35, 1.85);
    const curbGeo = new THREE.BoxGeometry(0.45, 0.75, 1.9);
    for (let z = -74; z <= 74; z += 1.75) {
      const cx = streetCenterX(z);
      const nextCx = streetCenterX(z - 1.75);
      const yaw = Math.atan2(nextCx - cx, -1.75);
      const y = getTerrainHeight(cx, z);

      const slab = new THREE.Mesh(stepGeo, stoneMat);
      slab.position.set(cx, y + 0.04, z);
      slab.rotation.y = yaw;
      slab.receiveShadow = true;
      villageGroup.add(slab);

      if (Math.abs(z) % 3.5 < 1.75) {
        for (const side of [-1, 1]) {
          const curb = new THREE.Mesh(curbGeo, darkStoneMat);
          curb.position.set(cx + side * 2.35, y + 0.25, z);
          curb.rotation.y = yaw;
          curb.castShadow = true;
          curb.receiveShadow = true;
          villageGroup.add(curb);
        }
      }
    }

    // Helper: Zhejiang Mountain House (依山阶梯式砖木老宅)
    function createHouse(x, z, w, d, h, rotY, signInfo = null, withLantern = false) {
      const g = new THREE.Group();
      const y = getTerrainHeight(x, z);
      g.position.set(x, y, z);
      g.rotation.y = rotY;

      // Deep stone foundation so hillside slope never leaves floating gaps
      const found = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 6.0, d + 0.4), darkStoneMat);
      found.position.y = -2.2;
      found.receiveShadow = true;
      found.castShadow = true;
      g.add(found);

      // Main walls
      const wallMat = Math.random() > 0.35 ? plasterMat1 : plasterMat2;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      body.position.y = 0.8 + h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      // Timber fascia & shopfront door
      const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 2.2, 0.2), timberMat);
      frontTrim.position.set(0, 1.9, d / 2 + 0.06);
      g.add(frontTrim);

      // Warm window panes
      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 1.05, 0.16), windowMat);
      win.position.set(0, 0.8 + h * 0.68, d / 2 + 0.05);
      g.add(win);

      // Pitched dark tile roof (双坡青瓦屋顶)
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

      // Ridge beam
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(w + 1.25, 0.25, 0.3), darkStoneMat);
      ridge.position.set(0, 0.8 + h + roofPeak, 0);
      g.add(ridge);

      // Hanging wooden signboard
      if (signInfo) {
        const signTex = createSignTexture(signInfo.title, signInfo.sub, signInfo.bg);
        const signMesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 1.05, 0.12),
          new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.65 }),
        );
        signMesh.position.set(0, 3.25, d / 2 + 0.25);
        g.add(signMesh);
      }

      // Glowing red lantern under eave
      if (withLantern) {
        const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), lanternMat);
        lantern.scale.set(1, 1.28, 1);
        lantern.position.set(w * 0.28, 3.15, d / 2 + 0.68);
        g.add(lantern);
        if (lanternLights.length < 10) {
          const pt = new THREE.PointLight(0xff6b2b, 0.0, 15, 1.8);
          pt.position.copy(lantern.position);
          g.add(pt);
          lanternLights.push(pt);
        }
      }

      villageGroup.add(g);
    }

    const shopSigns = [
      { z: 54, side: -1, title: '福德湾古村', sub: '世界矾都 · 千年矿村', bg: '#4a1712' },
      { z: 32, side: 1, title: '矾山肉燕', sub: '非遗手作老铺', bg: '#301d11' },
      { z: 18, side: -1, title: '古村老茶馆', sub: '观山品茗 · 听风', bg: '#1e2c22' },
      { z: 2, side: 1, title: '马蹄松饼店', sub: '苍南传统茶点', bg: '#382213' },
      { z: -16, side: -1, title: '为人民服务', sub: '矾矿工业年代墙', bg: '#7a1c14' },
      { z: -34, side: 1, title: '矾矿陈列馆', sub: '采矾炼矾历史展', bg: '#1c2a38' },
    ];

    // First-row shops along both sides of Old Street
    let houseIdx = 0;
    for (let z = 62; z >= -64; z -= 10.5) {
      const cx = streetCenterX(z);
      for (const side of [-1, 1]) {
        const sign = shopSigns.find((s) => Math.abs(s.z - z) < 5.2 && s.side === side) || null;
        const hx = cx + side * 6.8;
        const w = 6.2 + (houseIdx % 3) * 0.7;
        const d = 5.4 + ((houseIdx + 1) % 2) * 0.9;
        const h = 4.0 + (houseIdx % 3) * 0.9;
        const rotY = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        createHouse(hx, z + (side * 1.4), w, d, h, rotY, sign, houseIdx % 2 === 0);
        houseIdx++;
      }
    }

    // Second & third terraced residential rows climbing the mountain flank
    for (let z = 54; z >= -62; z -= 15) {
      const cx = streetCenterX(z);
      for (const side of [-1, 1]) {
        createHouse(cx + side * 16.5, z + 3, 7.2, 6.0, 4.6, side === -1 ? Math.PI / 2 : -Math.PI / 2, null, false);
        if (Math.abs(z) < 42) {
          createHouse(cx + side * 26.5, z - 4, 6.8, 5.8, 4.2, side === -1 ? Math.PI / 2 : -Math.PI / 2, null, false);
        }
      }
    }

    // 2. Ancient Alum Calcining Furnace Site (炼矾古炉灶与结晶池)
    {
      const fx = -42;
      const fz = -44;
      const fy = getTerrainHeight(fx, fz);
      const fg = new THREE.Group();
      fg.position.set(fx, fy, fz);

      const terrace = new THREE.Mesh(new THREE.CylinderGeometry(11, 12.5, 4.5, 16), darkStoneMat);
      terrace.position.y = -2.0;
      terrace.receiveShadow = true;
      fg.add(terrace);

      // Two stone-brick kilns
      for (const ox of [-3.4, 3.2]) {
        const kiln = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.5, 4.2, 14), brickMat);
        kiln.position.set(ox, 2.1, -1.5);
        kiln.castShadow = true;
        fg.add(kiln);

        const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 5.2, 10), darkStoneMat);
        chimney.position.set(ox, 5.6, -2.1);
        chimney.castShadow = true;
        fg.add(chimney);
      }

      // Alum crystallization pool (明矾结晶池)
      const poolRim = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.0, 4.4), stoneMat);
      poolRim.position.set(0, 0.5, 4.4);
      fg.add(poolRim);
      const poolWater = new THREE.Mesh(
        new THREE.PlaneGeometry(6.4, 3.6),
        new THREE.MeshStandardMaterial({ color: 0x7bc2c7, roughness: 0.15, metalness: 0.3 }),
      );
      poolWater.rotation.x = -Math.PI / 2;
      poolWater.position.set(0, 1.03, 4.4);
      fg.add(poolWater);

      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(3.6, 1.2, 0.15),
        new THREE.MeshStandardMaterial({ map: createSignTexture('炼矾古炉灶遗址', '明清采炼工艺活化石', '#3a2216') }),
      );
      sign.position.set(0, 2.4, 7.6);
      fg.add(sign);
      villageGroup.add(fg);
    }

    // 3. Jilong Mountain Old Mine Tunnel Portal (鸡笼山古矿硐口)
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

      // Timber support posts + mine lamp
      for (const px of [-2.0, 2.0]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.38, 3.8, 0.38), timberMat);
        post.position.set(px, 1.9, 2.4);
        mg.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.42, 0.42), timberMat);
      beam.position.set(0, 3.8, 2.4);
      mg.add(beam);

      // Iron rails + ore cart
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
        new THREE.MeshStandardMaterial({ map: createSignTexture('鸡笼山古矿硐', '恒温清凉 · 矿业遗迹', '#1f2833') }),
      );
      sign.position.set(0, 4.7, 2.35);
      mg.add(sign);
      villageGroup.add(mg);
    }

    // 4. Summit Viewing Pavilion (鸡笼山顶观景凉亭)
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

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 3.8, 8), new THREE.MeshStandardMaterial({ color: 0x7c251c, roughness: 0.7 }));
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

    // 5. Lush Zhejiang Mountain Trees (InstancedMesh for crisp 60fps performance)
    const treeCount = 260;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.95 });
    const crownGeo = new THREE.ConeGeometry(2.3, 5.2, 7);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2c5634, roughness: 0.88 });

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

    while (placed < treeCount) {
      const tx = (rand() - 0.5) * 420;
      const tz = (rand() - 0.5) * 420;
      // Keep street corridor and POIs clear
      if (tz > -80 && tz < 80 && Math.abs(tx - streetCenterX(tz)) < 22) continue;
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
    villageGroup.add(trunks, crowns);

    // 6. Floating glowing POI beacons (for easy sightseeing navigation)
    const beaconGeo = new THREE.OctahedronGeometry(0.65, 0);
    POIS.forEach((poi) => {
      const by = getTerrainHeight(poi.x, poi.z) + 5.8;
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
    });
  }

  buildFudewanVillage();

  // Player Avatar (Walkable third-person character + toggleable electric scooter)
  const playerGroup = new THREE.Group();
  scene.add(playerGroup);

  const walkerModel = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: 0xe67e22, roughness: 0.7 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x243447, roughness: 0.85 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.65 });
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.8 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.78, 0.32), coatMat);
  torso.position.y = 1.18;
  torso.castShadow = true;
  walkerModel.add(torso);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.22), bagMat);
  backpack.position.set(0, 1.22, 0.24);
  backpack.castShadow = true;
  walkerModel.add(backpack);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 12), skinMat);
  head.position.y = 1.76;
  head.castShadow = true;
  walkerModel.add(head);

  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.78, 0.22), pantsMat);
  leftLeg.position.set(-0.15, 0.4, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.78, 0.22), pantsMat);
  rightLeg.position.set(0.15, 0.4, 0);
  rightLeg.castShadow = true;
  walkerModel.add(leftLeg, rightLeg);
  playerGroup.add(walkerModel);

  // Electric Scooter Mesh (小电驴 - shown in scooter mode)
  const scooterMesh = new THREE.Group();
  const bodyScooter = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.42, 1.68),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.3 }),
  );
  bodyScooter.position.set(0, 0.52, 0);
  bodyScooter.castShadow = true;
  scooterMesh.add(bodyScooter);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.0, 8), darkMetalMat());
  handle.position.set(0, 0.96, -0.64);
  scooterMesh.add(handle);
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
  const fw = new THREE.Mesh(wheelGeo, wheelMat);
  fw.position.set(0, 0.28, -0.66);
  const rw = new THREE.Mesh(wheelGeo, wheelMat);
  rw.position.set(0, 0.28, 0.66);
  scooterMesh.add(fw, rw);
  const headLight = new THREE.SpotLight(0xfff4d6, 0, 28, Math.PI / 5, 0.5, 1.5);
  headLight.position.set(0, 0.95, -0.75);
  headLight.target.position.set(0, 0.2, -12);
  scooterMesh.add(headLight, headLight.target);
  scooterMesh.visible = false;
  playerGroup.add(scooterMesh);

  function darkMetalMat() {
    return new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.6, roughness: 0.4 });
  }

  // Player Physics & Camera State
  const player = {
    x: streetCenterX(66),
    y: getTerrainHeight(streetCenterX(66), 66),
    z: 66,
    vy: 0,
    yaw: 0,
    speed: 0,
    grounded: true,
    mode: 'walk', // walk | scooter | drone
    weather: 'morning',
  };

  let camYaw = 0;
  let camPitch = 0.28;
  let camDist = 6.2;

  function snapCameraImmediate() {
    const targetY = player.y + 1.85;
    const cx = player.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist;
    const cz = player.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist;
    const camGround = Math.max(getTerrainHeight(cx, cz), getTerrainHeight(player.x, player.z));
    const cy = Math.max(camGround + 2.4, targetY + Math.sin(camPitch) * camDist);
    camera.position.set(cx, cy, cz);
    camera.lookAt(player.x, targetY, player.z);
  }
  snapCameraImmediate();
  let isPointerDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;
  const keys = new Set();
  const visitedPois = new Set();
  let activePoiToastId = null;

  // Apply Weather Preset
  function applyWeather(name) {
    const p = WEATHER_PRESETS[name] || WEATHER_PRESETS.morning;
    player.weather = name;
    scene.background.setHex(p.sky);
    scene.fog.color.setHex(p.fog);
    scene.fog.density = p.fogDensity;
    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    sunLight.position.set(...p.sunPos);
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;

    lanternLights.forEach((l) => {
      l.intensity = p.nightFactor * 5.2;
    });
    glowingMaterials.forEach((m) => {
      m.emissiveIntensity = 0.2 + p.nightFactor * 1.45;
    });
    headLight.intensity = player.mode === 'scooter' ? p.nightFactor * 14 : 0;

    document.querySelectorAll('#b-weather-modes .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.weather === name);
    });
  }

  function setTravelMode(mode) {
    player.mode = mode;
    scooterMesh.visible = mode === 'scooter';
    walkerModel.visible = mode !== 'drone';
    walkerModel.position.y = mode === 'scooter' ? 0.34 : 0;
    camDist = mode === 'drone' ? 1.5 : mode === 'scooter' ? 7.8 : 5.8;
    const groundY = getTerrainHeight(player.x, player.z);
    if (mode === 'drone') {
      player.y = Math.max(player.y, groundY + 22);
    } else {
      player.y = groundY;
      player.vy = 0;
      player.grounded = true;
      snapCameraImmediate();
    }
    applyWeather(player.weather);
    document.querySelectorAll('#b-travel-modes .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.travel === mode);
    });
  }

  function teleportToPoi(poi) {
    player.x = poi.x;
    player.z = poi.z;
    player.y = getTerrainHeight(poi.x, poi.z) + (player.mode === 'drone' ? 22 : 0);
    player.vy = 0;
    player.grounded = player.mode !== 'drone';
    if (poi.id === 'furnace') camYaw = 0.48;
    else if (poi.id === 'mine') camYaw = -0.55;
    else if (poi.id === 'pavilion') camYaw = Math.PI;
    else camYaw = 0;
    if (player.mode !== 'drone') snapCameraImmediate();
    showPoiToast(poi);
    markPoiVisited(poi.id);
  }

  // Load Real Fudewan GIS Data (3x3 Z16 Esri Sat + 3x3 Z15 AWS Terrarium DEM)
  async function loadRealGisData() {
    const statusEl = document.getElementById('b-gis-status');
    try {
      const meta = await fetch(`${BASE}gis/meta.json`).then((r) => r.json());

      // Stitch 3x3 Z16 Satellite Mosaic (768 x 768)
      const satCanvas = document.createElement('canvas');
      satCanvas.width = 768;
      satCanvas.height = 768;
      const sctx = satCanvas.getContext('2d');

      const satJobs = [];
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          satJobs.push(
            loadImage(`${BASE}gis/sat_16_${dx}_${dy}.jpg`).then((img) => {
              sctx.drawImage(img, dx * 256, dy * 256, 256, 256);
            }),
          );
        }
      }

      // Stitch 3x3 Z15 Terrarium DEM Mosaic (768 x 768)
      const demCanvas = document.createElement('canvas');
      demCanvas.width = 768;
      demCanvas.height = 768;
      const dctx = demCanvas.getContext('2d');

      const demJobs = [];
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          demJobs.push(
            loadImage(`${BASE}gis/dem_15_${dx}_${dy}.png`).then((img) => {
              dctx.drawImage(img, dx * 256, dy * 256, 256, 256);
            }),
          );
        }
      }

      await Promise.all([...satJobs, ...demJobs]);

      // Crop centered square of TERRAIN_SIZE meters around Fudewan WGS-84 center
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

      const satTex = new THREE.CanvasTexture(croppedSat);
      satTex.colorSpace = THREE.SRGBColorSpace;
      satTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

      // Decode real Terrarium DEM elevations mapped exactly to the same TERRAIN_SIZE meter box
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

      // Gentle 1-pass box smooth to remove 30m DEM stair-stepping while keeping true mountains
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

      buildTerrainMesh(satTex);
      buildFudewanVillage();
      applyWeather(player.weather);
      player.y = getTerrainHeight(player.x, player.z);
      if (player.mode !== 'drone') snapCameraImmediate();

      statusEl.textContent = `真实 DEM + 卫星图已加载 (基准 ${Math.round(baseRealElevation)}m)`;
      statusEl.className = 'status-pill ok';
    } catch (err) {
      console.warn('GIS load fallback:', err);
      statusEl.textContent = '离线山地地形模式';
      statusEl.className = 'status-pill warn';
    }
  }

  loadRealGisData();

  // Populate POI buttons
  const poiListEl = document.getElementById('b-poi-list');
  const poiButtons = new Map();
  POIS.forEach((poi) => {
    const btn = document.createElement('button');
    btn.className = 'poi-btn';
    btn.textContent = poi.short;
    btn.addEventListener('click', () => teleportToPoi(poi));
    poiListEl.appendChild(btn);
    poiButtons.set(poi.id, btn);
  });

  function markPoiVisited(id) {
    if (!visitedPois.has(id)) {
      visitedPois.add(id);
      const btn = poiButtons.get(id);
      if (btn) btn.classList.add('visited');
      document.getElementById('b-visited').textContent = `${visitedPois.size} / ${POIS.length}`;
    }
  }

  let toastTimer = null;
  function showPoiToast(poi) {
    const toast = document.getElementById('b-poi-toast');
    document.getElementById('b-poi-toast-title').textContent = `📍 ${poi.name}`;
    document.getElementById('b-poi-toast-desc').textContent = poi.desc;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 6500);
  }

  // UI Bindings
  document.querySelectorAll('#b-travel-modes .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTravelMode(btn.dataset.travel));
  });
  document.querySelectorAll('#b-weather-modes .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyWeather(btn.dataset.weather));
  });

  const lockBtn = document.getElementById('b-lock-btn');
  lockBtn.addEventListener('click', () => {
    renderer.domElement.requestPointerLock?.();
  });

  // External GLB model importer (for Colab Hunyuan3D / TRELLIS assets)
  const gltfLoader = new GLTFLoader();
  const glbInput = document.getElementById('b-glb-input');
  const glbBtn = document.getElementById('b-glb-btn');
  const glbStatus = document.getElementById('b-glb-status');

  glbBtn.addEventListener('click', () => glbInput.click());
  glbInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadUserGlb(file);
    glbInput.value = '';
  });

  function loadUserGlb(file) {
    const url = URL.createObjectURL(file);
    glbStatus.textContent = `正在导入 ${file.name}…`;
    gltfLoader.load(
      url,
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const scale = 5.5 / maxDim;
        model.scale.setScalar(scale);

        const placeX = player.x - Math.sin(camYaw) * 8;
        const placeZ = player.z - Math.cos(camYaw) * 8;
        const groundY = getTerrainHeight(placeX, placeZ);
        model.position.set(placeX, groundY, placeZ);
        model.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        scene.add(model);
        URL.revokeObjectURL(url);
        glbStatus.textContent = `✅ 已放置 ${file.name} 到你正前方 8 米处`;
      },
      undefined,
      (err) => {
        console.error(err);
        URL.revokeObjectURL(url);
        glbStatus.textContent = `❌ 导入失败，请确认是有效的 .glb/.gltf 文件`;
      },
    );
  }

  // Input listeners
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (!isActive) return;
    isPointerDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });
  window.addEventListener('mouseup', () => {
    isPointerDragging = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (!isActive) return;
    if (document.pointerLockElement === renderer.domElement) {
      camYaw -= e.movementX * 0.0026;
      camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.0022, -0.35, 1.15);
    } else if (isPointerDragging) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      camYaw -= dx * 0.0045;
      camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.0038, -0.35, 1.15);
    }
  });
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      if (!isActive) return;
      camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.006, 2.5, 22);
    },
    { passive: true },
  );

  window.addEventListener('keydown', (e) => {
    if (!isActive) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    keys.add(e.code);
    if (e.code === 'Digit1') setTravelMode('walk');
    if (e.code === 'Digit2') setTravelMode('scooter');
    if (e.code === 'Digit3') setTravelMode('drone');
    if (e.code === 'KeyE') {
      const nearest = findNearestPoi();
      if (nearest && nearest.dist < 28) {
        showPoiToast(nearest.poi);
        markPoiVisited(nearest.poi.id);
      }
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function findNearestPoi() {
    let best = null;
    for (const poi of POIS) {
      const d = Math.hypot(player.x - poi.x, player.z - poi.z);
      if (!best || d < best.dist) best = { poi, dist: d };
    }
    return best;
  }

  // GTA Radar Minimap Rendering
  const miniCanvas = document.getElementById('b-minimap');
  const mctx = miniCanvas.getContext('2d');

  function drawMinimap() {
    const w = miniCanvas.width;
    const h = miniCanvas.height;
    mctx.fillStyle = '#0e1720';
    mctx.fillRect(0, 0, w, h);

    // Draw zoomed satellite imagery around player
    const viewSpanMeters = 280;
    if (satelliteCanvas) {
      const pxPerMeter = satelliteCanvas.width / TERRAIN_SIZE;
      const sx = (player.x + TERRAIN_SIZE / 2) * pxPerMeter;
      const sy = (player.z + TERRAIN_SIZE / 2) * pxPerMeter;
      const halfSpanPx = (viewSpanMeters / 2) * pxPerMeter;
      mctx.drawImage(
        satelliteCanvas,
        sx - halfSpanPx,
        sy - halfSpanPx,
        halfSpanPx * 2,
        halfSpanPx * 2,
        0,
        0,
        w,
        h,
      );
      mctx.fillStyle = 'rgba(8, 14, 22, 0.28)';
      mctx.fillRect(0, 0, w, h);
    }

    // Draw POIs relative to player
    const scale = w / viewSpanMeters;
    POIS.forEach((poi) => {
      const dx = (poi.x - player.x) * scale + w / 2;
      const dz = (poi.z - player.z) * scale + h / 2;
      if (dx < 6 || dx > w - 6 || dz < 6 || dz > h - 6) return;
      mctx.beginPath();
      mctx.arc(dx, dz, 4.5, 0, Math.PI * 2);
      mctx.fillStyle = visitedPois.has(poi.id) ? '#4ade80' : '#fbbf24';
      mctx.fill();
      mctx.strokeStyle = '#090d14';
      mctx.lineWidth = 1.5;
      mctx.stroke();
    });

    // Player directional triangle at center
    mctx.save();
    mctx.translate(w / 2, h / 2);
    mctx.rotate(-camYaw);
    mctx.beginPath();
    mctx.moveTo(0, -8);
    mctx.lineTo(6, 7);
    mctx.lineTo(0, 4);
    mctx.lineTo(-6, 7);
    mctx.closePath();
    mctx.fillStyle = '#38bdf8';
    mctx.fill();
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.5;
    mctx.stroke();
    mctx.restore();
  }

  // Animation loop
  const clock = new THREE.Clock();
  let walkCycle = 0;

  function tick() {
    if (!isActive) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    // Movement input
    let forward = 0;
    let strafe = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;

    const isSprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const baseSpeed =
      player.mode === 'drone' ? (isSprint ? 48 : 22) : player.mode === 'scooter' ? (isSprint ? 24 : 15) : isSprint ? 10.5 : 5.6;

    const inputLen = Math.hypot(forward, strafe);
    if (inputLen > 0) {
      forward /= inputLen;
      strafe /= inputLen;
      const moveX = (-Math.sin(camYaw) * forward + Math.cos(camYaw) * strafe) * baseSpeed;
      const moveZ = (-Math.cos(camYaw) * forward - Math.sin(camYaw) * strafe) * baseSpeed;

      player.x = THREE.MathUtils.clamp(player.x + moveX * dt, -TERRAIN_SIZE * 0.45, TERRAIN_SIZE * 0.45);
      player.z = THREE.MathUtils.clamp(player.z + moveZ * dt, -TERRAIN_SIZE * 0.45, TERRAIN_SIZE * 0.45);
      player.speed = baseSpeed;

      const targetYaw = Math.atan2(moveX, moveZ) + Math.PI;
      let diff = targetYaw - player.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.yaw += diff * Math.min(1, dt * 10);
    } else {
      player.speed *= 0.85;
    }

    const groundY = getTerrainHeight(player.x, player.z);

    if (player.mode === 'drone') {
      if (keys.has('Space')) player.y += baseSpeed * 0.7 * dt;
      if (keys.has('KeyC') || keys.has('ControlLeft')) player.y -= baseSpeed * 0.7 * dt;
      player.y = Math.max(groundY + 2.5, Math.min(groundY + 220, player.y));
    } else {
      if (keys.has('Space') && player.grounded) {
        player.vy = 7.4;
        player.grounded = false;
      }
      player.vy -= 19.5 * dt;
      player.y += player.vy * dt;
      if (player.y <= groundY) {
        player.y = groundY;
        player.vy = 0;
        player.grounded = true;
      }
    }

    // Update avatar & walking animation
    playerGroup.position.set(player.x, player.y, player.z);
    playerGroup.rotation.y = player.yaw;
    if (player.mode === 'walk' && inputLen > 0) {
      walkCycle += dt * (isSprint ? 13 : 8.5);
      leftLeg.rotation.x = Math.sin(walkCycle) * 0.55;
      rightLeg.rotation.x = -Math.sin(walkCycle) * 0.55;
    } else {
      leftLeg.rotation.x *= 0.8;
      rightLeg.rotation.x *= 0.8;
    }

    // Animate floating beacons
    poiBeacons.forEach((b, idx) => {
      b.rotation.y = elapsed * 1.4 + idx;
      b.position.y = b.userData.baseY + Math.sin(elapsed * 2.2 + idx) * 0.45;
    });

    // Third-person or drone camera
    if (player.mode === 'drone') {
      camera.position.set(player.x, player.y, player.z);
      const lookX = player.x - Math.sin(camYaw) * Math.cos(camPitch) * 20;
      const lookY = player.y - Math.sin(camPitch) * 20;
      const lookZ = player.z - Math.cos(camYaw) * Math.cos(camPitch) * 20;
      camera.lookAt(lookX, lookY, lookZ);
    } else {
      const targetY = player.y + 1.85;
      const cx = player.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist;
      const cz = player.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist;
      const camGround = Math.max(getTerrainHeight(cx, cz), getTerrainHeight(player.x, player.z));
      const cy = Math.max(camGround + 2.4, targetY + Math.sin(camPitch) * camDist);
      camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 12));
      camera.lookAt(player.x, targetY, player.z);
    }

    // Telemetry & auto-discovery
    const nearest = findNearestPoi();
    if (nearest) {
      document.getElementById('b-zone-name').textContent =
        nearest.dist < 38 ? nearest.poi.name : '鸡笼山周边山林';
      if (nearest.dist < 14 && activePoiToastId !== nearest.poi.id) {
        activePoiToastId = nearest.poi.id;
        showPoiToast(nearest.poi);
        markPoiVisited(nearest.poi.id);
      }
    }
    document.getElementById('b-elevation').textContent = `${Math.round(baseRealElevation + player.y)} m`;
    document.getElementById('b-speed').textContent = `${(player.speed * 3.6).toFixed(1)} km/h`;

    drawMinimap();
    renderer.render(scene, camera);
  }

  function onResize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }
  window.addEventListener('resize', onResize);

  return {
    setActive(active) {
      isActive = active;
      if (active) {
        onResize();
        clock.getDelta();
        tick();
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
