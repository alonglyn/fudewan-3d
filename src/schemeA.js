import * as THREE from 'three';
import * as GaussianSplats3D from '@mkkellogg/gaussian-splats-3d';

const BASE = import.meta.env.BASE_URL;

const DEFAULT_FALLBACK_PRESETS = {
  start: { pos: [-7.97, -0.62, 3.94], look: [0.64, -4.21, -1.82] },
  mid: { pos: [1.59, -0.39, 1.42], look: [1.51, -1.82, -3.30] },
  end: { pos: [6.10, 1.09, -5.66], look: [0.33, -2.43, -4.72] },
};

const ZONE_FRIENDLY_LABELS = {
  fudewan_aerial_village_fast: { icon: '⚡', title: '福德湾古村极速版（秒开）' },
  fudewan_aerial_village: { icon: '✨', title: '福德湾古村超清版（32万点）' },
  fudewan_aerial_panorama: { icon: '⛰️', title: '矾山·福德湾全域鸟瞰' },
  fudewan_old_street: { icon: '🏮', title: '福德湾老街石阶与肉燕铺' },
};

export function initSchemeA(container) {
  let isActive = false;
  let rafId = null;
  let initialBooted = false;
  let autoTour = false;
  let tourPhase = 0;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x162230);

  // Subtle reference grid (hidden by default so real 3DGS photography looks crisp & clean)
  const grid = new THREE.GridHelper(60, 30, 0x334155, 0x1e293b);
  grid.position.y = -3.0;
  grid.visible = false;
  scene.add(grid);

  const camera = new THREE.PerspectiveCamera(
    55,
    (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
    0.05,
    500,
  );

  const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  function setCameraView(posArr, lookArr) {
    camera.position.set(...posArr);
    camera.lookAt(...lookArr);
    lookEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    camera.updateMatrixWorld(true);
  }
  setCameraView(DEFAULT_FALLBACK_PRESETS.mid.pos, DEFAULT_FALLBACK_PRESETS.mid.look);

  let splatViewer = null;
  let currentOrient = 'normal';
  let currentPresets = DEFAULT_FALLBACK_PRESETS;
  let currentZoneKey = null;
  let builtinZones = [];
  let loadSeq = 0;
  let activeAbort = null;
  const customZones = [];

  const statusEl = document.getElementById('a-status');
  const progressWrapEl = document.getElementById('a-progress-wrap');
  const progressBarEl = document.getElementById('a-progress-bar');
  const progressTextEl = document.getElementById('a-progress-text');
  const builtinWrap = document.getElementById('a-builtin-zones');

  function setProgress(percent, text) {
    if (!progressWrapEl) return;
    if (percent === null) {
      progressWrapEl.classList.add('hidden');
      return;
    }
    const clamped = Math.max(0, Math.min(100, percent));
    progressWrapEl.classList.remove('hidden');
    if (progressBarEl) progressBarEl.style.width = `${clamped.toFixed(1)}%`;
    if (progressTextEl && text) progressTextEl.textContent = text;
  }
  const customListEl = document.getElementById('a-zone-list');
  const tourBtn = document.getElementById('a-tour-btn');

  function setAutoTour(enabled) {
    autoTour = enabled;
    tourBtn.textContent = enabled ? '⏸️ 停止自动巡航（点击或按 WASD 接管）' : '🎬 开启自动轨迹巡航看风景';
    tourBtn.classList.toggle('danger', enabled);
    tourBtn.classList.toggle('primary', !enabled);
  }
  tourBtn.addEventListener('click', () => setAutoTour(!autoTour));

  function nudgeSplatSort() {
    if (!splatViewer) return;
    camera.position.z += 0.005;
    camera.updateMatrixWorld(true);
    splatViewer.viewer?.forceRenderNextFrame?.();
    requestAnimationFrame(() => {
      camera.position.z -= 0.005;
      camera.updateMatrixWorld(true);
      splatViewer.viewer?.forceRenderNextFrame?.();
    });
  }

  function applySplatTransform() {
    if (!splatViewer) return;
    if (currentOrient === 'colmap') {
      splatViewer.rotation.set(Math.PI, 0, 0);
    } else if (currentOrient === 'nerfstudio') {
      splatViewer.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      splatViewer.rotation.set(0, 0, 0);
    }
    splatViewer.updateMatrixWorld(true);
    nudgeSplatSort();
  }

  function setOrientMode(mode) {
    currentOrient = mode;
    document.querySelectorAll('#a-orient-modes .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.orient === mode);
    });
    applySplatTransform();
  }

  function recreateViewer({ enableSIMDInSort = true } = {}) {
    if (splatViewer) {
      scene.remove(splatViewer);
      try {
        splatViewer.dispose();
      } catch {
        // ignore dispose cleanup
      }
      splatViewer = null;
    }
    splatViewer = new GaussianSplats3D.DropInViewer({
      gpuAcceleratedSort: false,
      sharedMemoryForWorkers: false,
      enableSIMDInSort,
      dynamicScene: false,
      sphericalHarmonicsDegree: 0,
      splatRenderMode: GaussianSplats3D.SplatRenderMode.ThreeD,
    });
    scene.add(splatViewer);
    applySplatTransform();
  }

  function detectFormat(filename) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.ksplat')) return GaussianSplats3D.SceneFormat.KSplat;
    if (lower.endsWith('.splat')) return GaussianSplats3D.SceneFormat.Splat;
    return GaussianSplats3D.SceneFormat.Ply;
  }

  async function fetchArrayBufferWithProgress(url, signal, onProgress) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!res.body || typeof res.body.getReader !== 'function') {
      return await res.arrayBuffer();
    }
    const rawLength = res.headers.get('Content-Length');
    const totalBytes = rawLength ? parseInt(rawLength, 10) : 0;
    const reader = res.body.getReader();
    const chunks = [];
    let loadedBytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      loadedBytes += value.byteLength;
      if (onProgress) onProgress(loadedBytes, totalBytes);
    }
    const merged = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged.buffer;
  }

  function parseSplatBuffer(arrayBuffer, format) {
    if (format === GaussianSplats3D.SceneFormat.Splat) {
      return GaussianSplats3D.SplatLoader.loadFromFileData(arrayBuffer, 1, 0, true);
    }
    if (format === GaussianSplats3D.SceneFormat.KSplat) {
      return GaussianSplats3D.KSplatLoader.loadFromFileData(arrayBuffer);
    }
    return GaussianSplats3D.PlyLoader.loadFromFileData(arrayBuffer, 1, 0, true, 0);
  }

  async function loadSplatSource(url, label, format, presets = null, orient = 'normal') {
    if (activeAbort) activeAbort.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const mySeq = ++loadSeq;

    setAutoTour(false);
    statusEl.textContent = `下载 ${label}…`;
    statusEl.className = 'status-pill warn';
    setProgress(4, `准备下载 ${label}…`);
    if (presets) {
      currentPresets = presets;
      setCameraView(presets.mid.pos, presets.mid.look);
      document.querySelectorAll('#a-presets .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.view === 'mid');
      });
    }

    try {
      const arrayBuffer = await fetchArrayBufferWithProgress(url, controller.signal, (loadedBytes, totalBytes) => {
        if (mySeq !== loadSeq) return;
        const loadedMB = (loadedBytes / 1048576).toFixed(1);
        if (totalBytes > 0 && loadedBytes <= totalBytes) {
          const totalMB = (totalBytes / 1048576).toFixed(1);
          const pct = Math.min(90, (loadedBytes / totalBytes) * 90);
          statusEl.textContent = `下载中 ${loadedMB} / ${totalMB} MB`;
          setProgress(pct, `正在下载实景数据：${loadedMB} / ${totalMB} MB (${Math.round((loadedBytes / totalBytes) * 100)}%)`);
        } else {
          statusEl.textContent = `下载中 ${loadedMB} MB`;
          setProgress(45, `正在下载实景数据：${loadedMB} MB`);
        }
      });
      if (mySeq !== loadSeq) return;

      statusEl.textContent = '解析 3DGS 点云…';
      setProgress(93, '正在解析 3DGS 高斯点云…');
      const splatBuffer = await parseSplatBuffer(arrayBuffer, format);
      if (mySeq !== loadSeq) return;

      statusEl.textContent = '初始化 3DGS 渲染…';
      setProgress(97, '正在上传显存并排序…');
      const mountSplatBuffer = async (enableSIMDInSort) => {
        recreateViewer({ enableSIMDInSort });
        setOrientMode(orient);
        renderer.render(scene, camera);
        await splatViewer.viewer.addSplatBuffers(
          [splatBuffer],
          [{ position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], splatAlphaRemovalThreshold: 1 }],
          true,
          false,
          false,
          false,
          false,
        );
      };

      try {
        await mountSplatBuffer(true);
      } catch (simdErr) {
        if (mySeq !== loadSeq) return;
        console.warn('3DGS SIMD sort worker init failed, retrying without SIMD:', simdErr);
        await mountSplatBuffer(false);
      }
      if (mySeq !== loadSeq) return;

      if (presets) {
        setCameraView(presets.mid.pos, presets.mid.look);
      }
      applySplatTransform();
      renderer.render(scene, camera);
      setProgress(100, '加载完成');
      setTimeout(() => {
        if (mySeq === loadSeq) setProgress(null);
      }, 350);
      statusEl.textContent = `已加载：${label}`;
      statusEl.className = 'status-pill ok';
    } catch (err) {
      if (err?.name === 'AbortError' || mySeq !== loadSeq) return;
      console.error('3DGS load error:', err);
      setProgress(null);
      statusEl.textContent = `加载失败：${err?.message || '请刷新重试'}`;
      statusEl.className = 'status-pill err';
    } finally {
      if (activeAbort === controller) activeAbort = null;
    }
  }

  function renderBuiltinButtons() {
    builtinWrap.innerHTML = '';
    builtinZones.forEach((z) => {
      const info = ZONE_FRIENDLY_LABELS[z.zone] || { icon: '📍', title: z.label || z.zone };
      const btn = document.createElement('button');
      btn.className = `builtin-zone-btn${currentZoneKey === z.zone ? ' active' : ''}`;
      btn.innerHTML = `<span>${info.icon} ${info.title}</span><span class="zone-meta-badge">${z.psnr} dB · ${z.sizeMB}MB</span>`;
      btn.addEventListener('click', () => {
        currentZoneKey = z.zone;
        renderBuiltinButtons();
        loadSplatSource(`${BASE}splats/${z.plyFile}`, info.title, detectFormat(z.plyFile), z.presets, 'normal');
      });
      builtinWrap.appendChild(btn);
    });
  }

  function renderCustomChips(activeName) {
    if (customZones.length === 0) {
      customListEl.classList.add('hidden');
      return;
    }
    customListEl.classList.remove('hidden');
    customListEl.innerHTML = '';
    customZones.forEach((z) => {
      const btn = document.createElement('button');
      btn.className = `zone-chip${z.name === activeName ? ' active' : ''}`;
      btn.textContent = `📂 ${z.name}`;
      btn.addEventListener('click', () => {
        currentZoneKey = null;
        renderBuiltinButtons();
        loadSplatSource(z.url, z.name, z.format, null, z.orient);
      });
      customListEl.appendChild(btn);
    });
  }

  async function bootBuiltinManifest() {
    initialBooted = true;
    try {
      const data = await fetch(`${BASE}splats/manifest.json`).then((r) => r.json());
      if (Array.isArray(data) && data.length > 0) {
        // Put the crispest aerial village & panorama scenes first
        const order = ['fudewan_aerial_village_fast', 'fudewan_aerial_village', 'fudewan_aerial_panorama', 'fudewan_old_street'];
        builtinZones = data.sort((a, b) => {
          const ia = order.indexOf(a.zone);
          const ib = order.indexOf(b.zone);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
        const first = builtinZones[0];
        currentZoneKey = first.zone;
        renderBuiltinButtons();
        const info = ZONE_FRIENDLY_LABELS[first.zone] || { title: first.label };
        await loadSplatSource(`${BASE}splats/${first.plyFile}`, info.title, detectFormat(first.plyFile), first.presets, 'normal');
        return;
      }
    } catch (err) {
      console.warn('manifest.json load failed, falling back:', err);
    }
    await loadSplatSource(`${BASE}splats/fudewan_aerial_village_fast.splat`, '福德湾古村极速版（秒开）', GaussianSplats3D.SceneFormat.Splat, DEFAULT_FALLBACK_PRESETS, 'normal');
  }

  async function loadLocalFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    let lastZone = null;
    for (const file of files) {
      const blobUrl = URL.createObjectURL(file);
      const fmt = detectFormat(file.name);
      const guessedOrient = file.name.toLowerCase().includes('fudewan_') ? 'normal' : 'nerfstudio';
      const existing = customZones.find((z) => z.name === file.name);
      if (existing) {
        URL.revokeObjectURL(existing.url);
        existing.url = blobUrl;
        existing.format = fmt;
        existing.orient = guessedOrient;
        lastZone = existing;
      } else {
        const entry = { name: file.name, url: blobUrl, format: fmt, orient: guessedOrient };
        customZones.push(entry);
        lastZone = entry;
      }
    }
    if (lastZone) {
      currentZoneKey = null;
      renderBuiltinButtons();
      renderCustomChips(lastZone.name);
      setCameraView([0, 1.5, 5.5], [0, 0, 0]);
      await loadSplatSource(lastZone.url, lastZone.name, lastZone.format, null, lastZone.orient);
    }
  }

  // UI Bindings
  const fileInput = document.getElementById('a-file-input');
  document.getElementById('a-upload-btn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) loadLocalFiles(e.target.files);
    fileInput.value = '';
  });

  document.querySelectorAll('#a-orient-modes .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setOrientMode(btn.dataset.orient));
  });

  document.getElementById('a-grid-toggle').addEventListener('click', () => {
    grid.visible = !grid.visible;
  });

  // Drag & Drop
  const panelEl = document.getElementById('panel-scheme-a');
  const dropOverlay = document.getElementById('a-drop-overlay');
  panelEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropOverlay.classList.remove('hidden');
  });
  panelEl.addEventListener('dragleave', (e) => {
    if (e.target === dropOverlay) dropOverlay.classList.add('hidden');
  });
  panelEl.addEventListener('drop', (e) => {
    e.preventDefault();
    dropOverlay.classList.add('hidden');
    if (e.dataTransfer?.files?.length) loadLocalFiles(e.dataTransfer.files);
  });

  // Speed & Camera Presets
  let moveSpeed = 2.4;
  const speedRange = document.getElementById('a-speed-range');
  const speedVal = document.getElementById('a-speed-val');
  speedRange.addEventListener('input', () => {
    moveSpeed = parseFloat(speedRange.value);
    speedVal.textContent = moveSpeed.toFixed(1);
  });

  document.querySelectorAll('#a-presets .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAutoTour(false);
      const p = currentPresets[btn.dataset.view];
      if (!p) return;
      setCameraView(p.pos, p.look);
      nudgeSplatSort();
      document.querySelectorAll('#a-presets .seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Fly Camera Controls
  const keys = new Set();
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (!isActive) return;
    setAutoTour(false);
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('mouseup', () => {
    dragging = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (!isActive || !dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    lookEuler.y -= dx * 0.004;
    lookEuler.x = THREE.MathUtils.clamp(lookEuler.x - dy * 0.0036, -Math.PI / 2.2, Math.PI / 2.2);
    camera.quaternion.setFromEuler(lookEuler);
  });
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      if (!isActive) return;
      setAutoTour(false);
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(forward, -e.deltaY * 0.004);
    },
    { passive: true },
  );

  window.addEventListener('keydown', (e) => {
    if (!isActive) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      setAutoTour(false);
    }
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  const clock = new THREE.Clock();
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();

  function tick() {
    if (!isActive) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);

    if (autoTour && currentPresets.start && currentPresets.mid && currentPresets.end) {
      tourPhase += dt * 0.14;
      const t = (Math.sin(tourPhase - Math.PI / 2) + 1) * 0.5; // smooth 0 -> 1 -> 0
      const p0 = new THREE.Vector3(...currentPresets.start.pos);
      const p1 = new THREE.Vector3(...currentPresets.mid.pos);
      const p2 = new THREE.Vector3(...currentPresets.end.pos);
      const l0 = new THREE.Vector3(...currentPresets.start.look);
      const l1 = new THREE.Vector3(...currentPresets.mid.look);
      const l2 = new THREE.Vector3(...currentPresets.end.look);
      // Quadratic Bezier along real reconstructed drone/walking path
      const inv = 1 - t;
      tmpPos.set(0, 0, 0).addScaledVector(p0, inv * inv).addScaledVector(p1, 2 * inv * t).addScaledVector(p2, t * t);
      tmpLook.set(0, 0, 0).addScaledVector(l0, inv * inv).addScaledVector(l1, 2 * inv * t).addScaledVector(l2, t * t);
      camera.position.copy(tmpPos);
      camera.lookAt(tmpLook);
      lookEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    } else {
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.4 : 1.0;
      const step = moveSpeed * boost * dt;

      forwardVec.set(0, 0, -1).applyQuaternion(camera.quaternion);
      rightVec.set(1, 0, 0).applyQuaternion(camera.quaternion);

      if (keys.has('KeyW') || keys.has('ArrowUp')) camera.position.addScaledVector(forwardVec, step);
      if (keys.has('KeyS') || keys.has('ArrowDown')) camera.position.addScaledVector(forwardVec, -step);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) camera.position.addScaledVector(rightVec, -step);
      if (keys.has('KeyD') || keys.has('ArrowRight')) camera.position.addScaledVector(rightVec, step);
      if (keys.has('KeyE') || keys.has('Space')) camera.position.y += step;
      if (keys.has('KeyQ') || keys.has('ControlLeft')) camera.position.y -= step;
    }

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
        if (!initialBooted) {
          bootBuiltinManifest();
        }
        clock.getDelta();
        tick();
      } else if (rafId) {
        setAutoTour(false);
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
