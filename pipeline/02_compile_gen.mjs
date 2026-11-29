import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assetProfiles, geminiCache, OBSERVATIONS, pool, runCli, sha256, validateObservations } from './01_extract.mjs';
import { inspectPng, pixelTexture } from './lib/png_pixel.mjs';
import {
  BUDGET_KEYS, PIVOT_BY_MOUNT, readJson, requireValid, ROOT, validateAsset, validateStyle, writeAtomic, writeJson,
} from './lib/schema.mjs';

export const QUEUE = 'pipeline/workspace/colab_batch_queue.json';

function groupObservations(document) {
  const groups = new Map();
  for (const observation of document.observations) {
    if (!groups.has(observation.assetId)) groups.set(observation.assetId, []);
    groups.get(observation.assetId).push(observation);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'));
}

function compileRecipe(id, sightings, document, style) {
  const profile = assetProfiles.get(id);
  const confidence = { gemini: 2, photo: 1, context: 0 };
  const ordered = [...sightings].sort((a, b) => confidence[b.evidence] - confidence[a.evidence] ||
    b.confidence - a.confidence || a.sourceRef.cropBox.join(',').localeCompare(b.sourceRef.cropBox.join(','), 'en'));
  const { sourceRef, evidence } = ordered[0];
  const kind = profile.kind ?? { signage: 'pixel_sign', decal: 'pixel_card' }[profile.category] ?? 'procedural_pixel';

  const asset = validateAsset({
    id, name: profile.name, category: profile.category, tier: profile.tier, status: 'approved',
    dims_m: profile.dims, pivot: PIVOT_BY_MOUNT[profile.mount], mount: profile.mount,
    collider: { type: profile.mount === 'floor' && profile.category !== 'shell_mat' ? 'box' : 'none', size: profile.dims },
    ...(profile.sockets ? { sockets: profile.sockets(profile.dims) } : {}),
    render: {
      kind, preset: id, texture: 'assets/textures/' + id + '.png', glb: null, tint: '#ffffff',
      emissive: style.palette[profile.emissive] ?? null, verbatim_text: profile.text ?? null,
    },
    lore: profile.lore, sourceRef, recipePath: 'pipeline/recipes/' + id + '.json',
  });

  const text = profile.text ? ' Visible inscription, transcribe verbatim: ' + profile.text + '.' : '';
  return {
    version: '1.0.0', styleVersion: style.version, asset,
    observations: {
      evidence, sightingCount: sightings.length,
      coOccursWith: [...new Set(document.coOccurrences.filter(({ assetIds }) => assetIds.includes(id))
        .flatMap(({ assetIds }) => assetIds.filter((entry) => entry !== id)))].sort(),
    },
    geometry: { triangleCount: profile.triangles, maxTriangles: style.triBudget[BUDGET_KEYS[profile.tier]] },
    texture: {
      size: Math.max(...profile.dims) * style.texelDensityPxPerMeter > 64 || profile.text ? 128 : 64,
      paletteColor: profile.color, filter: style.textureFilter, texelDensityPxPerMeter: style.texelDensityPxPerMeter,
    },
    prompt: style.promptPrefix + '. Subject: ' + profile.name + '. ' + profile.lore + text +
      ' Target bounds W×H×D: ' + profile.dims.join(' × ') + ' m. Palette accent: ' + style.palette[profile.color] + '.',
  };
}

async function colabTask(recipe, document, { mode }) {
  const { asset, geometry, texture, prompt } = recipe;
  const task = {
    assetId: asset.id,
    engine: 'Hunyuan3D-2',
    prompt: prompt + ' Single object, unobstructed silhouette, three-quarter view.',
    negativePrompt: 'people, scene background, photorealism, cast shadows, rim lighting, depth of field',
    sourceRef: asset.sourceRef,
    referenceImage: null,
    outputName: asset.id + '.glb',
    parameters: {
      seed: parseInt(sha256(asset.id).slice(0, 8), 16), maxTriangles: geometry.maxTriangles,
      dims_m: asset.dims_m, pivot: asset.pivot, textureSize: texture.size, textureFilter: texture.filter,
    },
  };
  if (mode === 'live') {
    const { path: cached } = await geminiCache('image', [
      '--model', 'gemini-nano-banana-2.1', '--output-mime-type', 'image/png', '--aspect-ratio', '1:1',
      '--image-size', '512', '--input', 'public/' + asset.sourceRef.image,
      task.prompt + ' Use the provided street photo only as reference. Normalized subject crop: ' +
        JSON.stringify(asset.sourceRef.cropBox) + '. Exclude: ' + task.negativePrompt + '.',
    ], { ext: 'png', inputHashes: [document.reference.sha256], decode: inspectPng });
    task.referenceImage = cached;
  }
  return task;
}

export async function compile({ mode = 'seed', concurrency = 3 } = {}) {
  const [style, document] = await Promise.all([
    readJson('pipeline/style_bible.json').then(validateStyle),
    readJson(OBSERVATIONS).then(validateObservations),
  ]);
  const reference = await readFile(path.join(ROOT, 'public', document.reference.image));
  requireValid(sha256(reference) === document.reference.sha256, '参考图已更新，请重新执行 01_extract');
  requireValid(document.mode === mode, '观察模式与编译模式不同，请以相同 --mode 执行 01_extract');
  const recipes = groupObservations(document).map(([id, sightings]) => compileRecipe(id, sightings, document, style));
  const tasks = await pool(recipes.filter(({ asset }) => asset.tier === 2), concurrency,
    (recipe) => colabTask(recipe, document, { mode }));

  for (const recipe of recipes) {
    const bytes = pixelTexture({
      preset: recipe.asset.render.preset, color: recipe.texture.paletteColor,
      verbatimText: recipe.asset.render.verbatim_text, size: recipe.texture.size, palette: style.palette,
    });
    recipe.texture.sha256 = sha256(bytes);
    await writeAtomic(path.join(ROOT, 'public', recipe.asset.render.texture), bytes);
    await writeJson(recipe.asset.recipePath, recipe);
  }
  await writeJson(QUEUE, { version: '1.0.0', styleVersion: style.version, mode, tasks });
  console.log('02 编译：' + recipes.length + ' 份配方和像素纹理，' + tasks.length + ' 个 Colab 任务');
  return recipes;
}

await runCli(import.meta.url, compile);
