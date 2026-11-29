import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createTerrainSystem, TERRAIN_SIZE } from './terrain/terrainSystem.js';
import { createAssetManager } from './loader/assetManager.js';
import { createWorldBuilder } from './world/prefabLoader.js';
import { createCollisionSystem } from './physics/collision.js';
import { createCameraRig } from './camera/cameraRig.js';
import { createInspector } from './interaction/inspector.js';
import { createDevEditor } from './editor/devEditor.js';

const BASE = import.meta.env.BASE_URL;
const IS_DEV = Boolean(import.meta.env.DEV);

const WEATHER_PRESETS = {
  morning: {
    sky: 0x93b6ca,
    fog: 0xa8c4d4,
    fogDensity: 0.0021,
    sunColor: 0xfff1d6,
    sunIntensity: 1.55,
    sunPos: [160, 115, 125],
    hemiSky: 0xbadcff,
    hemiGround: 0x3d4d3c,
    hemiIntensity: 0.88,
    nightFactor: 0.14,
  },
  sunny: {
    sky: 0x5da4e5,
    fog: 0x9ec8eb,
    fogDensity: 0.0011,
    sunColor: 0xfff8e8,
    sunIntensity: 2.05,
    sunPos: [120, 220, 95],
    hemiSky: 0xa2d4ff,
    hemiGround: 0x4b5c3f,
    hemiIntensity: 0.92,
    nightFactor: 0.0,
  },
  sunset: {
    sky: 0xc86c4c,
    fog: 0xd8875d,
    fogDensity: 0.002,
    sunColor: 0xff9150,
    sunIntensity: 1.82,
    sunPos: [-210, 54, -85],
    hemiSky: 0xffb482,
    hemiGround: 0x362620,
    hemiIntensity: 0.68,
    nightFactor: 0.72,
  },
  night: {
    sky: 0x0c1627,
    fog: 0x101d31,
    fogDensity: 0.0027,
    sunColor: 0x7ca2d6,
    sunIntensity: 0.36,
    sunPos: [-90, 140, 80],
    hemiSky: 0x294370,
    hemiGround: 0x121720,
    hemiIntensity: 0.42,
    nightFactor: 1.0,
  },
};

