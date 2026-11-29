import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { inspectPng } from '../pipeline/lib/png_pixel.mjs';
import {
  readJson, REFERENCE, ROOT, validateCatalog, validatePrefab, validateStyle, validateWorld,
} from '../pipeline/lib/schema.mjs';
import { auditPrefab, PREFAB, WORLD } from '../pipeline/04_solve_prefab.mjs';
import { CATALOG } from '../pipeline/03_normalize_qa.mjs';
import config, { createDevApi, patchGaussianSplatsNonShared } from '../vite.config.mjs';

const STYLE = 'pipeline/style_bible.json';
const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const EPS = 1e-6;
const exec = promisify(execFile);

async function temporaryRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'fudewan-pipeline-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

test('style, catalog, world and prefab pass their schemas', async () => {
  const [style, catalog, world, prefab] = await Promise.all([STYLE, CATALOG, WORLD, PREFAB].map(readJson));
  validateStyle(style);
  validateCatalog(catalog);
  validateWorld(world);
  validatePrefab(prefab);
  assert.equal(style.styleName, 'fudewan-lowpoly-pixel-v1');
  assert.equal(style.texelDensityPxPerMeter, 64);
  assert.deepEqual(style.triBudget, { tier1_shell: 600, tier2_hero: 1200, tier3_clutter: 120 });
  assert.equal(catalog.styleVersion, style.version);
  assert.deepEqual(world.pois.map(({ id }) => id), ['gate', 'rouyan', 'slogan', 'furnace', 'mine', 'pavilion']);
  assert.equal(world.plotStamps[0].prefabId, prefab.id);
  assert.equal(prefab.shell.street.length, 15);
});

test('catalog includes at least 32 approved assets with real public-relative PNG textures', async () => {
  const { assets } = await readJson(CATALOG);
  assert.ok(assets.filter(({ status }) => status === 'approved').length >= 32);
  await Promise.all(assets.map(async (asset) => {
    const { texture } = asset.render;
    assert.match(texture, /^assets\/textures\/[a-z0-9_-]+\.png$/);
    assert.equal(asset.sourceRef.image, REFERENCE);
    const bytes = await readFile(path.join(ROOT, 'public', texture));
    assert.deepEqual(bytes.subarray(0, 8), magic, asset.id);
    const { width, height } = inspectPng(bytes, { texture: true });
    assert.ok(width === height && [64, 128].includes(width), asset.id);
  }));
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  assert.equal(byId.get('sign_linyan_rouyan').render.verbatim_text, '林燕肉燕');
  assert.equal(byId.get('sign_fanshan_matishong').render.verbatim_text, '矾山马蹄松');
  assert.equal(byId.get('award_1984').render.verbatim_text, '1984年矾矿先进个人');
});

function physicalBox(instance, asset) {
  const [w, h, d] = asset.dims_m;
  const [x, y, z] = instance.position;
  const yaw = instance.rotation[1];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const halfX = (Math.abs(c) * w + Math.abs(s) * d) / 2;
  const halfZ = (Math.abs(s) * w + Math.abs(c) * d) / 2;
  const centerX = x + (asset.pivot === 'back-center' ? s * d / 2 : 0);
  const centerZ = z + (asset.pivot === 'back-center' ? c * d / 2 : 0);
  const bottom = y - { 'bottom-center': 0, 'back-center': h / 2, 'top-center': h }[asset.pivot];
  return [[centerX - halfX, bottom, centerZ - halfZ], [centerX + halfX, bottom + h, centerZ + halfZ]];
}

