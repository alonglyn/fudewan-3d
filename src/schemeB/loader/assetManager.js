import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyNearestPixelFilter } from '../terrain/terrainSystem.js';

function loadHtmlImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function drawPixelAgeBorder(ctx, w, h, borderColor, darkColor, step = 4) {
  ctx.fillStyle = darkColor;
  ctx.fillRect(0, 0, w, step);
  ctx.fillRect(0, h - step, w, step);
  ctx.fillRect(0, 0, step, h);
  ctx.fillRect(w - step, 0, step, h);

  ctx.fillStyle = borderColor;
  ctx.fillRect(step, step, w - step * 2, step);
  ctx.fillRect(step, h - step * 2, w - step * 2, step);
  ctx.fillRect(step, step, step, h - step * 2);
  ctx.fillRect(w - step * 2, step, step, h - step * 2);

  // Subtle pixel corner notches & weathered specks
  ctx.fillStyle = darkColor;
  const corners = [
    [step, step],
    [w - step * 2, step],
    [step, h - step * 2],
    [w - step * 2, h - step * 2],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillRect(cx, cy, step, step);
  }
  for (let i = 0; i < 18; i++) {
    const sx = ((i * 73 + 19) % Math.max(1, Math.floor((w - step * 4) / step))) * step + step * 2;
    const sy = ((i * 41 + 11) % Math.max(1, Math.floor((h - step * 4) / step))) * step + step * 2;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,245,220,0.09)';
    ctx.fillRect(sx, sy, step, step);
  }
}

function composeVerbatimSignTexture(asset, baseImg) {
  const [wm, hm] = asset.dims_m;
  const preset = asset.render.preset;
  const text = asset.render.verbatim_text || '';

  // Choose crisp canvas dimensions matching physical aspect ratio
  const baseScale = 280;
  const cw = Math.max(128, Math.min(512, Math.round((wm * baseScale) / 4) * 4));
  const ch = Math.max(128, Math.min(512, Math.round((hm * baseScale) / 4) * 4));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  if (baseImg) {
    ctx.drawImage(baseImg, 0, 0, cw, ch);
  }

  const fontSerif = '"Songti SC", "STSong", "Noto Serif SC", "PingFang SC", serif';
  const fontSans = '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';

  if (preset === 'sign_linyan_rouyan') {
    // Rich pixel green backdrop preserving base grain
    ctx.fillStyle = 'rgba(27, 98, 86, 0.92)';
    ctx.fillRect(0, 0, cw, ch);
    drawPixelAgeBorder(ctx, cw, ch, '#ebd9a7', '#0f3f36', 4);
    ctx.strokeStyle = 'rgba(235, 217, 167, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, cw - 28, ch - 28);

    const chars = text.replace(/\s+/g, '').split('');
    const count = Math.max(1, chars.length);
    const usableH = ch - 56;
    const stepY = usableH / count;
    const fontSize = Math.floor(Math.min(cw * 0.58, stepY * 0.82));
    ctx.font = `900 ${fontSize}px ${fontSerif}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    chars.forEach((chStr, idx) => {
      const cy = 26 + stepY * (idx + 0.5);
      ctx.fillStyle = '#0c2f28';
      ctx.fillText(chStr, cw / 2 + 2, cy + 2);
      ctx.fillStyle = '#f8edd0';
      ctx.fillText(chStr, cw / 2, cy);
    });
  } else if (preset === 'sign_fanshan_matishong') {
    ctx.fillStyle = 'rgba(182, 38, 28, 0.93)';
    ctx.fillRect(0, 0, cw, ch);
    drawPixelAgeBorder(ctx, cw, ch, '#f3d794', '#5c140e', 4);
    const fontSize = Math.floor(Math.min(ch * 0.52, (cw - 36) / Math.max(1, text.length)));
    ctx.font = `900 ${fontSize}px ${fontSerif}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4c0f0a';
    ctx.fillText(text, cw / 2 + 2, ch / 2 + 2);
    ctx.fillStyle = '#fce7b2';
    ctx.fillText(text, cw / 2, ch / 2 + 1);
  } else if (preset === 'handwritten_menu') {
    ctx.fillStyle = 'rgba(36, 56, 52, 0.94)';
    ctx.fillRect(0, 0, cw, ch);
    drawPixelAgeBorder(ctx, cw, ch, '#8a623e', '#3e2816', 5);
    ctx.fillStyle = '#d9c39a';
    ctx.font = `700 ${Math.floor(cw * 0.14)}px ${fontSerif}`;
    ctx.textAlign = 'center';
    ctx.fillText('老铺价目', cw / 2, ch * 0.2);

    ctx.fillStyle = 'rgba(235,220,190,0.35)';
    ctx.fillRect(18, Math.floor(ch * 0.28), cw - 36, 2);

    const lines = text.split('\n').filter(Boolean);
    const lineFont = Math.floor(cw * 0.155);
    ctx.font = `700 ${lineFont}px ${fontSans}`;
    lines.forEach((line, idx) => {
      const parts = line.trim().split(/\s+/);
      const y = ch * (0.48 + idx * 0.24);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f6efe0';
      ctx.fillText(parts[0] || line, 20, y);
      if (parts[1]) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ffd97d';
        ctx.fillText(`${parts[1]}元`, cw - 20, y);
      }
    });
  } else if (preset === 'award_1984') {
    ctx.fillStyle = 'rgba(235, 220, 178, 0.94)';
    ctx.fillRect(0, 0, cw, ch);
    drawPixelAgeBorder(ctx, cw, ch, '#c99846', '#593a1e', 4);
    ctx.strokeStyle = '#b93124';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, cw - 24, ch - 24);

    ctx.fillStyle = '#c02c1f';
    ctx.font = `900 ${Math.floor(ch * 0.22)}px ${fontSerif}`;
    ctx.textAlign = 'center';
    ctx.fillText('奖  状', cw / 2, ch * 0.28);

    const fontSize = Math.floor(Math.min(ch * 0.17, (cw - 28) / Math.max(1, text.length * 0.92)));
    ctx.fillStyle = '#261a12';
    ctx.font = `800 ${fontSize}px ${fontSerif}`;
    ctx.fillText(text, cw / 2, ch * 0.56);

    // Vintage red official seal in lower right
    ctx.strokeStyle = 'rgba(196, 38, 28, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cw * 0.78, ch * 0.77, ch * 0.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(196, 38, 28, 0.75)';
    ctx.fillRect(cw * 0.74, ch * 0.75, cw * 0.08, 3);
  } else if (preset === 'old_almanac') {
    ctx.fillStyle = 'rgba(229, 220, 201, 0.95)';
    ctx.fillRect(0, 0, cw, ch);
    drawPixelAgeBorder(ctx, cw, ch, '#d4bc8b', '#5d4932', 4);
    ctx.fillStyle = '#b8281c';
    ctx.fillRect(8, 8, cw - 16, Math.floor(ch * 0.28));

    const lines = text.split('\n').filter(Boolean);
    ctx.fillStyle = '#fae7b8';
    ctx.font = `900 ${Math.floor(cw * 0.28)}px ${fontSerif}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lines[0] || '黄历', cw / 2, ch * 0.22);

    ctx.fillStyle = '#241811';
    ctx.font = `900 ${Math.floor(cw * 0.36)}px ${fontSerif}`;
    ctx.fillText(lines[1] || '廿四', cw / 2, ch * 0.58);

    ctx.fillStyle = '#6e5c44';
    ctx.font = `600 ${Math.floor(cw * 0.11)}px ${fontSans}`;
    ctx.fillText('宜 纳财 · 开市', cw / 2, ch * 0.84);
  } else if (preset === 'nongfu_water_row') {
    // Create crisp red bottle label texture reading 农夫山泉
    canvas.width = 128;
    canvas.height = 64;
    const lctx = canvas.getContext('2d');
    lctx.fillStyle = '#c8251d';
    lctx.fillRect(0, 0, 128, 64);
    lctx.fillStyle = '#f8ecd4';
    lctx.fillRect(6, 6, 116, 4);
    lctx.fillRect(6, 54, 116, 4);
    lctx.font = `900 24px ${fontSans}`;
    lctx.fillStyle = '#ffffff';
    lctx.textAlign = 'center';
    lctx.textBaseline = 'middle';
    lctx.fillText(text || '农夫山泉', 64, 33);
  } else if (text) {
    drawPixelAgeBorder(ctx, cw, ch, '#e5cfa0', '#2b1d12', 4);
    ctx.fillStyle = '#fff5dc';
    ctx.font = `800 ${Math.floor(Math.min(cw, ch) * 0.24)}px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cw / 2, ch / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  return applyNearestPixelFilter(tex);
}

