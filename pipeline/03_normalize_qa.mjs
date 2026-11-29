import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OBSERVATIONS, runCli, sha256, validateObservations } from './01_extract.mjs';
import { QUEUE } from './02_compile_gen.mjs';
import { inspectPng } from './lib/png_pixel.mjs';
import {
  BUDGET_KEYS, isId, isText, readJson, REFERENCE, requireValid, ROOT, STATUS, validateAsset, validateCatalog, validateStyle,
  writeAtomic, writeJson,
} from './lib/schema.mjs';

export const CATALOG = 'public/assets/catalog.json';

async function verifyTexture(asset, expected) {
  const file = path.join(ROOT, 'public', asset.render.texture);
  try {
    const bytes = await readFile(file);
    const png = inspectPng(bytes, { texture: true });
    requireValid(png.width === expected.size && sha256(bytes) === expected.sha256, 'PNG size or digest differs from recipe');
  } catch (error) {
    throw new Error(asset.id + ': ' + error.message, { cause: error });
  }
}

async function verifyRecipe(recipe, id, style) {
  const asset = validateAsset(recipe.asset);
  const budget = style.triBudget[BUDGET_KEYS[asset.tier]];
  const triangles = recipe.geometry?.triangleCount;
  requireValid(asset.id === id && asset.sourceRef.image === REFERENCE &&
    recipe.version === '1.0.0' && recipe.styleVersion === style.version,
    id + ': invalid recipe identity');
  requireValid(Number.isSafeInteger(triangles) && triangles > 0 && triangles <= budget &&
    recipe.geometry.maxTriangles === budget, id + ': triangle budget exceeded or invalid');
  requireValid(recipe.texture?.filter === style.textureFilter &&
    recipe.texture.texelDensityPxPerMeter === style.texelDensityPxPerMeter &&
    Object.hasOwn(style.palette, recipe.texture.paletteColor), id + ': texture violates style rules');
  requireValid(isText(recipe.prompt) && recipe.prompt.startsWith(style.promptPrefix), id + ': invalid prompt');
  const sightings = recipe.observations;
  requireValid(['photo', 'context', 'gemini'].includes(sightings?.evidence) &&
    Number.isSafeInteger(sightings.sightingCount) && sightings.sightingCount > 0 &&
    Array.isArray(sightings.coOccursWith) && sightings.coOccursWith.every(isId),
  id + ': invalid observation summary');
  await verifyTexture(asset, recipe.texture);
  return recipe;
}