test('prefab references approved assets and fits supports without overlapping volumes', async () => {
  const [prefab, catalog] = await Promise.all([readJson(PREFAB), readJson(CATALOG)]);
  auditPrefab(prefab, catalog);
  assert.ok(prefab.instances.length >= 38);
  const instances = new Map(prefab.instances.map((instance) => [instance.id, instance]));
  const assets = new Map(catalog.assets.map((asset) => [asset.id, asset]));
  let tabletopCount = 0;
  const boxes = [];
  for (const instance of prefab.instances) {
    const asset = assets.get(instance.assetId);
    assert.equal(asset?.status, 'approved', instance.id);
    const [min, max] = physicalBox(instance, asset);
    if (asset.mount === 'tabletop') {
      tabletopCount++;
      const parent = instances.get(instance.parentInstanceId);
      assert.ok(parent, instance.id + ' missing parent');
      const parentAsset = assets.get(parent.assetId);
      const socket = parentAsset.sockets.find(({ id }) => id === instance.socketId);
      assert.deepEqual(socket?.normal, [0, 1, 0], instance.id);
      assert.ok(Math.abs(min[1] - physicalBox(parent, parentAsset)[1][1]) < EPS, instance.id + ' is floating');
    }
    for (const other of boxes) {
      const spans = min.map((n, i) => Math.min(max[i], other.max[i]) - Math.max(n, other.min[i]));
      assert.ok(spans.some((n) => n <= EPS), instance.id + ' intersects ' + other.id);
    }
    boxes.push({ id: instance.id, min, max });
  }
  assert.ok(tabletopCount > 0);
  assert.deepEqual(instances.get('spare_stool').position, [-0.2, 0, -1.85], 'solver should slide overlapping stool');
});

test('geometry audit rejects a raised tabletop prop and colliding furniture', async () => {
  const [prefab, catalog] = await Promise.all([readJson(PREFAB), readJson(CATALOG)]);
  const mallet = prefab.instances.find(({ id }) => id === 'mallet');
  mallet.position[1] += 0.01;
  assert.throws(() => auditPrefab(prefab, catalog), /mallet.*未贴合支撑面/);
  mallet.position[1] -= 0.01;
  const spare = prefab.instances.find(({ id }) => id === 'spare_stool');
  spare.position = prefab.instances.find(({ id }) => id === 'front_stool').position;
  assert.throws(() => auditPrefab(prefab, catalog), /spare_stool.*front_stool.*AABB/);
});

async function post(api, route, body, headers = {}) {
  const req = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
  Object.assign(req, { method: 'POST', url: '/api/dev/' + route, headers, socket: {} });
  const response = {};
  const res = {
    writeHead(status, headers) {
      response.status = status;
      assert.match(headers['Content-Type'], /^application\/json/);
    },
    end(data) { response.body = JSON.parse(data); },
  };
  await api(req, res, () => assert.fail('dev route was not handled'));
  return response;
}

test('dev save-prefab rejects traversal, invalid IDs, body shapes and origins with 400', async (t) => {
  const root = await temporaryRoot(t);
  const api = createDevApi(root);
  for (const prefabId of ['../evil', '..\\evil', '/evil', '%2e%2e%2fevil', 'Shop', 'a'.repeat(65)]) {
    const { status, body } = await post(api, 'save-prefab', { prefabId, data: { id: prefabId, instances: [] } });
    assert.equal(status, 400, prefabId);
    assert.ok(body.error);
  }
  for (const data of [null, { id: 'another', instances: [] }, { id: 'shop', instances: {} }]) {
    assert.equal((await post(api, 'save-prefab', { prefabId: 'shop', data })).status, 400);
  }
  assert.equal((await post(api, 'save-prefab', '{invalid')).status, 400);
  assert.equal((await post(api, 'save-prefab', { prefabId: 'shop', data: { id: 'shop', instances: [] } },
    { origin: 'https://other.example', host: '127.0.0.1:5173' })).status, 400);
  await assert.rejects(readFile(path.join(root, 'evil.json')), { code: 'ENOENT' });
});

test('Vite registers the dev-only API and valid prefabs are saved with a relative path', async (t) => {
  const root = await temporaryRoot(t);
  const plugin = config.plugins.find(({ name }) => name === 'fudewan-dev-api');
  assert.equal(plugin.apply, 'serve');
  let api;
  plugin.configureServer({ config: { root }, middlewares: { use(handler) { api = handler; } } })();
  const data = { id: 'shop-2', instances: [{ id: 'x' }] };
  const result = await post(api, 'save-prefab', { prefabId: data.id, data },
    { origin: 'http://127.0.0.1:5173', host: '127.0.0.1:5173' });
  assert.deepEqual(result, { status: 200, body: { ok: true, path: 'public/scenes/prefabs/shop-2.json', count: 1 } });
  assert.deepEqual(JSON.parse(await readFile(path.join(root, result.body.path), 'utf8')), data);
});

