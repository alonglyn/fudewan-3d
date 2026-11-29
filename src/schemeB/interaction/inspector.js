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

function formatDims(dims) {
  if (!Array.isArray(dims) || dims.length !== 3) return '';
  return `${dims[0].toFixed(2)} × ${dims[1].toFixed(2)} × ${dims[2].toFixed(2)} m`;
}

export function createInspector({
  scene,
  camera,
  renderer,
  worldBuilder,
  baseUrl,
  isDevEditorOpen,
}) {
  const raycaster = new THREE.Raycaster();
  raycaster.far = 7.5;
  const ndcCenter = new THREE.Vector2(0, 0);
  const ndcPointer = new THREE.Vector2(0, 0);
  let hasHoverPointer = false;

  let hoveredRoot = null;
  let activeInspectMeta = null;
  const refImageCache = new Map();

  // Subtle warm-amber wireframe highlight around hovered inspectable prop
  const highlightBox = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#fbbf24'));
  highlightBox.material.transparent = true;
  highlightBox.material.opacity = 0.55;
  highlightBox.visible = false;
  scene.add(highlightBox);

  const reticleEl = document.getElementById('b-reticle');
  const promptEl = document.getElementById('b-inspect-prompt');
  const promptTextEl = document.getElementById('b-inspect-prompt-text');

  const cardEl = document.getElementById('b-inspect-card');
  const cardCatEl = document.getElementById('b-inspect-cat');
  const cardTitleEl = document.getElementById('b-inspect-title');
  const cardDimsEl = document.getElementById('b-inspect-dims');
  const cardQuoteEl = document.getElementById('b-inspect-quote');
  const cardLoreEl = document.getElementById('b-inspect-lore');
  const cardCloseBtn = document.getElementById('b-inspect-close');

  const polaroidEl = document.getElementById('b-polaroid');
  const polaroidCanvas = document.getElementById('b-polaroid-canvas');
  const polaroidNameEl = document.getElementById('b-polaroid-name');
  const polaroidMetaEl = document.getElementById('b-polaroid-meta');

  renderer.domElement.addEventListener('mousemove', (e) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    ndcPointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndcPointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    hasHoverPointer = true;
  });

  renderer.domElement.addEventListener('mouseleave', () => {
    hasHoverPointer = false;
  });

  promptEl?.addEventListener('click', () => {
    if (hoveredRoot?.userData?.inspectMeta) {
      openInspection(hoveredRoot.userData.inspectMeta);
    }
  });

  cardCloseBtn?.addEventListener('click', () => {
    closeInspection();
  });

  function loadRefImage(relPath) {
    const url = `${baseUrl}${relPath}`;
    if (refImageCache.has(url)) return refImageCache.get(url);
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    refImageCache.set(url, p);
    return p;
  }

  async function renderPolaroidCrop(meta) {
    if (!polaroidCanvas || !meta?.sourceRef?.image) return;
    const ctx = polaroidCanvas.getContext('2d');
    const cw = polaroidCanvas.width;
    const ch = polaroidCanvas.height;

    ctx.fillStyle = '#1d2228';
    ctx.fillRect(0, 0, cw, ch);

    try {
      const img = await loadRefImage(meta.sourceRef.image);
      if (activeInspectMeta !== meta) return;

      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const [bx, by, bw, bh] = meta.sourceRef.cropBox || [0, 0, 1, 1];

      // Provide slight surrounding context around very small crops so the real photo stays crisp & recognizable
      const targetAspect = cw / ch;
      const padFrac = Math.max(0.035, Math.min(bw, bh) * 0.28);
      let cx = bx + bw / 2;
      let cy = by + bh / 2;
      let viewW = Math.max(bw + padFrac * 2, 0.14);
      let viewH = Math.max(bh + padFrac * 2, 0.14);

      // Match canvas pixel aspect ratio in source pixel space so image never stretches
      const srcPxW = viewW * iw;
      const srcPxH = viewH * ih;
      let finalPxW = srcPxW;
      let finalPxH = srcPxH;
      if (srcPxW / srcPxH > targetAspect) {
        finalPxH = srcPxW / targetAspect;
      } else {
        finalPxW = srcPxH * targetAspect;
      }
      finalPxW = Math.min(iw, finalPxW);
      finalPxH = Math.min(ih, finalPxH);

      const sx = THREE.MathUtils.clamp(cx * iw - finalPxW / 2, 0, Math.max(0, iw - finalPxW));
      const sy = THREE.MathUtils.clamp(cy * ih - finalPxH / 2, 0, Math.max(0, ih - finalPxH));

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, finalPxW, finalPxH, 0, 0, cw, ch);

      // Subtle warm vintage film vignette
      const grad = ctx.createRadialGradient(cw / 2, ch / 2, cw * 0.28, cw / 2, ch / 2, cw * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(18,14,10,0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);

      // Draw crisp viewfinder corner brackets around the exact cropBox region
      const rx = ((bx * iw - sx) / finalPxW) * cw;
      const ry = ((by * ih - sy) / finalPxH) * ch;
      const rw = ((bw * iw) / finalPxW) * cw;
      const rh = ((bh * ih) / finalPxH) * ch;

      if (rw < cw * 0.92 || rh < ch * 0.92) {
        const x0 = THREE.MathUtils.clamp(rx, 6, cw - 12);
        const y0 = THREE.MathUtils.clamp(ry, 6, ch - 12);
        const x1 = THREE.MathUtils.clamp(rx + rw, x0 + 12, cw - 6);
        const y1 = THREE.MathUtils.clamp(ry + rh, y0 + 12, ch - 6);
        const tick = Math.min(14, (x1 - x0) * 0.28, (y1 - y0) * 0.28);

        ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x0, y0 + tick); ctx.lineTo(x0, y0); ctx.lineTo(x0 + tick, y0);
        // Top-right
        ctx.moveTo(x1 - tick, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + tick);
        // Bottom-right
        ctx.moveTo(x1, y1 - tick); ctx.lineTo(x1, y1); ctx.lineTo(x1 - tick, y1);
        // Bottom-left
        ctx.moveTo(x0 + tick, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - tick);
        ctx.stroke();
      }
    } catch (err) {
      console.warn('Polaroid ground truth load error:', err);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('实拍参考帧加载中…', cw / 2, ch / 2);
    }
  }

  function openInspection(meta) {
    if (!meta) return;
    activeInspectMeta = meta;

    if (cardEl) {
      cardCatEl.textContent = CATEGORY_LABELS[meta.category] || '古村风物';
      cardTitleEl.textContent = meta.name;
      cardDimsEl.textContent = `参考尺寸 ${formatDims(meta.dims_m)}`;
      if (meta.verbatim_text) {
        cardQuoteEl.textContent = `牌面字样：「${meta.verbatim_text.replace(/\n+/g, ' · ')}」`;
        cardQuoteEl.classList.remove('hidden');
      } else {
        cardQuoteEl.classList.add('hidden');
      }
      cardLoreEl.textContent = meta.lore || '';
      cardEl.classList.remove('hidden');
    }

    if (polaroidEl) {
      polaroidNameEl.textContent = meta.name;
      polaroidMetaEl.textContent = `${formatDims(meta.dims_m)} · 福德湾老街实拍参考帧`;
      polaroidEl.classList.remove('hidden');
      renderPolaroidCrop(meta);
    }
  }

  function closeInspection() {
    activeInspectMeta = null;
    cardEl?.classList.add('hidden');
    polaroidEl?.classList.add('hidden');
  }

  function handleInspectKey() {
    if (hoveredRoot?.userData?.inspectMeta) {
      if (activeInspectMeta && activeInspectMeta.instanceId === hoveredRoot.userData.inspectMeta.instanceId) {
        closeInspection();
      } else {
        openInspection(hoveredRoot.userData.inspectMeta);
      }
      return true;
    }
    if (activeInspectMeta) {
      closeInspection();
      return true;
    }
    return false;
  }

  function pickInspectable(coords) {
    raycaster.setFromCamera(coords, camera);
    const group = worldBuilder.getPrefabWorldGroup();
    if (!group || group.children.length === 0) return null;
    const hits = raycaster.intersectObjects(group.children, true);
    for (const hit of hits) {
      const root = hit.object?.userData?.instanceRoot;
      if (root?.userData?.inspectMeta) {
        return root;
      }
    }
    return null;
  }

  function update(player) {
    if (isDevEditorOpen?.() || player.mode === 'drone') {
      hoveredRoot = null;
      highlightBox.visible = false;
      promptEl?.classList.add('hidden');
      reticleEl?.classList.add('hidden');
      return;
    }

    const locked = document.pointerLockElement === renderer.domElement;
    reticleEl?.classList.toggle('hidden', false);

    // Center reticle takes priority when pointer-locked; otherwise try center first, then mouse cursor
    let picked = pickInspectable(ndcCenter);
    if (!picked && !locked && hasHoverPointer) {
      picked = pickInspectable(ndcPointer);
    }

    hoveredRoot = picked;
    reticleEl?.classList.toggle('focused', Boolean(picked));

    if (picked) {
      highlightBox.box.setFromObject(picked);
      highlightBox.visible = true;
      if (promptEl && promptTextEl) {
        promptTextEl.textContent = `端详：${picked.userData.inspectMeta.name}`;
        promptEl.classList.remove('hidden');
      }
    } else {
      highlightBox.visible = false;
      promptEl?.classList.add('hidden');
    }
  }

  return {
    update,
    handleInspectKey,
    openInspection,
    closeInspection,
    isOpen: () => Boolean(activeInspectMeta),
    getHoveredMeta: () => hoveredRoot?.userData?.inspectMeta || null,
  };
}