function addBox(parent, w, h, d, mat, x = 0, y = h / 2, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCyl(parent, rt, rb, h, segs, mat, x = 0, y = h / 2, z = 0, openEnded = false) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs, 1, openEnded), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function createAssetManager({ baseUrl }) {
  let catalog = null;
  const assetById = new Map();
  const baseImageById = new Map();
  const pixelTexById = new Map();
  const signTexById = new Map();
  const glbProtoById = new Map();
  const gltfLoader = new GLTFLoader();

  async function loadCatalog() {
    const res = await fetch(`${baseUrl}assets/catalog.json`);
    if (!res.ok) throw new Error(`Failed to load catalog.json: HTTP ${res.status}`);
    catalog = await res.json();
    assetById.clear();
    for (const asset of catalog.assets || []) {
      assetById.set(asset.id, asset);
    }

    await Promise.all(
      catalog.assets.map(async (asset) => {
        try {
          const img = await loadHtmlImage(`${baseUrl}${asset.render.texture}`);
          baseImageById.set(asset.id, img);
          const tex = new THREE.Texture(img);
          applyNearestPixelFilter(tex);
          pixelTexById.set(asset.id, tex);

          if (asset.render.kind === 'pixel_sign' || asset.render.verbatim_text) {
            signTexById.set(asset.id, composeVerbatimSignTexture(asset, img));
          }
        } catch (err) {
          console.warn(`Texture load fallback for ${asset.id}:`, err);
          if (asset.render.kind === 'pixel_sign' || asset.render.verbatim_text) {
            signTexById.set(asset.id, composeVerbatimSignTexture(asset, null));
          }
        }

        if (asset.render.kind === 'glb' && asset.render.glb) {
          try {
            const gltf = await gltfLoader.loadAsync(`${baseUrl}${asset.render.glb}`);
            glbProtoById.set(asset.id, gltf.scene);
          } catch (err) {
            console.warn(`GLB load fallback for ${asset.id}:`, err);
          }
        }
      }),
    );

    return catalog;
  }

  function createTiledMaterial(assetId, repeatX = 1, repeatY = 1, extra = {}) {
    const baseImg = baseImageById.get(assetId);
    const asset = assetById.get(assetId);
    let map = null;
    if (baseImg) {
      map = new THREE.Texture(baseImg);
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(Math.max(0.25, repeatX), Math.max(0.25, repeatY));
      applyNearestPixelFilter(map);
    }
    return new THREE.MeshStandardMaterial({
      map,
      color: asset?.render?.tint || '#ffffff',
      roughness: 0.9,
      metalness: 0.04,
      ...extra,
    });
  }

  function makePixelMat(asset, opts = {}) {
    const tex = pixelTexById.get(asset.id) || null;
    const matOpts = {
      map: tex,
      color: opts.color ?? (asset.render.tint || '#ffffff'),
      roughness: opts.roughness ?? 0.85,
      metalness: opts.metalness ?? 0.06,
      transparent: opts.transparent ?? false,
      alphaTest: opts.alphaTest ?? 0,
      side: opts.side ?? THREE.FrontSide,
    };
    if (opts.emissive || asset.render.emissive) {
      matOpts.emissive = new THREE.Color(opts.emissive || asset.render.emissive);
      matOpts.emissiveIntensity = opts.emissiveIntensity ?? 0.65;
    }
    return new THREE.MeshStandardMaterial(matOpts);
  }

  function makeSolidMat(hex, roughness = 0.85, metalness = 0.05, extra = {}) {
    return new THREE.MeshStandardMaterial({
      color: hex,
      roughness,
      metalness,
      ...extra,
    });
  }

  function buildPresetInner(asset, animHooks) {
    const [w, h, d] = asset.dims_m;
    const preset = asset.render.preset;
    const g = new THREE.Group();

    // All inner geometry is built strictly within x∈[-w/2, w/2], y∈[0, h], z∈[-d/2, d/2]
    const mainMat = makePixelMat(asset);
    const darkWood = makeSolidMat('#4a311f', 0.88);
    const warmWood = makeSolidMat('#7a5333', 0.84);
    const ironDark = makeSolidMat('#2d333b', 0.65, 0.45);
    const alumMat = makeSolidMat('#b5c0c6', 0.42, 0.55);

    if (asset.render.kind === 'glb' && glbProtoById.has(asset.id)) {
      const clone = glbProtoById.get(asset.id).clone(true);
      const box = new THREE.Box3().setFromObject(clone);
      const sz = box.getSize(new THREE.Vector3());
      clone.scale.set(
        w / Math.max(0.001, sz.x),
        h / Math.max(0.001, sz.y),
        d / Math.max(0.001, sz.z),
      );
      const postBox = new THREE.Box3().setFromObject(clone);
      const center = postBox.getCenter(new THREE.Vector3());
      clone.position.set(-center.x, -postBox.min.y, -center.z);
      g.add(clone);
      return g;
    }

    switch (preset) {
      case 'pounding_stump': {
        const legH = h * 0.14;
        const bodyH = h - legH;
        const rx = w * 0.47;
        addCyl(g, rx * 0.96, rx, bodyH, 10, mainMat, 0, legH + bodyH / 2, 0);
        // Iron hoops around trunk
        const hoop1 = addCyl(g, rx * 1.01, rx * 1.01, h * 0.055, 10, ironDark, 0, legH + bodyH * 0.72, 0);
        const hoop2 = addCyl(g, rx * 1.015, rx * 1.015, h * 0.055, 10, ironDark, 0, legH + bodyH * 0.24, 0);
        hoop1.castShadow = false;
        hoop2.castShadow = false;
        // Worn pale chopping center disk
        addCyl(g, rx * 0.82, rx * 0.82, 0.012, 10, makeSolidMat('#bfa074', 0.92), 0, h - 0.006, 0);
        for (let i = 0; i < 3; i++) {
          const ang = (i / 3) * Math.PI * 2 + 0.4;
          addBox(g, w * 0.18, legH + 0.04, d * 0.18, darkWood, Math.cos(ang) * rx * 0.62, (legH + 0.04) / 2, Math.sin(ang) * rx * 0.62);
        }
        break;
      }

      case 'wooden_mallet': {
        const headW = w * 0.36;
        const headR = Math.min(h * 0.48, d * 0.46);
        const headMesh = new THREE.Mesh(new THREE.CylinderGeometry(headR, headR, headW, 8), mainMat);
        headMesh.rotation.x = Math.PI / 2;
        headMesh.position.set(-w * 0.26, headR, 0);
        headMesh.castShadow = true;
        g.add(headMesh);

        const handleLen = w * 0.72;
        const handleMesh = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.16, h * 0.2, handleLen, 6), warmWood);
        handleMesh.rotation.z = Math.PI / 2;
        handleMesh.position.set(w * 0.12, headR, 0);
        handleMesh.castShadow = true;
        g.add(handleMesh);
        break;
      }

      case 'starch_wood_tray': {
        const baseH = h * 0.35;
        addBox(g, w, baseH, d, warmWood, 0, baseH / 2, 0);
        const rimT = 0.02;
        addBox(g, w, h, rimT, darkWood, 0, h / 2, d / 2 - rimT / 2);
        addBox(g, w, h, rimT, darkWood, 0, h / 2, -d / 2 + rimT / 2);
        addBox(g, rimT, h, d - rimT * 2, darkWood, -w / 2 + rimT / 2, h / 2, 0);
        addBox(g, rimT, h, d - rimT * 2, darkWood, w / 2 - rimT / 2, h / 2, 0);
        // Sweet potato starch mound & stacked rouyan wrapper sheets
        addCyl(g, w * 0.26, w * 0.34, h * 0.55, 8, makeSolidMat('#f5f2eb', 0.96), -w * 0.12, baseH + h * 0.25, 0.01);
        addBox(g, w * 0.34, h * 0.32, d * 0.52, makeSolidMat('#efe2c4', 0.9), w * 0.18, baseH + h * 0.16, -0.01, 0, 0.12, 0);
        break;
      }

      case 'eight_immortals_table': {
        const topH = 0.055;
        addBox(g, w, topH, d, mainMat, 0, h - topH / 2, 0);
        // Carved waist apron
        const apronH = 0.11;
        addBox(g, w * 0.88, apronH, d * 0.88, darkWood, 0, h - topH - apronH / 2, 0);
        const legT = 0.065;
        const legX = w / 2 - legT * 0.95;
        const legZ = d / 2 - legT * 0.95;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            addBox(g, legT, h - topH, legT, mainMat, sx * legX, (h - topH) / 2, sz * legZ);
          }
        }
        // Stretchers (横枨)
        const barY = h * 0.24;
        addBox(g, w - legT * 2, 0.038, 0.038, darkWood, 0, barY, legZ);
        addBox(g, w - legT * 2, 0.038, 0.038, darkWood, 0, barY, -legZ);
        addBox(g, 0.038, 0.038, d - legT * 2, darkWood, legX, barY, 0);
        addBox(g, 0.038, 0.038, d - legT * 2, darkWood, -legX, barY, 0);
        break;
      }

      case 'red_plastic_stool': {
        const redMat = makePixelMat(asset, { roughness: 0.45 });
        const redDark = makeSolidMat('#b32419', 0.5);
        const topH = 0.042;
        addBox(g, w * 0.86, topH, d * 0.86, redMat, 0, h - topH / 2, 0);
        addBox(g, w * 0.78, 0.035, d * 0.78, redDark, 0, h - topH - 0.017, 0);
        // Center carry hole visual
        addBox(g, 0.08, 0.006, 0.028, makeSolidMat('#220a08', 0.9), 0, h + 0.001, 0);
        const legH = h - topH;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const leg = addBox(
              g,
              0.044,
              legH,
              0.044,
              redMat,
              sx * (w * 0.36),
              legH / 2,
              sz * (d * 0.36),
              sz * 0.07,
              0,
              -sx * 0.07,
            );
            leg.castShadow = true;
          }
        }
        addBox(g, w * 0.68, 0.026, d * 0.68, redDark, 0, h * 0.36, 0);
        break;
      }

      case 'old_wood_bench': {
        const topH = 0.052;
        addBox(g, w, topH, d, mainMat, 0, h - topH / 2, 0);
        const legH = h - topH;
        for (const sx of [-1, 1]) {
          const lx = sx * (w * 0.35);
          addBox(g, 0.055, legH, d * 0.78, darkWood, lx, legH / 2, 0, 0, 0, -sx * 0.06);
        }
        addBox(g, w * 0.74, 0.048, 0.05, warmWood, 0, h * 0.52, 0);
        break;
      }

      case 'open_sales_counter': {
        const topH = 0.065;
        addBox(g, w, topH, d, warmWood, 0, h - topH / 2, 0);
        // Front & side vertical plank panels, recessed slightly under counter lip
        addBox(g, w - 0.06, h - topH, d - 0.06, mainMat, 0, (h - topH) / 2, 0);
        addBox(g, w - 0.02, 0.08, d - 0.02, darkWood, 0, 0.04, 0);
        break;
      }

      case 'drinks_shelf': {
        const shelfFrame = makeSolidMat('#d9dee2', 0.72);
        const sideW = 0.035;
        addBox(g, sideW, h, d, shelfFrame, -w / 2 + sideW / 2, h / 2, 0);
        addBox(g, sideW, h, d, shelfFrame, w / 2 - sideW / 2, h / 2, 0);
        addBox(g, w, h, 0.025, mainMat, 0, h / 2, -d / 2 + 0.0125);
        // 3 shelf levels (top plate flush at y = h for socket 'top')
        const levels = [0.06, h * 0.42, h * 0.74, h - 0.028];
        for (const ly of levels) {
          addBox(g, w - sideW * 2, 0.028, d - 0.02, shelfFrame, 0, ly, 0.01);
        }
        // Populate lower two shelves with colorful pixel drink cans & tea bottles
        const bottleColors = ['#d93829', '#25804a', '#e89c1e', '#2968b8', '#d93829', '#e89c1e'];
        for (let tier = 0; tier < 2; tier++) {
          const baseY = levels[tier] + 0.014;
          const bH = tier === 0 ? 0.24 : 0.2;
          for (let i = 0; i < 6; i++) {
            const bx = -w * 0.36 + (i / 5) * (w * 0.72);
            const col = bottleColors[(i + tier * 2) % bottleColors.length];
            addCyl(g, 0.032, 0.034, bH, 6, makeSolidMat(col, 0.4), bx, baseY + bH / 2, 0.04);
            addCyl(g, 0.016, 0.016, 0.024, 6, makeSolidMat('#f5f5f5', 0.5), bx, baseY + bH + 0.012, 0.04);
          }
        }
        break;
      }

      case 'nongfu_water_row': {
        const labelTex = signTexById.get(asset.id) || pixelTexById.get(asset.id);
        const waterMat = makeSolidMat('#cfe9f5', 0.22, 0.08, { transparent: true, opacity: 0.88 });
        const capMat = makeSolidMat('#d4291f', 0.45);
        const labelMat = new THREE.MeshStandardMaterial({
          map: labelTex,
          roughness: 0.5,
        });
        // Shrink-wrap base tray (12 tris) + 4 crisp low-poly pixel bottles (4 * 24 = 96 tris) => 108 tris <= 120
        addBox(g, w * 0.94, h * 0.08, d * 0.9, waterMat, 0, h * 0.04, 0);
        const count = 4;
        const span = w * 0.78;
        const bw = Math.min(d * 0.76, (w / count) * 0.68);
        for (let i = 0; i < count; i++) {
          const bx = -span / 2 + (i / (count - 1)) * span;
          addBox(g, bw, h * 0.78, bw, labelMat, bx, h * 0.47, 0);
          addBox(g, bw * 0.46, h * 0.14, bw * 0.46, capMat, bx, h * 0.93, 0);
        }
        break;
      }

      case 'coal_briquette_stove': {
        const bodyR = Math.min(w, d) * 0.45;
        addCyl(g, bodyR, bodyR * 1.03, h * 0.94, 12, mainMat, 0, h * 0.47, 0);
        // Cast-iron top collar flush at y = h
        addCyl(g, bodyR * 1.04, bodyR * 1.04, h * 0.06, 12, ironDark, 0, h * 0.97, 0);
        // Glowing ember vent door near bottom front
        addBox(g, bodyR * 0.65, h * 0.2, 0.04, ironDark, 0, h * 0.18, bodyR * 0.98);
        const ember = addBox(
          g,
          bodyR * 0.42,
          h * 0.1,
          0.045,
          makeSolidMat('#ff591f', 0.4, 0, { emissive: '#ff4810', emissiveIntensity: 1.4 }),
          0,
          h * 0.18,
          bodyR * 1.0,
        );
        animHooks.embers.push(ember.material);
        // Side handles
        addBox(g, 0.05, 0.03, 0.12, ironDark, -bodyR * 1.04, h * 0.68, 0);
        addBox(g, 0.05, 0.03, 0.12, ironDark, bodyR * 1.04, h * 0.68, 0);
        break;
      }

      case 'aluminum_soup_pot': {
        const potR = Math.min(w * 0.42, d * 0.46);
        const potMat = makePixelMat(asset, { roughness: 0.38, metalness: 0.52 });
        addCyl(g, potR * 1.03, potR * 0.95, h * 0.78, 12, potMat, 0, h * 0.39, 0);
        // Rim & slightly tilted lid letting warm broth steam escape
        addCyl(g, potR * 1.06, potR * 1.06, h * 0.06, 12, alumMat, 0, h * 0.79, 0);
        const lid = addCyl(g, potR * 0.98, potR * 1.03, h * 0.07, 12, alumMat, 0.015, h * 0.85, -0.01);
        lid.rotation.z = -0.06;
        addBox(g, 0.06, h * 0.08, 0.035, darkWood, 0.015, h * 0.93, -0.01);
        // Loop ears
        addBox(g, w * 0.12, 0.03, 0.09, alumMat, -potR * 1.06, h * 0.68, 0);
        addBox(g, w * 0.12, 0.03, 0.09, alumMat, potR * 1.06, h * 0.68, 0);
        // Subtle rising steam puffs
        for (let i = 0; i < 2; i++) {
          const puff = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.045 + i * 0.012, 0),
            makeSolidMat('#ffffff', 1.0, 0, { transparent: true, opacity: 0.34 }),
          );
          puff.position.set(-0.04 + i * 0.07, h + 0.06 + i * 0.09, 0.02);
          puff.castShadow = false;
          puff.userData.baseY = puff.position.y;
          puff.userData.phase = i * 1.9;
          g.add(puff);
          animHooks.steamPuffs.push(puff);
        }
        break;
      }

      case 'bamboo_steamer': {
        const r = Math.min(w, d) * 0.48;
        const rimDark = makeSolidMat('#8c6238', 0.86);
        const tierH = (h * 0.82) / 3;
        for (let t = 0; t < 3; t++) {
          const cy = tierH * (t + 0.5);
          addCyl(g, r, r, tierH * 0.88, 12, mainMat, 0, cy, 0);
          addCyl(g, r * 1.02, r * 1.02, tierH * 0.14, 12, rimDark, 0, tierH * (t + 1) - tierH * 0.07, 0);
        }
        // Domed woven lid
        addCyl(g, r * 0.62, r * 1.01, h * 0.15, 12, mainMat, 0, h * 0.895, 0);
        addBox(g, 0.08, 0.03, 0.03, rimDark, 0, h * 0.985, 0);
        const puff = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.042, 0),
          makeSolidMat('#ffffff', 1.0, 0, { transparent: true, opacity: 0.3 }),
        );
        puff.position.set(0, h + 0.07, 0);
        puff.castShadow = false;
        puff.userData.baseY = puff.position.y;
        puff.userData.phase = 0.7;
        g.add(puff);
        animHooks.steamPuffs.push(puff);
        break;
      }

      case 'woven_bamboo_tray': {
        const r = Math.min(w, d) * 0.49;
        addCyl(g, r, r * 0.92, h * 0.55, 10, mainMat, 0, h * 0.28, 0);
        addCyl(g, r * 1.02, r * 1.0, h * 0.45, 10, makeSolidMat('#9b7344', 0.88), 0, h * 0.75, 0, true);
        addCyl(g, r * 0.82, r * 0.82, h * 0.22, 10, makeSolidMat('#f0e5c9', 0.94), 0, h * 0.56, 0);
        break;
      }

      case 'bagged_matishong': {
        const pastryMat = makePixelMat(asset);
        const bagMat = makeSolidMat('#f7f4ec', 0.3, 0.05, { transparent: true, opacity: 0.48 });
        // 4 hexagonal sesame biscuits (4 * 16 = 64 tris) + bag (12) + twist tie (12) => 88 tris <= 120
        for (let i = 0; i < 4; i++) {
          const ox = (i % 2 === 0 ? -1 : 1) * w * 0.16;
          const oz = (i < 2 ? -1 : 1) * d * 0.15;
          addCyl(g, w * 0.18, w * 0.2, h * 0.48, 4, pastryMat, ox, h * 0.26, oz);
        }
        addBox(g, w * 0.92, h * 0.76, d * 0.9, bagMat, 0, h * 0.38, 0);
        addBox(g, w * 0.22, h * 0.16, d * 0.22, makeSolidMat('#c92a1e', 0.6), 0, h * 0.84, 0);
        break;
      }

      case 'stacked_porcelain_bowls': {
        const r = Math.min(w, d) * 0.47;
        const porcelain = makePixelMat(asset, { roughness: 0.32 });
        // 4 stacked 6-sided porcelain bowls (4 * 24 = 96 tris <= 120; blue rim rendered in pixel texture)
        for (let i = 0; i < 4; i++) {
          const by = i * (h * 0.21) + h * 0.16;
          addCyl(g, r, r * 0.62, h * 0.32, 6, porcelain, 0, by, 0);
        }
        break;
      }

      case 'vinegar_soy_bottles': {
        const r = Math.min(w * 0.2, d * 0.42);
        // 2 retro bottles: 6-sided body (24) + label collar (open-ended 4-side = 8) + cap Box (12) => 2 * 44 = 88 tris <= 120
        addCyl(g, r, r, h * 0.68, 6, makeSolidMat('#331c12', 0.25), -w * 0.22, h * 0.34, 0);
        addBox(g, r * 0.86, h * 0.24, r * 0.86, makeSolidMat('#cf2e22', 0.5), -w * 0.22, h * 0.8, 0);
        addCyl(g, r * 1.03, r * 1.03, h * 0.24, 4, makeSolidMat('#f2e3c2', 0.8), -w * 0.22, h * 0.35, 0, true);

        addCyl(g, r * 0.95, r * 0.95, h * 0.64, 6, makeSolidMat('#7c4c21', 0.25), w * 0.22, h * 0.32, 0);
        addBox(g, r * 0.82, h * 0.24, r * 0.82, makeSolidMat('#eab308', 0.5), w * 0.22, h * 0.76, 0);
        addCyl(g, r * 0.98, r * 0.98, h * 0.22, 4, makeSolidMat('#c93428', 0.8), w * 0.22, h * 0.33, 0, true);
        break;
      }

      case 'dented_kettle': {
        const bodyR = Math.min(w * 0.36, d * 0.46);
        const kettleMat = makePixelMat(asset, { roughness: 0.4, metalness: 0.5 });
        // Body 6-side (24) + lid 6-side (24) + knob Box (12) + spout Box (12) + 3 handle Boxes (36) => 108 tris <= 120
        addCyl(g, bodyR * 0.86, bodyR, h * 0.62, 6, kettleMat, -w * 0.04, h * 0.31, 0);
        addCyl(g, bodyR * 0.56, bodyR * 0.62, h * 0.08, 6, alumMat, -w * 0.04, h * 0.65, 0);
        addBox(g, 0.03, h * 0.08, 0.03, darkWood, -w * 0.04, h * 0.72, 0);
        const spout = addBox(g, 0.042, h * 0.5, 0.042, alumMat, w * 0.28, h * 0.46, 0);
        spout.rotation.z = -0.62;
        addBox(g, bodyR * 1.1, 0.024, 0.028, makeSolidMat('#2d2520', 0.92), -w * 0.04, h * 0.94, 0);
        addBox(g, 0.022, h * 0.34, 0.026, alumMat, -w * 0.04 - bodyR * 0.52, h * 0.78, 0);
        addBox(g, 0.022, h * 0.34, 0.026, alumMat, -w * 0.04 + bodyR * 0.52, h * 0.78, 0);
        break;
      }

      case 'sign_linyan_rouyan':
      case 'sign_fanshan_matishong':
      case 'handwritten_menu': {
        const faceTex = signTexById.get(asset.id) || pixelTexById.get(asset.id);
        const faceMat = new THREE.MeshStandardMaterial({
          map: faceTex,
          roughness: 0.68,
          metalness: 0.05,
        });
        const frameMat = preset === 'sign_linyan_rouyan' ? makeSolidMat('#2c473e', 0.85) : darkWood;
        const materials = [frameMat, frameMat, frameMat, frameMat, faceMat, frameMat];
        const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials);
        board.position.set(0, h / 2, 0);
        board.castShadow = true;
        board.receiveShadow = true;
        g.add(board);
        break;
      }

      case 'award_1984':
      case 'old_almanac': {
        const faceTex = signTexById.get(asset.id) || pixelTexById.get(asset.id);
        const faceMat = new THREE.MeshStandardMaterial({
          map: faceTex,
          roughness: 0.62,
        });
        const materials = [darkWood, darkWood, darkWood, darkWood, faceMat, darkWood];
        const card = new THREE.Mesh(new THREE.BoxGeometry(w, h, Math.max(0.012, d)), materials);
        card.position.set(0, h / 2, 0);
        card.castShadow = true;
        g.add(card);
        break;
      }

      case 'blue_owl_papercut':
      case 'door_god_print': {
        const cardMat = makePixelMat(asset, {
          transparent: true,
          alphaTest: 0.25,
          side: THREE.DoubleSide,
          roughness: 0.75,
        });
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cardMat);
        plane.position.set(0, h / 2, d * 0.4);
        g.add(plane);
        break;
      }

      case 'rainbow_pinwheel': {
        // Stick + center hub + spinning rainbow wheel
        addBox(g, 0.018, h * 0.62, 0.018, warmWood, 0, h * 0.31, -d * 0.15);
        const wheelR = Math.min(w, h) * 0.48;
        const wheelMat = makePixelMat(asset, {
          transparent: true,
          alphaTest: 0.25,
          side: THREE.DoubleSide,
          roughness: 0.55,
        });
        const rotor = new THREE.Mesh(new THREE.PlaneGeometry(wheelR * 2, wheelR * 2), wheelMat);
        rotor.position.set(0, h - wheelR, d * 0.2);
        g.add(rotor);
        addCyl(g, 0.016, 0.016, d * 0.7, 6, makeSolidMat('#f5e6b8', 0.5), 0, h - wheelR, 0).rotation.x = Math.PI / 2;
        animHooks.pinwheels.push(rotor);
        break;
      }

      case 'hanging_cured_meat': {
        addBox(g, w * 0.92, 0.025, 0.025, warmWood, 0, h - 0.015, 0);
        const meatMat = makePixelMat(asset, {
          transparent: true,
          alphaTest: 0.25,
          side: THREE.DoubleSide,
          roughness: 0.68,
        });
        const card1 = new THREE.Mesh(new THREE.PlaneGeometry(w, h * 0.94), meatMat);
        card1.position.set(0, h * 0.47, 0);
        const card2 = new THREE.Mesh(new THREE.PlaneGeometry(d * 1.4, h * 0.85), makeSolidMat('#7d2218', 0.65));
        card2.rotation.y = Math.PI / 2;
        card2.position.set(0, h * 0.42, 0);
        g.add(card1, card2);
        break;
      }

      case 'red_lantern': {
        const cordH = h * 0.16;
        const tasselH = h * 0.2;
        const bodyH = h - cordH - tasselH;
        const r = Math.min(w, d) * 0.48;
        addCyl(g, 0.008, 0.008, cordH, 6, ironDark, 0, h - cordH / 2, 0);
        const lanternMat = makePixelMat(asset, {
          color: '#e03524',
          emissive: '#ff9638',
          emissiveIntensity: 0.75,
          roughness: 0.45,
        });
        animHooks.lanternMats.push(lanternMat);
        const body = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), lanternMat);
        body.scale.set(1, (bodyH / (r * 2)) * 1.08, 1);
        body.position.set(0, tasselH + bodyH / 2, 0);
        g.add(body);
        const goldCap = makeSolidMat('#d4a23c', 0.45, 0.35);
        addCyl(g, r * 0.45, r * 0.5, 0.025, 8, goldCap, 0, tasselH + bodyH, 0);
        addCyl(g, r * 0.48, r * 0.42, 0.025, 8, goldCap, 0, tasselH, 0);
        addCyl(g, 0.012, 0.026, tasselH, 6, makeSolidMat('#c9281d', 0.8), 0, tasselH / 2, 0);
        break;
      }

      case 'bare_bulb_pendant': {
        const cordH = h * 0.52;
        // Cord Box (12) + open-ended enamel shade 8-side (16) + octahedron bulb (32) => 60 tris <= 120
        addBox(g, 0.014, cordH, 0.014, ironDark, 0, h - cordH / 2, 0);
        const shadeR = Math.min(w, d) * 0.48;
        addCyl(g, 0.024, shadeR, h * 0.24, 8, makeSolidMat('#2d4739', 0.55, 0.25, { side: THREE.DoubleSide }), 0, h - cordH - h * 0.1, 0, true);
        const bulbMat = makeSolidMat('#fff1c2', 0.2, 0, {
          emissive: asset.render.emissive || '#ffbe5c',
          emissiveIntensity: 1.35,
        });
        animHooks.bulbMats.push(bulbMat);
        const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(shadeR * 0.38, 1), bulbMat);
        bulb.position.set(0, shadeR * 0.42, 0);
        g.add(bulb);
        break;
      }

      case 'eave_wind_chime': {
        const chimeGroup = new THREE.Group();
        chimeGroup.position.set(0, h, 0);
        const inner = new THREE.Group();
        const r = Math.min(w, d) * 0.44;
        // Cord Box (12) + wood disc 6-side (24) + 4 brass tube Boxes (48) + red clapper Box (12) => 96 tris <= 120
        addBox(inner, 0.012, h * 0.22, 0.012, warmWood, 0, -h * 0.11, 0);
        addCyl(inner, r, r, 0.018, 6, darkWood, 0, -h * 0.22, 0);
        const brassMat = makeSolidMat('#cfa44c', 0.35, 0.65);
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2;
          const tubeH = h * (0.42 + (i % 2) * 0.1);
          addBox(inner, 0.016, tubeH, 0.016, brassMat, Math.cos(ang) * r * 0.65, -h * 0.24 - tubeH / 2, Math.sin(ang) * r * 0.65);
        }
        addBox(inner, 0.028, h * 0.22, 0.006, makeSolidMat('#c83728', 0.7), 0, -h * 0.88, 0);
        chimeGroup.add(inner);
        g.add(chimeGroup);
        animHooks.chimes.push(chimeGroup);
        break;
      }

      case 'pvc_surface_pipe': {
        const pvcMat = makePixelMat(asset, { color: '#cbd3da', roughness: 0.55 });
        const pipeR = Math.min(w * 0.28, d * 0.38);
        addCyl(g, pipeR, pipeR, h, 8, pvcMat, 0, h / 2, -d * 0.1);
        // Wall saddle brackets
        addBox(g, w * 0.78, 0.032, d * 0.6, ironDark, 0, h * 0.82, -d * 0.18);
        addBox(g, w * 0.78, 0.032, d * 0.6, ironDark, 0, h * 0.36, -d * 0.18);
        // Tee / elbow socket at y = h/2 - 0.39 = 0.22
        const elbow = addCyl(g, pipeR * 1.22, pipeR * 1.22, d * 0.75, 8, pvcMat, 0, h / 2 - 0.39, d * 0.12);
        elbow.rotation.x = Math.PI / 2;
        break;
      }

      case 'brass_faucet': {
        const brass = makePixelMat(asset, { color: '#b5893a', roughness: 0.38, metalness: 0.68 });
        // Back flange at z = -d/2
        const flange = addCyl(g, w * 0.38, w * 0.38, 0.018, 8, brass, 0, h * 0.52, -d / 2 + 0.009);
        flange.rotation.x = Math.PI / 2;
        // Horizontal body
        const stem = addCyl(g, 0.016, 0.018, d * 0.78, 8, brass, 0, h * 0.52, -d * 0.1);
        stem.rotation.x = Math.PI / 2;
        // Downward nozzle
        addCyl(g, 0.015, 0.013, h * 0.48, 8, brass, 0, h * 0.28, d * 0.26);
        // T-bar valve handle on top
        addCyl(g, 0.01, 0.01, h * 0.32, 6, brass, 0, h * 0.74, d * 0.08);
        addBox(g, w * 0.76, 0.016, 0.018, brass, 0, h * 0.9, d * 0.08);
        break;
      }

      case 'enamel_washbasin': {
        const r = Math.min(w, d) * 0.48;
        const enamel = makePixelMat(asset, { color: '#edf1f5', roughness: 0.35 });
        addCyl(g, r, r * 0.74, h * 0.88, 12, enamel, 0, h * 0.44, 0);
        addCyl(g, r * 1.03, r * 1.01, h * 0.16, 12, makeSolidMat('#24559c', 0.4), 0, h * 0.9, 0, true);
        addCyl(g, r * 0.84, r * 0.84, 0.01, 12, makeSolidMat('#93c5d6', 0.18, 0.2), 0, h * 0.58, 0);
        break;
      }

      case 'electric_meter_box': {
        const boxMat = makePixelMat(asset, { color: '#8c969e', roughness: 0.55, metalness: 0.35 });
        addBox(g, w, h * 0.92, d * 0.88, boxMat, 0, h * 0.46, -d * 0.04);
        // Sloped top rain cap
        const cap = addBox(g, w * 1.04, 0.03, d, ironDark, 0, h * 0.95, 0);
        cap.rotation.x = 0.12;
        // Glass meter window
        addBox(g, w * 0.58, h * 0.32, 0.015, makeSolidMat('#1d2c36', 0.2, 0.5), 0, h * 0.62, d * 0.41);
        addBox(g, w * 0.42, 0.025, 0.02, makeSolidMat('#d9dee3', 0.3), 0, h * 0.62, d * 0.42);
        break;
      }

      case 'rain_awning': {
        const clothMat = makePixelMat(asset, { roughness: 0.82 });
        const slope = addBox(g, w, 0.045, d, clothMat, 0, h * 0.62, 0);
        slope.rotation.x = 0.16;
        // Front scalloped valance
        addBox(g, w, h * 0.36, 0.025, clothMat, 0, h * 0.36, d / 2 - 0.02);
        // Iron support arms on left & right
        for (const sx of [-1, 1]) {
          const arm = addBox(g, 0.03, 0.03, d * 0.96, ironDark, sx * (w * 0.46), h * 0.46, 0);
          arm.rotation.x = 0.16;
        }
        break;
      }

      case 'bluestone_threshold': {
        addBox(g, w, h * 0.86, d, mainMat, 0, h * 0.43, 0);
        addBox(g, w * 0.98, h * 0.16, d * 0.92, mainMat, 0, h * 0.92, 0);
        break;
      }

      case 'moss_stone_planter': {
        const potH = h * 0.48;
        addBox(g, w, potH, d, mainMat, 0, potH / 2, 0);
        addBox(g, w * 0.84, 0.03, d * 0.84, makeSolidMat('#35291e', 0.95), 0, potH - 0.01, 0);
        const leafMat = makeSolidMat('#3d6e38', 0.8, 0, { side: THREE.DoubleSide });
        const mossMat = makeSolidMat('#557d44', 0.88);
        addBox(g, w * 1.02, 0.04, d * 1.02, mossMat, 0, potH * 0.82, 0);
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + 0.25;
          const blade = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.28, h * 0.52), leafMat);
          blade.position.set(Math.cos(ang) * w * 0.14, potH + h * 0.22, Math.sin(ang) * d * 0.14);
          blade.rotation.y = -ang + Math.PI / 2;
          blade.rotation.x = 0.32;
          g.add(blade);
        }
        break;
      }

      default: {
        addBox(g, w, h, d, mainMat, 0, h / 2, 0);
        break;
      }
    }

    return g;
  }

  function createAssetInstance(assetId, animHooks = { pinwheels: [], chimes: [], steamPuffs: [], embers: [], lanternMats: [], bulbMats: [] }) {
    const asset = assetById.get(assetId);
    if (!asset) {
      const fallback = new THREE.Group();
      addBox(fallback, 0.3, 0.3, 0.3, makeSolidMat('#ff00ff'));
      return fallback;
    }

    const root = new THREE.Group();
    const [w, h, d] = asset.dims_m;
    const inner = buildPresetInner(asset, animHooks);

    // Align strictly to asset.pivot contract in schema.mjs:
    // bottom-center: min=[-w/2, 0, -d/2], max=[w/2, h, d/2]
    // top-center:    min=[-w/2, -h, -d/2], max=[w/2, 0, d/2]
    // back-center:   min=[-w/2, -h/2, 0], max=[w/2, h/2, d]
    if (asset.pivot === 'top-center') {
      inner.position.set(0, -h, 0);
    } else if (asset.pivot === 'back-center') {
      inner.position.set(0, -h / 2, d / 2);
    } else {
      inner.position.set(0, 0, 0);
    }

    root.add(inner);
    return root;
  }

  function normalizeExternalGlb(gltfScene) {
    const wrapper = new THREE.Group();
    const rawBox = new THREE.Box3().setFromObject(gltfScene);
    const size = rawBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;

    // Respect real-world meter scale if already reasonable; clamp extreme uncalibrated exports
    let scale = 1;
    if (maxDim > 8.5) {
      scale = 4.2 / maxDim;
    } else if (maxDim < 0.14) {
      scale = 0.85 / maxDim;
    }
    gltfScene.scale.multiplyScalar(scale);

    const alignedBox = new THREE.Box3().setFromObject(gltfScene);
    const center = alignedBox.getCenter(new THREE.Vector3());
    gltfScene.position.set(-center.x, -alignedBox.min.y, -center.z);

    gltfScene.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m?.map) applyNearestPixelFilter(m.map);
        }
      }
    });

    wrapper.add(gltfScene);
    const finalSize = alignedBox.getSize(new THREE.Vector3());
    return {
      object: wrapper,
      dims_m: [
        Number(finalSize.x.toFixed(2)),
        Number(finalSize.y.toFixed(2)),
        Number(finalSize.z.toFixed(2)),
      ],
    };
  }

  return {
    loadCatalog,
    getCatalog: () => catalog,
    getAsset: (id) => assetById.get(id),
    getAllAssets: () => catalog?.assets || [],
    createTiledMaterial,
    createAssetInstance,
    normalizeExternalGlb,
  };
}
