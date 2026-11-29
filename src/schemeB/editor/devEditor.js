import * as THREE from 'three';

const CATEGORY_LABELS = {
  furniture: '老铺家具',
  prop: '饮食器物',
  signage: '临街招幌',
  decal: '岁月印记',
  utility: '营生设施',
  foliage: '石阶草木',
  shell_mat: '古建肌理',
};

const CATEGORY_ORDER = ['furniture', 'prop', 'signage', 'decal', 'utility', 'foliage', 'shell_mat'];

const STATUS_LABELS = {
  draft: '待重生成',
  rejected: '驳回重绘',
  approved: '已通过',
};

const DEFAULT_SUPPORT_BY_MOUNT = {
  floor: { surfaceId: 'room_floor', pos: [0, 0, -1.6], rotY: 0 },
  tabletop: { parentInstanceId: 'dining_table', socketId: 'top', pos: [0.45, 0.79, -2.72], rotY: 0 },
  wall: { surfaceId: 'back_wall', pos: [-0.45, 1.72, -5.0], rotY: 0 },
  ceiling: { surfaceId: 'room_ceiling', pos: [0, 3.05, -1.8], rotY: 0 },
  eave: { parentInstanceId: 'street_awning', socketId: 'underside', pos: [0, 2.725, 0.8], rotY: 0 },
  pipe: { parentInstanceId: 'facade_pipe', socketId: 'outlet', pos: [2.42, 0.52, 0.084], rotY: 0 },
};

function roundNum(v) {
  return Math.round(Number(v) * 1000) / 1000;
}

function snapQuarterTurnDegrees(rawDeg) {
  const deg = Number.isFinite(rawDeg) ? rawDeg : 0;
  const turns = Math.round(deg / 90);
  const normalizedTurns = ((turns % 4) + 4) % 4;
  return {
    turns: normalizedTurns,
    deg: normalizedTurns * 90,
    rad: normalizedTurns * (Math.PI / 2),
  };
}

const IS_DEV = Boolean(import.meta.env?.DEV);