test('dev save-prefab cannot write through a linked prefabs directory', async (t) => {
  const root = await temporaryRoot(t);
  const outside = await temporaryRoot(t);
  await mkdir(path.join(root, 'public/scenes'), { recursive: true });
  await symlink(outside, path.join(root, 'public/scenes/prefabs'), 'dir');
  const logged = [];
  const api = createDevApi(root, { error(message) { logged.push(message); } });
  const result = await post(api, 'save-prefab', { prefabId: 'shop', data: { id: 'shop', instances: [] } });
  assert.equal(result.status, 500);
  assert.match(logged.join(), /Unsafe directory/);
  await assert.rejects(readFile(path.join(outside, 'shop.json')), { code: 'ENOENT' });
});

test('dev flag-asset changes only the requested fields and preserves concurrent updates', async (t) => {
  const root = await temporaryRoot(t);
  const filename = path.join(root, CATALOG);
  await mkdir(path.dirname(filename), { recursive: true });
  const initial = {
    assets: [{ id: 'blue_brick', status: 'approved', tier: 1 }, { id: 'red_lantern', status: 'approved', tier: 2 }],
  };
  await writeFile(filename, JSON.stringify(initial));
  const api = createDevApi(root);
  for (const body of [
    { assetId: '../evil', status: 'approved' },
    { assetId: 'blue_brick', status: 'unreviewed' },
    { assetId: 'blue_brick', status: 'approved', note: { tier: 4 } },
  ]) {
    assert.equal((await post(api, 'flag-asset', body)).status, 400);
  }
  assert.equal((await post(api, 'flag-asset', { assetId: 'absent', status: 'draft' })).status, 404);
  assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), initial);
  const [brick, lantern] = await Promise.all([
    post(api, 'flag-asset', '{"assetId":"blue_brick","status":"rejected","note":"重绘","tier":3,"__proto__":{"polluted":true}}'),
    post(api, 'flag-asset', { assetId: 'red_lantern', status: 'draft' }),
  ]);
  assert.deepEqual(brick, { status: 200, body: { ok: true, assetId: 'blue_brick', status: 'rejected' } });
  assert.deepEqual(lantern, { status: 200, body: { ok: true, assetId: 'red_lantern', status: 'draft' } });
  assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), {
    assets: [
      { id: 'blue_brick', status: 'rejected', tier: 1, note: '重绘' },
      { id: 'red_lantern', status: 'draft', tier: 2, note: '' },
    ],
  });
});