async function loadRecipes(style, document) {
  const reference = await readFile(path.join(ROOT, 'public', document.reference.image));
  requireValid(sha256(reference) === document.reference.sha256, '参考图已更新，请重新执行 01_extract');
  const ids = [...new Set(document.observations.map(({ assetId }) => assetId))].sort((a, b) => a.localeCompare(b, 'en'));
  const settled = await Promise.allSettled(ids.map(async (id) =>
    verifyRecipe(await readJson('pipeline/recipes/' + id + '.json'), id, style)));
  const errors = settled.filter(({ status }) => status === 'rejected');
  if (errors.length) throw new Error('QA 未通过\n' + errors.map(({ reason }) => reason.message).join('\n'));
  return settled.map(({ value }) => value);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function reviewBoard(catalog, recipes) {
  const evidenceLabel = { photo: '画面可见', gemini: 'Gemini 标记', context: '场景补全' };
  const statusLabel = { draft: '待审', rejected: '退回', approved: '通过' };
  const cards = recipes.map((recipe, i) => {
    const asset = catalog.assets[i];
    const [x, y, w, h] = asset.sourceRef.cropBox;
    const crop = [x, y, w, h].map((n) => Math.round(n * 100) + '%').join(' / ');
    const ref = '../../public/' + asset.sourceRef.image;
    return `<article>
  <img class="texture" loading="lazy" src="../../public/${asset.render.texture}" alt="${escapeHtml(asset.name)}的像素贴图" width="128" height="128">
  <div><h2>${escapeHtml(asset.name)}</h2>
  <p><span class="${asset.status}">${statusLabel[asset.status]}</span> · Tier ${asset.tier} · ${recipe.geometry.triangleCount}/${recipe.geometry.maxTriangles} 三角面 · ${recipe.texture.size}px</p>
  ${asset.render.verbatim_text ? '<p class="inscription">' + escapeHtml(asset.render.verbatim_text) + '</p>' : ''}
  <p>${escapeHtml(asset.lore)}</p>
  <p>${evidenceLabel[recipe.observations.evidence]} · <a href="${ref}" title="归一化截图坐标 x / y / 宽 / 高">${crop}</a> · <a href="../recipes/${asset.id}.json">配方</a></p>
  ${asset.note ? '<p>审阅备注 ' + escapeHtml(asset.note) + '</p>' : ''}</div>
</article>`;
  }).join('\n');
  const count = catalog.assets.filter(({ status }) => status === 'approved').length;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>福德湾资产审阅</title>
<style>
:root{color-scheme:light;font:16px/1.5 system-ui,sans-serif;color:#243432;background:#f3f1e9}body{max-width:1190px;margin:0 auto;padding:24px}h1{margin:0;font-size:2rem}h2{margin:0;font-size:1rem}p{margin:.3rem 0;font-size:.85rem}header{margin-bottom:1.5rem}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:12px}article{display:flex;gap:12px;padding:12px;background:#fffdf8;border:1px solid #d8d0bf;align-items:flex-start}.texture{width:88px;height:88px;object-fit:contain;image-rendering:pixelated;background:#ede9db;border:1px solid #d8d0bf}a,.approved{color:#246e63}.draft{color:#78591c}.rejected{color:#aa352a}.inscription{white-space:pre-line;font-weight:600}
</style></head><body>
<header><h1>福德湾资产审阅</h1><p>${count} / ${catalog.assets.length} 项通过 · 风格版本 ${catalog.styleVersion} · <a href="colab_batch_queue.json">Colab 批处理队列</a></p></header>
<main>${cards}</main></body></html>
`;
}

export async function verifyRenderedTriangleBudgets(style, catalog) {
  const managerPath = path.join(ROOT, 'src/schemeB/loader/assetManager.js');
  if (!existsSync(managerPath)) return;

  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;
  const prevFetch = globalThis.fetch;

  const ctxProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'measureText') return (t) => ({ width: String(t).length * 10 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => {};
    },
  });

  try {
    globalThis.document = {
      createElement: () => ({ width: 64, height: 64, getContext: () => ctxProxy }),
    };
    globalThis.Image = class {
      constructor() {
        this.width = 64;
        this.height = 64;
        this.naturalWidth = 64;
        this.naturalHeight = 64;
      }
      set src(_) {
        queueMicrotask(() => this.onload?.());
      }
    };
    globalThis.fetch = async (url) => {
      const rel = String(url).replace(/^\.\//, '');
      if (rel === 'assets/catalog.json') {
        return { ok: true, json: async () => catalog };
      }
      return {
        ok: true,
        json: async () => JSON.parse(await readFile(path.join(ROOT, 'public', rel), 'utf8')),
      };
    };

    const { createAssetManager } = await import(pathToFileURL(managerPath).href);
    const manager = createAssetManager({ baseUrl: './' });
    await manager.loadCatalog();
    requireValid(manager.getAllAssets().length === catalog.assets.length, '资产管理器加载数量与目录不一致');
    const violations = [];

    for (const asset of catalog.assets) {
      requireValid(Boolean(manager.getAsset(asset.id)), `${asset.id}: 资产管理器未加载该条目`);
      const obj = manager.createAssetInstance(asset.id);
      let tris = 0;
      obj.traverse((child) => {
        if (child.isMesh && child.geometry) {
          const g = child.geometry;
          tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        }
      });
      const actualTris = Math.round(tris);
      const limit = style.triBudget[BUDGET_KEYS[asset.tier]];
      if (!(actualTris > 0 && actualTris <= limit)) {
        violations.push(`${asset.id} (Tier ${asset.tier}): 实际网格 ${actualTris} 三角面超出预算 ${limit}`);
      }
    }

    requireValid(violations.length === 0, '真实网格三角面超预算:\n' + violations.join('\n'));
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && !existsSync(path.join(ROOT, 'node_modules/three'))) {
      return;
    }
    throw error;
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevImg === undefined) delete globalThis.Image;
    else globalThis.Image = prevImg;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
}

export async function qa() {
  const [style, document] = await Promise.all([
    readJson('pipeline/style_bible.json').then(validateStyle),
    readJson(OBSERVATIONS).then(validateObservations),
  ]);
  const recipes = await loadRecipes(style, document);
  const previous = await readJson(CATALOG).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const oldAssets = new Map((previous?.assets ?? []).map((asset) => [asset.id, asset]));
  const assets = recipes.map(({ asset }) => {
    const saved = oldAssets.get(asset.id);
    return saved && typeof saved.note === 'string' && STATUS.includes(saved.status)
      ? { ...asset, status: saved.status, note: saved.note }
      : asset;
  });
  const unchanged = previous?.version === '1.0.0' && previous.styleVersion === style.version &&
    JSON.stringify(previous.assets) === JSON.stringify(assets);
  const catalog = validateCatalog({
    version: '1.0.0', styleVersion: style.version,
    generatedAt: unchanged ? previous.generatedAt : new Date().toISOString(), assets,
  });
  await verifyRenderedTriangleBudgets(style, catalog);
  await writeJson(CATALOG, catalog);
  await writeAtomic(path.join(ROOT, 'pipeline/workspace/review_board.html'), reviewBoard(catalog, recipes));
  console.log('03 QA：' + catalog.assets.length + ' 项通过格式、预算和贴图检查');
  return catalog;
}

export async function validateAssets() {
  const [style, catalog, queue, document] = await Promise.all([
    readJson('pipeline/style_bible.json').then(validateStyle), readJson(CATALOG).then(validateCatalog), readJson(QUEUE),
    readJson(OBSERVATIONS).then(validateObservations),
  ]);
  const recipes = await loadRecipes(style, document);
  const recipeAssets = new Map(recipes.map(({ asset }) => [asset.id, asset]));
  requireValid(catalog.styleVersion === style.version && catalog.assets.length === recipes.length, '目录与风格或配方不一致');
  for (const asset of catalog.assets) {
    const { note, ...entry } = asset;
    const recipeAsset = recipeAssets.get(asset.id);
    requireValid(recipeAsset && JSON.stringify({ ...entry, status: recipeAsset.status }) === JSON.stringify(recipeAsset),
      asset.id + ': 目录与配方不一致');
  }
  await verifyRenderedTriangleBudgets(style, catalog);
  const heroes = catalog.assets.filter(({ tier }) => tier === 2);
  requireValid(queue.version === '1.0.0' && queue.styleVersion === style.version &&
    queue.mode === document.mode && Array.isArray(queue.tasks) &&
    queue.tasks.length === heroes.length && new Set(queue.tasks.map(({ assetId }) => assetId)).size === heroes.length,
  'Colab 队列与 Tier 2 资产不一致');
  for (const task of queue.tasks) {
    const asset = recipeAssets.get(task.assetId);
    requireValid(asset?.tier === 2 && task.engine === 'Hunyuan3D-2' && isText(task.prompt) &&
      task.parameters?.maxTriangles === style.triBudget.tier2_hero &&
      (queue.mode === 'seed' ? task.referenceImage === null :
        typeof task.referenceImage === 'string' && /^pipeline\/workspace\/cache\/image\/[a-f0-9]{64}\.png$/.test(task.referenceImage)),
    'Colab 任务无效：' + task.assetId);
    if (task.referenceImage) inspectPng(await readFile(path.join(ROOT, task.referenceImage)));
  }
  requireValid((await readFile(path.join(ROOT, 'pipeline/workspace/review_board.html'), 'utf8')).includes('<title>福德湾资产审阅</title>'),
    '缺少资产审阅页');
  return catalog;
}

await runCli(import.meta.url, qa);