export function createDevEditor({
  scene,
  camera,
  renderer,
  assetManager,
  worldBuilder,
  collisionSystem,
  onToggleOpen,
}) {
  let open = false;
  let selectedEntry = null; // { prefabId, instanceId, data, object, asset }
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const selectionHelper = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#38bdf8'));
  selectionHelper.visible = false;
  scene.add(selectionHelper);

  const panelEl = document.getElementById('b-dev-editor');
  const closeBtn = document.getElementById('b-dev-close');
  const selNameEl = document.getElementById('b-dev-sel-name');
  const selIdEl = document.getElementById('b-dev-sel-id');
  const inputX = document.getElementById('b-dev-x');
  const inputY = document.getElementById('b-dev-y');
  const inputZ = document.getElementById('b-dev-z');
  const inputRotY = document.getElementById('b-dev-roty');
  const inputScale = document.getElementById('b-dev-scale');
  const btnRotMinus = document.getElementById('b-dev-rot-minus');
  const btnRotPlus = document.getElementById('b-dev-rot-plus');

  const catalogSelect = document.getElementById('b-dev-catalog-select');
  const btnAddInstance = document.getElementById('b-dev-add-btn');
  const btnSavePrefab = document.getElementById('b-dev-save-btn');
  const flagStatusSelect = document.getElementById('b-dev-flag-status');
  const flagNoteInput = document.getElementById('b-dev-flag-note');
  const btnFlagAsset = document.getElementById('b-dev-flag-btn');
  const feedbackEl = document.getElementById('b-dev-feedback');

  function setFeedback(text, tone = 'info') {
    if (!feedbackEl) return;
    feedbackEl.textContent = text;
    feedbackEl.dataset.tone = tone;
  }

  function populateCatalogSelect() {
    if (!catalogSelect) return;
    catalogSelect.innerHTML = '';
    const assets = assetManager
      .getAllAssets()
      .filter((a) => a.category !== 'shell_mat')
      .slice()
      .sort(
        (a, b) =>
          CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
          a.name.localeCompare(b.name, 'zh-CN'),
      );

    for (const asset of assets) {
      const opt = document.createElement('option');
      opt.value = asset.id;
      const catLabel = CATEGORY_LABELS[asset.category] || '古村风物';
      opt.textContent = `${catLabel} · ${asset.name}`;
      catalogSelect.appendChild(opt);
    }
  }

  function syncInputsFromSelection() {
    const hasSel = Boolean(selectedEntry);
    const controls = [inputX, inputY, inputZ, inputRotY, inputScale, btnRotMinus, btnRotPlus, btnFlagAsset];
    for (const el of controls) {
      if (el) el.disabled = !hasSel;
    }

    if (!hasSel) {
      if (selNameEl) selNameEl.textContent = '点击场景中任意老铺物件选中';
      if (selIdEl) selIdEl.textContent = '尚未选中物件';
      selectionHelper.visible = false;
      return;
    }

    const { data, asset, object } = selectedEntry;
    const catLabel = asset ? CATEGORY_LABELS[asset.category] || '古村风物' : '古村风物';
    const dimsStr = asset?.dims_m
      ? `${asset.dims_m[0].toFixed(2)}×${asset.dims_m[1].toFixed(2)}×${asset.dims_m[2].toFixed(2)} m`
      : '';
    if (selNameEl) selNameEl.textContent = asset ? asset.name : '老铺物件';
    if (selIdEl) selIdEl.textContent = dimsStr ? `${catLabel} · ${dimsStr}` : catLabel;
    if (inputX) inputX.value = roundNum(data.position[0]);
    if (inputY) inputY.value = roundNum(data.position[1]);
    if (inputZ) inputZ.value = roundNum(data.position[2]);

    const snapped = snapQuarterTurnDegrees(((data.rotation?.[1] || 0) * 180) / Math.PI);
    if (inputRotY) inputRotY.value = snapped.deg;
    if (inputScale) inputScale.value = roundNum(typeof data.scale === 'number' ? data.scale : 1);
    if (flagStatusSelect && asset?.status) {
      flagStatusSelect.value = asset.status === 'approved' ? 'draft' : asset.status;
    }

    selectionHelper.box.setFromObject(object);
    selectionHelper.visible = open;
  }

  function applyTransformFromInputs(commitSnapToInput = false) {
    if (!selectedEntry) return;
    const x = parseFloat(inputX?.value);
    const y = parseFloat(inputY?.value);
    const z = parseFloat(inputZ?.value);
    const rawDegY = parseFloat(inputRotY?.value);
    const sc = THREE.MathUtils.clamp(parseFloat(inputScale?.value) || 1, 0.1, 5.0);

    if ([x, y, z, rawDegY].some((n) => Number.isNaN(n))) return;

    const snapped = snapQuarterTurnDegrees(rawDegY);
    if (commitSnapToInput && inputRotY) {
      if (Math.abs(rawDegY - snapped.deg) > 1e-3 && Math.abs(((rawDegY % 360) + 360) % 360 - snapped.deg) > 1e-3) {
        setFeedback(`已自动吸附至 ${snapped.deg}°（仅支持 90° 倍数旋转）`, 'info');
      }
      inputRotY.value = snapped.deg;
    }

    selectedEntry.data.position = [roundNum(x), roundNum(y), roundNum(z)];
    selectedEntry.data.rotation = [0, snapped.rad, 0];
    if (Math.abs(sc - 1) < 1e-3) {
      delete selectedEntry.data.scale;
    } else {
      selectedEntry.data.scale = roundNum(sc);
    }

    selectedEntry.object.position.set(...selectedEntry.data.position);
    selectedEntry.object.rotation.set(0, snapped.rad, 0);
    selectedEntry.object.scale.setScalar(sc);

    selectionHelper.box.setFromObject(selectedEntry.object);
    collisionSystem.rebuildColliders();
  }

  function selectInstanceObject(rootObj) {
    const meta = rootObj?.userData?.inspectMeta;
    if (!meta) return;
    const prefabEntry = worldBuilder.getPrefabEntry(meta.prefabId);
    const instRecord = prefabEntry?.instanceMap.get(meta.instanceId);
    if (!instRecord) return;

    selectedEntry = {
      prefabId: meta.prefabId,
      instanceId: meta.instanceId,
      data: instRecord.data,
      object: instRecord.object,
      asset: instRecord.asset || assetManager.getAsset(meta.assetId),
    };
    syncInputsFromSelection();
    setFeedback(`已选中「${selectedEntry.asset?.name || '物件'}」，可直接微调坐标或按 90° 旋转`, 'info');
  }

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (!open || e.button !== 0) return;
    if (document.pointerLockElement === renderer.domElement) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);
    const group = worldBuilder.getPrefabWorldGroup();
    const hits = raycaster.intersectObjects(group.children, true);
    for (const hit of hits) {
      const root = hit.object?.userData?.instanceRoot;
      if (root?.userData?.isPrefabInstance) {
        selectInstanceObject(root);
        return;
      }
    }
  });

  [inputX, inputY, inputZ, inputScale].forEach((el) => {
    el?.addEventListener('input', () => applyTransformFromInputs(false));
  });

  inputRotY?.addEventListener('input', () => applyTransformFromInputs(false));
  inputRotY?.addEventListener('change', () => applyTransformFromInputs(true));
  inputRotY?.addEventListener('blur', () => applyTransformFromInputs(true));

  btnRotMinus?.addEventListener('click', () => {
    if (!selectedEntry || !inputRotY) return;
    const next = snapQuarterTurnDegrees((parseFloat(inputRotY.value) || 0) - 90);
    inputRotY.value = next.deg;
    applyTransformFromInputs(true);
  });

  btnRotPlus?.addEventListener('click', () => {
    if (!selectedEntry || !inputRotY) return;
    const next = snapQuarterTurnDegrees((parseFloat(inputRotY.value) || 0) + 90);
    inputRotY.value = next.deg;
    applyTransformFromInputs(true);
  });

  btnAddInstance?.addEventListener('click', () => {
    const assetId = catalogSelect?.value;
    const asset = assetManager.getAsset(assetId);
    const prefabEntry = worldBuilder.getPrefabEntry('rouyan_shop');
    if (!asset || !prefabEntry) return;

    const suffix = Date.now().toString(36).slice(-4);
    const newId = `${asset.id}_${suffix}`.slice(0, 60).replace(/[^a-z0-9_-]/g, '_');
    const mountRule = DEFAULT_SUPPORT_BY_MOUNT[asset.mount] || DEFAULT_SUPPORT_BY_MOUNT.floor;

    // Candidate offsets to avoid landing directly on top of existing props when adding a new instance
    const candidates = [
      [0, 0],
      [0.24, 0],
      [-0.24, 0],
      [0, 0.24],
      [0, -0.24],
      [0.42, 0.2],
      [-0.42, -0.2],
    ];
    const baseCenter = selectedEntry && (asset.mount === 'floor' || asset.mount === 'tabletop')
      ? [roundNum(selectedEntry.data.position[0]), roundNum(selectedEntry.data.position[1]), roundNum(selectedEntry.data.position[2])]
      : [...mountRule.pos];

    let chosenPos = asset.mount === 'floor' ? [baseCenter[0], 0, baseCenter[2]] : [...mountRule.pos];
    for (const [dx, dz] of candidates) {
      const cx = roundNum(chosenPos[0] + dx);
      const cz = roundNum(chosenPos[2] + dz);
      const nearExisting = prefabEntry.prefabData.instances.some((other) => {
        if (Math.abs((other.position?.[1] || 0) - chosenPos[1]) > 0.25) return false;
        return Math.hypot((other.position?.[0] || 0) - cx, (other.position?.[2] || 0) - cz) < 0.22;
      });
      if (!nearExisting) {
        chosenPos = [cx, chosenPos[1], cz];
        break;
      }
    }

    const snappedRot = snapQuarterTurnDegrees((mountRule.rotY * 180) / Math.PI);

    const newInst = {
      id: newId,
      assetId: asset.id,
      position: chosenPos,
      rotation: [0, snappedRot.rad, 0],
      ...(mountRule.parentInstanceId
        ? { parentInstanceId: mountRule.parentInstanceId, socketId: mountRule.socketId }
        : { surfaceId: mountRule.surfaceId }),
    };

    prefabEntry.prefabData.instances.push(newInst);
    const spawnedObj = prefabEntry.spawnInstance(newInst);
    collisionSystem.rebuildColliders();
    selectInstanceObject(spawnedObj);
    setFeedback(`已新增「${asset.name}」，可微调位置后点击保存布局`, 'ok');
  });

  btnSavePrefab?.addEventListener('click', async () => {
    const prefabEntry = worldBuilder.getPrefabEntry(selectedEntry?.prefabId || 'rouyan_shop');
    if (!prefabEntry) return;

    // Guarantee every instance rotation[1] is strictly snapped to quarter-turns before saving
    for (const inst of prefabEntry.prefabData.instances) {
      const snapped = snapQuarterTurnDegrees(((inst.rotation?.[1] || 0) * 180) / Math.PI);
      inst.rotation = [0, snapped.rad, 0];
    }

    const payload = {
      prefabId: prefabEntry.prefabData.id,
      data: prefabEntry.prefabData,
    };

    btnSavePrefab.disabled = true;
    setFeedback('正在保存当前老铺布局…', 'info');
    try {
      const res = await fetch('/api/dev/save-prefab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}（请在开发服务模式下保存）`);
      }
      setFeedback(`布局已保存（共 ${json.count} 件器物）`, 'ok');
    } catch (err) {
      setFeedback(`保存未完成：${err.message}`, 'err');
    } finally {
      btnSavePrefab.disabled = false;
    }
  });

  btnFlagAsset?.addEventListener('click', async () => {
    if (!selectedEntry) return;
    const assetId = selectedEntry.data.assetId;
    const assetName = selectedEntry.asset?.name || '当前资产';
    const status = flagStatusSelect?.value || 'draft';
    const statusText = STATUS_LABELS[status] || '待重生成';
    const note = (flagNoteInput?.value || '').trim() || '前端微调器标记重生成';

    btnFlagAsset.disabled = true;
    setFeedback(`正在将「${assetName}」标记为「${statusText}」…`, 'info');
    try {
      const res = await fetch('/api/dev/flag-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId, status, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}（请在开发服务模式下操作）`);
      }
      if (selectedEntry.asset) {
        selectedEntry.asset.status = status;
        selectedEntry.asset.note = note;
      }
      setFeedback(`已将「${assetName}」标记为「${statusText}」`, 'ok');
    } catch (err) {
      setFeedback(`标记未完成：${err.message}`, 'err');
    } finally {
      btnFlagAsset.disabled = false;
    }
  });

  closeBtn?.addEventListener('click', () => setOpen(false));

  function setOpen(next) {
    if (!IS_DEV) {
      open = false;
      panelEl?.classList.add('hidden');
      return false;
    }
    open = Boolean(next);
    if (open) {
      document.exitPointerLock?.();
      populateCatalogSelect();
      syncInputsFromSelection();
    }
    panelEl?.classList.toggle('hidden', !open);
    selectionHelper.visible = open && Boolean(selectedEntry);
    onToggleOpen?.(open);
    return open;
  }

  function toggle() {
    return setOpen(!open);
  }

  function update() {
    if (open && selectedEntry) {
      selectionHelper.box.setFromObject(selectedEntry.object);
      selectionHelper.visible = true;
    }
  }

  return {
    isOpen: () => open,
    setOpen,
    toggle,
    update,
  };
}