test('live pipeline resumes from SHA-256 cache after an interrupted image batch', async (t) => {
  const root = await temporaryRoot(t);
  const inputs = [
    STYLE, 'pipeline/blueprints/rouyan_shop_layout.json', 'pipeline/lib/png_pixel.mjs', 'pipeline/lib/schema.mjs',
    'pipeline/01_extract.mjs', 'pipeline/02_compile_gen.mjs', 'pipeline/03_normalize_qa.mjs',
    'pipeline/04_solve_prefab.mjs', 'pipeline/run_all.mjs', 'public/' + REFERENCE,
    'public/assets/textures/blue_owl_papercut.png',
  ];
  await Promise.all(inputs.map(async (file) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await copyFile(path.join(ROOT, file), path.join(root, file));
  }));

  const stub = path.join(root, 'gemini-api.mjs');
  await writeFile(stub, `#!/usr/bin/env node
import { appendFileSync, copyFileSync } from 'node:fs';
const [command, ...args] = process.argv.slice(2);
const prompt = command === 'image' ? args[args.indexOf('--out') - 1] : args.at(-1);
const subject = command === 'image' ? prompt.match(/Subject: (.*?)\\./)[1] : 'zone';
appendFileSync('calls.log', JSON.stringify({ command, subject }) + '\\n');
if (command === 'analyze') {
  console.log(JSON.stringify(prompt.includes('sign_linyan_rouyan:') ?
    [{ assetId: 'sign_linyan_rouyan', cropBox: [.24, .04, .08, .16], confidence: .97 }] : []));
} else if (command === 'image') {
  if (subject === '竹蒸笼' && process.env.PIPELINE_TEST_FAIL_IMAGE === '1') {
    console.error('mock image failure');
    process.exit(1);
  }
  copyFileSync('public/assets/textures/blue_owl_papercut.png', args[args.indexOf('--out') + 1]);
} else {
  process.exit(2);
}
`, { mode: 0o755 });

  const args = ['pipeline/run_all.mjs', '--mode', 'live', '--concurrency', '2'];
  const options = { cwd: root, env: { ...process.env, GEMINI_API_BIN: stub, PIPELINE_TEST_FAIL_IMAGE: '0' } };
  await assert.rejects(
    exec(process.execPath, args, { ...options, env: { ...options.env, PIPELINE_TEST_FAIL_IMAGE: '1' } }),
    /mock image failure/,
  );
  const trace = path.join(root, 'calls.log');
  const interrupted = (await readFile(trace, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(interrupted.filter(({ command }) => command === 'analyze').length, 4);
  assert.ok(interrupted.some(({ subject }) => subject === '竹蒸笼'));

  await exec(process.execPath, args, options);
  await exec(process.execPath, ['pipeline/run_all.mjs', '--validate'], options);
  const after = await readFile(trace, 'utf8');
  const completed = after.trim().split('\n').map(JSON.parse);
  assert.equal(completed.filter(({ command }) => command === 'analyze').length, 4);
  assert.equal(completed.filter(({ command }) => command === 'image').length, 16);
  assert.equal(completed.filter(({ subject }) => subject === '竹蒸笼').length, 2);
  const recipe = JSON.parse(await readFile(path.join(root, 'pipeline/recipes/sign_linyan_rouyan.json'), 'utf8'));
  assert.equal(recipe.observations.sightingCount, 2);
  assert.deepEqual(recipe.asset.sourceRef.cropBox, [.24, .04, .08, .16]);

  await exec(process.execPath, args, options);
  assert.equal(await readFile(trace, 'utf8'), after, 'fully cached rerun must make zero CLI calls');
});

test('guard: dev save-prefab persists override across pipeline:solve re-runs', async (t) => {
  const root = await temporaryRoot(t);
  const filesToCopy = [
    STYLE,
    'pipeline/blueprints/rouyan_shop_layout.json',
    'pipeline/lib/png_pixel.mjs',
    'pipeline/lib/schema.mjs',
    'pipeline/01_extract.mjs',
    'pipeline/02_compile_gen.mjs',
    'pipeline/03_normalize_qa.mjs',
    'pipeline/04_solve_prefab.mjs',
    'pipeline/run_all.mjs',
    'public/' + REFERENCE,
  ];
  await Promise.all(filesToCopy.map(async (file) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await copyFile(path.join(ROOT, file), path.join(root, file));
  }));

  await exec(process.execPath, ['pipeline/run_all.mjs'], { cwd: root });
  const prefabPath = path.join(root, PREFAB);
  const prefab = JSON.parse(await readFile(prefabPath, 'utf8'));
  const spare = prefab.instances.find((inst) => inst.id === 'spare_stool');
  assert.ok(spare);
  spare.position[0] = -0.195;

  const api = createDevApi(root);
  const saveRes = await post(api, 'save-prefab', { prefabId: prefab.id, data: prefab });
  assert.equal(saveRes.status, 200);

  await exec(process.execPath, ['pipeline/04_solve_prefab.mjs'], { cwd: root });
  await exec(process.execPath, ['pipeline/run_all.mjs', '--validate'], { cwd: root });
  const resolved = JSON.parse(await readFile(prefabPath, 'utf8'));
  assert.equal(resolved.instances.find((inst) => inst.id === 'spare_stool').position[0], -0.195);
});

test('guard: layout audit enforces instance.scale for collisions and rejects invalid scale', async () => {
  const [prefab, catalog] = await Promise.all([readJson(PREFAB), readJson(CATALOG)]);
  const scaled = structuredClone(prefab);
  const spare = scaled.instances.find((inst) => inst.id === 'spare_stool');
  spare.scale = 2;
  assert.throws(() => auditPrefab(scaled, catalog), /spare_stool.*front_stool.*AABB/);

  const invalidZero = structuredClone(prefab);
  invalidZero.instances[0].scale = 0;
  assert.throws(() => validatePrefab(invalidZero), /invalid scale/);

  const invalidHuge = structuredClone(prefab);
  invalidHuge.instances[0].scale = 9;
  assert.throws(() => validatePrefab(invalidHuge), /invalid scale/);
});