export function initSchemeB(container) {
  let isActive = false;
  let rafId = null;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(WEATHER_PRESETS.morning.sky);
  scene.fog = new THREE.FogExp2(WEATHER_PRESETS.morning.fog, WEATHER_PRESETS.morning.fogDensity);

  const camera = new THREE.PerspectiveCamera(
    60,
    (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
    0.12,
    2400,
  );

  // Scene Lighting
  const hemiLight = new THREE.HemisphereLight(0xbadcff, 0x3d4d3c, 0.88);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
  sunLight.position.set(160, 115, 125);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 8;
  sunLight.shadow.camera.far = 620;
  const dShadow = 150;
  sunLight.shadow.camera.left = -dShadow;
  sunLight.shadow.camera.right = dShadow;
  sunLight.shadow.camera.top = dShadow;
  sunLight.shadow.camera.bottom = -dShadow;
  sunLight.shadow.bias = -0.0004;
  scene.add(sunLight);

  // Subsystems
  const terrainSystem = createTerrainSystem({ scene, baseUrl: BASE });
  const assetManager = createAssetManager({ baseUrl: BASE });
  const worldBuilder = createWorldBuilder({
    scene,
    assetManager,
    terrainSystem,
    baseUrl: BASE,
  });
  const collisionSystem = createCollisionSystem({ worldBuilder, assetManager });
  const cameraRig = createCameraRig({ camera, terrainSystem, collisionSystem });

  let devEditor = null;
  const inspector = createInspector({
    scene,
    camera,
    renderer,
    worldBuilder,
    baseUrl: BASE,
    isDevEditorOpen: () => devEditor?.isOpen() ?? false,
  });

  devEditor = createDevEditor({
    scene,
    camera,
    renderer,
    assetManager,
    worldBuilder,
    collisionSystem,
    onToggleOpen(open) {
      if (open) inspector.closeInspection();
      const devBtn = document.getElementById('b-dev-toggle-btn');
      devBtn?.classList.toggle('active', open);
    },
  });
  if (!IS_DEV) {
    document.getElementById('b-dev-toggle-btn')?.classList.add('hidden');
    document.getElementById('b-dev-key-hint')?.classList.add('hidden');
  }

  // Low-poly Walkable Character + Electric Scooter
  const playerGroup = new THREE.Group();
  scene.add(playerGroup);

  const walkerModel = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: 0xd97724, roughness: 0.75 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x253548, roughness: 0.88 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf0c29c, roughness: 0.68 });
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.82 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.72, 0.28), coatMat);
  torso.position.y = 1.14;
  torso.castShadow = true;
  walkerModel.add(torso);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.18), bagMat);
  backpack.position.set(0, 1.18, 0.21);
  backpack.castShadow = true;
  walkerModel.add(backpack);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), skinMat);
  head.position.y = 1.7;
  head.castShadow = true;
  walkerModel.add(head);

  const hair = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.12, 0.36),
    new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9 }),
  );
  hair.position.y = 1.85;
  walkerModel.add(hair);

  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.76, 0.2), pantsMat);
  leftLeg.position.set(-0.13, 0.38, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.76, 0.2), pantsMat);
  rightLeg.position.set(0.13, 0.38, 0);
  rightLeg.castShadow = true;
  walkerModel.add(leftLeg, rightLeg);
  playerGroup.add(walkerModel);

  const scooterMesh = new THREE.Group();
  const bodyScooter = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.4, 1.58),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.38, metalness: 0.28 }),
  );
  bodyScooter.position.set(0, 0.5, 0);
  bodyScooter.castShadow = true;
  scooterMesh.add(bodyScooter);
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.6, roughness: 0.4 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.96, 8), darkMetal);
  handle.position.set(0, 0.94, -0.6);
  scooterMesh.add(handle);
  const wheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.15, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
  const fw = new THREE.Mesh(wheelGeo, wheelMat);
  fw.position.set(0, 0.26, -0.62);
  const rw = new THREE.Mesh(wheelGeo, wheelMat);
  rw.position.set(0, 0.26, 0.62);
  scooterMesh.add(fw, rw);
  const headLight = new THREE.SpotLight(0xfff4d6, 0, 26, Math.PI / 5, 0.5, 1.5);
  headLight.position.set(0, 0.92, -0.72);
  headLight.target.position.set(0, 0.2, -12);
  scooterMesh.add(headLight, headLight.target);
  scooterMesh.visible = false;
  playerGroup.add(scooterMesh);

  // Player state: start right on the bluestone steps in front of Lin Yan Rouyan Shop so user sees the rich shopfront immediately, or Old Street
  const player = {
    x: 4.35,
    y: terrainSystem.getTerrainHeight(4.35, 25.4),
    z: 25.4,
    vy: 0,
    yaw: Math.PI,
    speed: 0,
    grounded: true,
    mode: 'walk',
    weather: 'morning',
  };

  const keys = new Set();
  const visitedPois = new Set();
  const poiButtons = new Map();
  let pois = [];
  let activePoiToastId = null;
  let toastTimer = null;
  let isPointerDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  function syncAvatarVisibility() {
    const firstPerson = cameraRig.getViewMode() === 'first' && player.mode !== 'drone';
    walkerModel.visible = player.mode !== 'drone' && !firstPerson;
    scooterMesh.visible = player.mode === 'scooter' && !firstPerson;
    walkerModel.position.y = player.mode === 'scooter' ? 0.34 : 0;

    const viewBtn = document.getElementById('b-view-btn');
    if (viewBtn) {
      viewBtn.textContent =
        cameraRig.getViewMode() === 'first' ? '👁️ 视角：第一人称端详 (V)' : '🎥 视角：第三人称漫游 (V)';
      viewBtn.classList.toggle('active', cameraRig.getViewMode() === 'first');
    }
  }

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

    worldBuilder.updateEnvironmentLighting(p.nightFactor);
    headLight.intensity = player.mode === 'scooter' ? p.nightFactor * 14 : 0;

    document.querySelectorAll('#b-weather-modes .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.weather === name);
    });
  }

  function setTravelMode(mode) {
    player.mode = mode;
    if (mode === 'drone') {
      cameraRig.setPose({ dist: 1.5 });
      const groundY = terrainSystem.getTerrainHeight(player.x, player.z);
      player.y = Math.max(player.y, groundY + 20);
    } else {
      cameraRig.setPose({ dist: mode === 'scooter' ? 7.4 : 5.4 });
      const groundY = collisionSystem.getSupportSurfaceY(
        player.x,
        player.z,
        terrainSystem.getTerrainHeight(player.x, player.z),
      );
      player.y = groundY;
      player.vy = 0;
      player.grounded = true;
      const zone = collisionSystem.queryIndoorZone(player.x, player.y, player.z);
      cameraRig.snapImmediate(player, zone);
    }
    syncAvatarVisibility();
    applyWeather(player.weather);
    document.querySelectorAll('#b-travel-modes .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.travel === mode);
    });
  }

  function markPoiVisited(id) {
    if (!id) return;
    if (!visitedPois.has(id)) {
      visitedPois.add(id);
      const btn = poiButtons.get(id);
      if (btn) btn.classList.add('visited');
      const total = Math.max(6, pois.length);
      const visitedEl = document.getElementById('b-visited');
      if (visitedEl) visitedEl.textContent = `${visitedPois.size} / ${total}`;
    }
  }

  function showPoiToast(title, desc) {
    const toast = document.getElementById('b-poi-toast');
    const titleEl = document.getElementById('b-poi-toast-title');
    const descEl = document.getElementById('b-poi-toast-desc');
    if (!toast || !titleEl || !descEl) return;
    titleEl.textContent = title;
    descEl.textContent = desc;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 5200);
  }

  function teleportToRouyanShop() {
    inspector.closeInspection();
    if (player.mode === 'drone') {
      setTravelMode('walk');
    }
    const placement = terrainSystem.getPlotPlacement('rouyan_shop_plot');
    const px = placement ? placement.x : 4.5;
    const pz = placement ? placement.z : 22.0;

    // Land 3.3m down the bluestone steps directly facing the open doorway, green signboard, owl papercut & pinwheel
    player.x = px - 0.12;
    player.z = pz + 3.35;
    player.y = collisionSystem.getSupportSurfaceY(
      player.x,
      player.z,
      terrainSystem.getTerrainHeight(player.x, player.z),
    );
    player.vy = 0;
    player.grounded = true;
    player.yaw = Math.PI;

    cameraRig.setViewMode('third');
    cameraRig.setPose({ yaw: 0, pitch: 0.08, dist: 4.3 });
    syncAvatarVisibility();
    cameraRig.snapImmediate(player, null);

    markPoiVisited('rouyan');
    showPoiToast(
      '🍜 福德湾林燕肉燕老铺',
      '沿青石阶往前两步即可步入铺内，近处按 E 可端详木墩、蒸笼、奖状等物件并与实拍原片对照。',
    );
  }

  function teleportToPoi(poi) {
    if (poi.id === 'rouyan') {
      teleportToRouyanShop();
      return;
    }
    inspector.closeInspection();
    player.x = poi.x;
    player.z = poi.z;
    const gY = terrainSystem.getTerrainHeight(poi.x, poi.z);
    player.y = gY + (player.mode === 'drone' ? 22 : 0);
    player.vy = 0;
    player.grounded = player.mode !== 'drone';

    let yaw = 0;
    if (poi.id === 'furnace') yaw = 0.48;
    else if (poi.id === 'mine') yaw = -0.55;
    else if (poi.id === 'pavilion') yaw = Math.PI;
    cameraRig.setPose({ yaw, pitch: 0.22, dist: player.mode === 'scooter' ? 7.4 : 5.6 });
    if (player.mode !== 'drone') {
      cameraRig.snapImmediate(player, collisionSystem.queryIndoorZone(player.x, player.y, player.z));
    }
    showPoiToast(`📍 ${poi.name}`, poi.desc);
    markPoiVisited(poi.id);
  }

  function populatePoiButtons() {
    const poiListEl = document.getElementById('b-poi-list');
    if (!poiListEl) return;
    poiListEl.innerHTML = '';
    poiButtons.clear();
    pois = worldBuilder.getPois();
    for (const poi of pois) {
      const btn = document.createElement('button');
      btn.className = 'poi-btn';
      if (visitedPois.has(poi.id)) btn.classList.add('visited');
      btn.textContent = poi.short;
      btn.addEventListener('click', () => teleportToPoi(poi));
      poiListEl.appendChild(btn);
      poiButtons.set(poi.id, btn);
    }
  }

  // Bootstrap Catalog + World + Walkable Prefab + Real GIS DEM
  async function bootstrapWorld() {
    const statusEl = document.getElementById('b-gis-status');
    try {
      await assetManager.loadCatalog();
      await worldBuilder.loadWorldAndPrefabs();
      collisionSystem.rebuildColliders();
      populatePoiButtons();
      applyWeather(player.weather);

      // Position player right on the bluestone steps facing Lin Yan Rouyan Shop on initial boot
      teleportToRouyanShop();
    } catch (err) {
      console.error('World bootstrap error:', err);
      if (statusEl) {
        statusEl.textContent = '场景资源加载异常';
        statusEl.className = 'status-pill err';
      }
    }

    await terrainSystem.loadRealGisData({
      onStatus({ ok, text }) {
        if (!statusEl) return;
        statusEl.textContent = text;
        statusEl.className = ok ? 'status-pill ok' : 'status-pill warn';
      },
      onRebuilt() {
        worldBuilder.rebuildSurroundingVillage();
        collisionSystem.rebuildColliders();
        applyWeather(player.weather);
        if (player.mode !== 'drone') {
          player.y = collisionSystem.getSupportSurfaceY(
            player.x,
            player.z,
            terrainSystem.getTerrainHeight(player.x, player.z),
          );
          const zone = collisionSystem.queryIndoorZone(player.x, player.y, player.z);
          cameraRig.snapImmediate(player, zone);
        }
      },
    });
  }

  bootstrapWorld();

  // Bind UI Controls
  document.querySelectorAll('#b-travel-modes .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTravelMode(btn.dataset.travel));
  });
  document.querySelectorAll('#b-weather-modes .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyWeather(btn.dataset.weather));
  });

  document.getElementById('b-rouyan-hero-btn')?.addEventListener('click', teleportToRouyanShop);
  document.getElementById('btn-goto-rouyan')?.addEventListener('click', teleportToRouyanShop);

  document.getElementById('b-view-btn')?.addEventListener('click', () => {
    cameraRig.toggleViewMode();
    syncAvatarVisibility();
  });

  document.getElementById('b-dev-toggle-btn')?.addEventListener('click', () => {
    devEditor.toggle();
  });

  document.getElementById('b-lock-btn')?.addEventListener('click', () => {
    if (devEditor.isOpen()) devEditor.setOpen(false);
    renderer.domElement.requestPointerLock?.();
  });

  // External GLB model importer (button + drag-and-drop onto Scheme B panel)
  const gltfLoader = new GLTFLoader();
  const glbInput = document.getElementById('b-glb-input');
  const glbBtn = document.getElementById('b-glb-btn');
  const glbStatus = document.getElementById('b-glb-status');
  const panelSchemeB = document.getElementById('panel-scheme-b');
  const dropOverlayB = document.getElementById('b-drop-overlay');

  glbBtn?.addEventListener('click', () => glbInput?.click());
  glbInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadUserGlb(file);
    glbInput.value = '';
  });

  panelSchemeB?.addEventListener('dragover', (e) => {
    if (!isActive) return;
    e.preventDefault();
    dropOverlayB?.classList.remove('hidden');
  });
  panelSchemeB?.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && panelSchemeB.contains(e.relatedTarget)) return;
    dropOverlayB?.classList.add('hidden');
  });
  panelSchemeB?.addEventListener('drop', (e) => {
    if (!isActive) return;
    e.preventDefault();
    dropOverlayB?.classList.add('hidden');
    const file = [...(e.dataTransfer?.files || [])].find((f) => /\.(glb|gltf)$/i.test(f.name));
    if (file) loadUserGlb(file);
  });

  function loadUserGlb(file) {
    const url = URL.createObjectURL(file);
    if (glbStatus) glbStatus.textContent = `正在载入 ${file.name}…`;
    gltfLoader.load(
      url,
      (gltf) => {
        const { object, dims_m } = assetManager.normalizeExternalGlb(gltf.scene);
        const yaw = cameraRig.getYaw();
        const distAhead = Math.max(2.2, Math.min(6.0, Math.max(dims_m[0], dims_m[2]) * 1.4 + 1.8));
        const placeX = player.x - Math.sin(yaw) * distAhead;
        const placeZ = player.z - Math.cos(yaw) * distAhead;
        const groundY = collisionSystem.getSupportSurfaceY(
          placeX,
          placeZ,
          terrainSystem.getTerrainHeight(placeX, placeZ),
        );
        object.position.set(placeX, groundY, placeZ);
        object.rotation.y = yaw;
        scene.add(object);
        URL.revokeObjectURL(url);
        if (glbStatus) {
          glbStatus.textContent = `已放置 ${file.name}（${dims_m[0]}×${dims_m[1]}×${dims_m[2]}m，底部居中贴地）`;
        }
      },
      undefined,
      (err) => {
        console.error(err);
        URL.revokeObjectURL(url);
        if (glbStatus) glbStatus.textContent = '导入失败，请确认是有效的 .glb / .gltf 文件';
      },
    );
  }

  // Pointer & Keyboard Controls
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (!isActive || e.button !== 0) return;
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
      cameraRig.rotateByDelta(e.movementX * 0.0025, e.movementY * 0.0021);
    } else if (isPointerDragging) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      cameraRig.rotateByDelta(dx * 0.0044, dy * 0.0036);
    }
  });
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      if (!isActive) return;
      cameraRig.zoomByWheel(e.deltaY);
    },
    { passive: true },
  );

  window.addEventListener('keydown', (e) => {
    if (!isActive) return;
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
      if (IS_DEV && e.code === 'Backquote') {
        e.preventDefault();
        devEditor.toggle();
      }
      return;
    }

    if (IS_DEV && e.code === 'Backquote') {
      e.preventDefault();
      devEditor.toggle();
      return;
    }

    keys.add(e.code);
    if (e.code === 'Digit1') setTravelMode('walk');
    if (e.code === 'Digit2') setTravelMode('scooter');
    if (e.code === 'Digit3') setTravelMode('drone');

    if (e.code === 'KeyV') {
      cameraRig.toggleViewMode();
      syncAvatarVisibility();
    }

    if (e.code === 'Escape' && inspector.isOpen()) {
      inspector.closeInspection();
    }

    if (e.code === 'KeyE') {
      if (inspector.handleInspectKey()) return;
      const nearest = findNearestPoi();
      if (nearest && nearest.dist < 28) {
        showPoiToast(`📍 ${nearest.poi.name}`, nearest.poi.desc);
        markPoiVisited(nearest.poi.id);
      }
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function findNearestPoi() {
    let best = null;
    for (const poi of pois) {
      const d = Math.hypot(player.x - poi.x, player.z - poi.z);
      if (!best || d < best.dist) best = { poi, dist: d };
    }
    return best;
  }

  // GTA Pixel Satellite Radar Minimap
  const miniCanvas = document.getElementById('b-minimap');
  const mctx = miniCanvas?.getContext('2d');

  function drawMinimap() {
    if (!miniCanvas || !mctx) return;
    const w = miniCanvas.width;
    const h = miniCanvas.height;
    mctx.fillStyle = '#0e1720';
    mctx.fillRect(0, 0, w, h);

    const viewSpanMeters = 240;
    const satCanvas = terrainSystem.getSatelliteCanvas();
    if (satCanvas) {
      mctx.imageSmoothingEnabled = false;
      const pxPerMeter = satCanvas.width / TERRAIN_SIZE;
      const sx = (player.x + TERRAIN_SIZE / 2) * pxPerMeter;
      const sy = (player.z + TERRAIN_SIZE / 2) * pxPerMeter;
      const halfSpanPx = (viewSpanMeters / 2) * pxPerMeter;
      mctx.drawImage(
        satCanvas,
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

    const scale = w / viewSpanMeters;

    // Highlight Rouyan Shop footprint on radar
    const shopPlot = terrainSystem.getPlotPlacement('rouyan_shop_plot');
    if (shopPlot) {
      const rx = (shopPlot.x - player.x) * scale + w / 2;
      const rz = (shopPlot.z - 2.5 - player.z) * scale + h / 2;
      const rw = Math.max(6, 5.6 * scale);
      const rh = Math.max(6, 5.6 * scale);
      mctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
      mctx.strokeStyle = '#fbbf24';
      mctx.lineWidth = 1.5;
      mctx.fillRect(rx - rw / 2, rz - rh / 2, rw, rh);
      mctx.strokeRect(rx - rw / 2, rz - rh / 2, rw, rh);
    }

    for (const poi of pois) {
      const dx = (poi.x - player.x) * scale + w / 2;
      const dz = (poi.z - player.z) * scale + h / 2;
      if (dx < 6 || dx > w - 6 || dz < 6 || dz > h - 6) continue;
      mctx.beginPath();
      mctx.arc(dx, dz, poi.id === 'rouyan' ? 5.2 : 4.2, 0, Math.PI * 2);
      mctx.fillStyle = visitedPois.has(poi.id) ? '#4ade80' : '#fbbf24';
      mctx.fill();
      mctx.strokeStyle = '#090d14';
      mctx.lineWidth = 1.5;
      mctx.stroke();
    }

    mctx.save();
    mctx.translate(w / 2, h / 2);
    mctx.rotate(-cameraRig.getYaw());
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

  // Main Simulation & Render Loop
  const clock = new THREE.Clock();
  let walkCycle = 0;

  function tick() {
    if (!isActive) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    let forward = 0;
    let strafe = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;

    const activeIndoor = collisionSystem.queryIndoorZone(player.x, player.y, player.z);
    const isSprint = keys.has('ShiftLeft') || keys.has('ShiftRight');

    // Slightly calmer indoor walking pace so navigating around tables & stools feels natural
    let baseSpeed;
    if (player.mode === 'drone') {
      baseSpeed = isSprint ? 48 : 22;
    } else if (player.mode === 'scooter') {
      baseSpeed = isSprint ? 23 : 14.5;
    } else if (activeIndoor) {
      baseSpeed = isSprint ? 5.2 : 3.2;
    } else {
      baseSpeed = isSprint ? 9.8 : 5.2;
    }

    const inputLen = Math.hypot(forward, strafe);
    const yaw = cameraRig.getYaw();

    if (inputLen > 0) {
      forward /= inputLen;
      strafe /= inputLen;
      const moveX = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * baseSpeed;
      const moveZ = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * baseSpeed;

      const rawNextX = THREE.MathUtils.clamp(player.x + moveX * dt, -TERRAIN_SIZE * 0.45, TERRAIN_SIZE * 0.45);
      const rawNextZ = THREE.MathUtils.clamp(player.z + moveZ * dt, -TERRAIN_SIZE * 0.45, TERRAIN_SIZE * 0.45);

      if (player.mode === 'drone') {
        player.x = rawNextX;
        player.z = rawNextZ;
      } else {
        const radius = player.mode === 'scooter' ? 0.36 : 0.27;
        const resolved = collisionSystem.resolveHorizontalMove(
          player.x,
          player.z,
          rawNextX,
          rawNextZ,
          player.y,
          radius,
        );
        player.x = resolved.x;
        player.z = resolved.z;
      }

      player.speed = baseSpeed;

      const targetYaw = cameraRig.getViewMode() === 'first' ? yaw + Math.PI : Math.atan2(moveX, moveZ) + Math.PI;
      let diff = targetYaw - player.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.yaw += diff * Math.min(1, dt * 11);
    } else {
      player.speed *= 0.82;
      if (cameraRig.getViewMode() === 'first') {
        player.yaw = yaw + Math.PI;
      }
    }

    const rawGroundY = terrainSystem.getTerrainHeight(player.x, player.z);
    const groundY =
      player.mode === 'drone'
        ? rawGroundY
        : collisionSystem.getSupportSurfaceY(player.x, player.z, rawGroundY);

    if (player.mode === 'drone') {
      if (keys.has('Space')) player.y += baseSpeed * 0.7 * dt;
      if (keys.has('KeyC') || keys.has('ControlLeft')) player.y -= baseSpeed * 0.7 * dt;
      player.y = Math.max(groundY + 2.5, Math.min(groundY + 220, player.y));
    } else {
      if (keys.has('Space') && player.grounded && !activeIndoor) {
        player.vy = 7.0;
        player.grounded = false;
      }
      player.vy -= 19.5 * dt;
      player.y += player.vy * dt;

      if (activeIndoor && player.y + 1.72 > activeIndoor.ceilingY) {
        player.y = activeIndoor.ceilingY - 1.72;
        player.vy = Math.min(0, player.vy);
      }

      if (player.y <= groundY + 0.02 && player.vy <= 0) {
        player.y = groundY;
        player.vy = 0;
        player.grounded = true;
      }
    }

    const postZone = collisionSystem.queryIndoorZone(player.x, player.y, player.z);

    playerGroup.position.set(player.x, player.y, player.z);
    playerGroup.rotation.y = player.yaw;
    if (player.mode === 'walk' && inputLen > 0) {
      walkCycle += dt * (isSprint ? 12 : 8);
      leftLeg.rotation.x = Math.sin(walkCycle) * 0.52;
      rightLeg.rotation.x = -Math.sin(walkCycle) * 0.52;
    } else {
      leftLeg.rotation.x *= 0.8;
      rightLeg.rotation.x *= 0.8;
    }

    worldBuilder.updateAmbientAnimations(elapsed, dt);
    cameraRig.update(player, dt, postZone, false);
    inspector.update(player);
    devEditor.update();

    // Update Telemetry
    const zoneEl = document.getElementById('b-zone-name');
    if (postZone) {
      if (zoneEl) zoneEl.textContent = `${postZone.name}（室内）`;
      markPoiVisited('rouyan');
    } else {
      const nearest = findNearestPoi();
      if (nearest) {
        if (zoneEl) {
          zoneEl.textContent = nearest.dist < 38 ? nearest.poi.name : '鸡笼山周边山林';
        }
        if (nearest.dist < 12 && activePoiToastId !== nearest.poi.id && nearest.poi.id !== 'rouyan') {
          activePoiToastId = nearest.poi.id;
          showPoiToast(`📍 ${nearest.poi.name}`, nearest.poi.desc);
          markPoiVisited(nearest.poi.id);
        }
      }
    }

    const elevEl = document.getElementById('b-elevation');
    if (elevEl) {
      elevEl.textContent = `${Math.round(terrainSystem.getBaseRealElevation() + player.y)} m`;
    }
    const speedEl = document.getElementById('b-speed');
    if (speedEl) {
      speedEl.textContent = `${(player.speed * 3.6).toFixed(1)} km/h`;
    }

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
    teleportToRouyanShop,
    setActive(active) {
      isActive = active;
      if (active) {
        onResize();
        clock.getDelta();
        tick();
      } else {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        document.exitPointerLock?.();
      }
    },
  };
}