test('guard: every rendered Three.js mesh in catalog stays within style_bible triBudget', async () => {
  const { verifyRenderedTriangleBudgets } = await import('../pipeline/03_normalize_qa.mjs');
  const [style, catalog] = await Promise.all([readJson(STYLE), readJson(CATALOG)]);
  await verifyRenderedTriangleBudgets(style, catalog);

  // Also ensure real preset geometry (not 12-tri fallback cube) was instantiated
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
    globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: () => ctxProxy }) };
    globalThis.Image = class {
      constructor() { this.width = 64; this.height = 64; this.naturalWidth = 64; this.naturalHeight = 64; }
      set src(_) { queueMicrotask(() => this.onload?.()); }
    };
    globalThis.fetch = async (u) => {
      const rel = String(u).replace(/^\.\//, '');
      return { ok: true, json: async () => JSON.parse(await readFile(path.join(ROOT, 'public', rel), 'utf8')) };
    };
    const { createAssetManager } = await import('../src/schemeB/loader/assetManager.js');
    const manager = createAssetManager({ baseUrl: './' });
    await manager.loadCatalog();
    const water = manager.createAssetInstance('nongfu_water_row');
    let waterTris = 0;
    water.traverse((c) => {
      if (c.isMesh && c.geometry) {
        const g = c.geometry;
        waterTris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      }
    });
    assert.ok(waterTris > 12 && waterTris <= style.triBudget.tier3_clutter, `expected real water row tris, got ${waterTris}`);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevImg === undefined) delete globalThis.Image; else globalThis.Image = prevImg;
    if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch;
  }
});

test('guard: dev save-prefab rejects overlapping layout before writing files and CLI supports --reset-overrides', async (t) => {
  const { cliOptions } = await import('../pipeline/01_extract.mjs');
  assert.equal(cliOptions(['--reset-overrides']).resetOverrides, true);

  const root = await temporaryRoot(t);
  const filesToCopy = [STYLE, CATALOG, PREFAB];
  await Promise.all(filesToCopy.map(async (file) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await copyFile(path.join(ROOT, file), path.join(root, file));
  }));

  const originalRaw = await readFile(path.join(root, PREFAB), 'utf8');
  const invalidPrefab = JSON.parse(originalRaw);
  invalidPrefab.instances.find((inst) => inst.id === 'spare_stool').scale = 2;

  const api = createDevApi(root);
  const res = await post(api, 'save-prefab', { prefabId: invalidPrefab.id, data: invalidPrefab });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /布局校验未通过/);
  assert.equal(await readFile(path.join(root, PREFAB), 'utf8'), originalRaw, 'overlapping save must not overwrite prefab');
  await assert.rejects(readFile(path.join(root, 'pipeline/workspace/prefab_overrides/rouyan_shop.json')), { code: 'ENOENT' });
});

test('guard: gaussian-splats-3d patch enforces non-shared WASM and surfaces worker errors', async () => {
  const source = await readFile(
    path.join(ROOT, 'node_modules/@mkkellogg/gaussian-splats-3d/build/gaussian-splats-3d.module.js'),
    'utf8',
  );
  const patched = patchGaussianSplatsNonShared(source);
  assert.match(patched, /shared:\s*Boolean\(useSharedMemory\)/);
  assert.doesNotMatch(patched, /new WebAssembly\.Memory\(\{[\s\S]*?shared:\s*true/);
  assert.match(
    patched,
    /if\s*\(!useSharedMemory\)\s*\{\s*sourceWasm\s*=\s*enableSIMDInSort\s*\?\s*SorterWasmNonShared\s*:\s*SorterWasmNoSIMDNonShared;/,
  );
  assert.match(patched, /this\.sortWorker\.onerror\s*=/);
  assert.match(patched, /e\.data\s*&&\s*e\.data\.sortError/);
});
