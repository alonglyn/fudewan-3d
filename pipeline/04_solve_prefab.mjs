import {
  faceBasis, instanceScale, isId, isObject, isVector, localBounds, readJson, requireValid, validateCatalog,
  validatePrefab, validateShell, validateWorld, writeJson,
} from './lib/schema.mjs';
import { CATALOG } from './03_normalize_qa.mjs';
import { runCli } from './01_extract.mjs';

const BLUEPRINT = 'pipeline/blueprints/rouyan_shop_layout.json';
export const PREFAB = 'public/scenes/prefabs/rouyan_shop.json';
export const PREFAB_OVERRIDES_DIR = 'pipeline/workspace/prefab_overrides';
export const WORLD = 'public/scenes/world_fudewan.json';
const EPS = 1e-6;
const quarter = Math.PI / 2;
const clean = (n) => Math.round(n * 1e8) / 1e8;
const dot = (a, b) => a.reduce((total, n, i) => total + n * b[i], 0);
const translate = (a, b) => a.map((n, i) => clean(n + b[i]));
const turnCount = (yaw) => Math.round(yaw / quarter);
const upright = (n) => ((n % 4) + 4) % 4;

function rotate([x, y, z], turns) {
  switch (upright(turns)) {
    case 1: return [z, y, -x];
    case 2: return [-x, y, -z];
    case 3: return [-z, y, x];
    default: return [x, y, z];
  }
}

function boundsFor(instance, asset) {
  const scale = instanceScale(instance);
  const scaledDims = asset.dims_m.map((dim, i) => dim * scale[i]);
  const bounds = localBounds(scaledDims, asset.pivot);
  const turns = turnCount(instance.rotation[1]);
  const a = translate(instance.position, rotate(bounds.min, turns));
  const b = translate(instance.position, rotate(bounds.max, turns));
  return { min: a.map((n, i) => Math.min(n, b[i])), max: a.map((n, i) => Math.max(n, b[i])) };
}

function overlap(a, b) {
  return a.min.every((min, i) => Math.min(a.max[i], b.max[i]) - Math.max(min, b.min[i]) > EPS);
}

function surfacesFor(shell) {
  const surfaces = new Map(shell.surfaces.map((surface) => [surface.id, surface]));
  const { x, length, startZ, topY, rise, treadDepth } = shell.street;
  for (let i = 1; i <= Math.round(length / treadDepth); i++) {
    const id = 'tread_' + String(i).padStart(2, '0');
    requireValid(!surfaces.has(id), '重复的支撑面 ' + id);
    surfaces.set(id, {
      id, center: [(x[0] + x[1]) / 2, clean(topY - rise * i), clean(startZ + treadDepth * (i - 0.5))],
      size: [x[1] - x[0], treadDepth], normal: [0, 1, 0], mounts: ['floor'],
    });
  }
  return surfaces;
}

function supportFor(instance, surfaces, placed) {
  if (instance.surfaceId) {
    const plane = surfaces.get(instance.surfaceId);
    requireValid(plane, instance.id + ': 未知支撑面 ' + instance.surfaceId);
    return { ...plane, basis: faceBasis(plane.normal) };
  }
  const parent = placed.get(instance.parentInstanceId);
  requireValid(parent, instance.id + ': 未知父实例 ' + instance.parentInstanceId);
  const socket = parent.asset.sockets?.find(({ id }) => id === instance.socketId);
  requireValid(socket, instance.id + ': 父实例没有插槽 ' + instance.socketId);
  const turns = turnCount(parent.instance.rotation[1]);
  const pScale = instanceScale(parent.instance);
  const scaledLocalPos = socket.localPos.map((n, i) => clean(n * pScale[i]));
  const localBasis = faceBasis(socket.normal);
  const scaledSize = socket.size.map((len, i) => {
    const tangentAxis = localBasis[i].findIndex((n) => n !== 0);
    return clean(len * pScale[tangentAxis]);
  });
  return {
    center: translate(parent.instance.position, rotate(scaledLocalPos, turns)),
    size: scaledSize, normal: rotate(socket.normal, turns),
    basis: localBasis.map((axis) => rotate(axis, turns)),
    mounts: [socket.normal[1] === 1 ? 'tabletop' : socket.normal[1] === -1 ? 'eave' : 'pipe'],
  };
}

function supportIssue(asset, instance, support, bounds) {
  if (!support.mounts.includes(asset.mount)) return '挂载类型与支撑面不符';
  const { center, size, normal, basis } = support;
  const axis = normal.findIndex((n) => n !== 0);
  const face = normal[axis] > 0 ? bounds.min : bounds.max;
  if (Math.abs(face[axis] - center[axis]) > EPS) return '未贴合支撑面';
  if (axis !== 1 && dot(rotate([0, 0, 1], turnCount(instance.rotation[1])), normal) !== 1) {
    return '朝向与墙面法线不符';
  }
  for (const [i, direction] of basis.entries()) {
    const tangent = direction.findIndex((n) => n !== 0);
    if (bounds.min[tangent] < center[tangent] - size[i] / 2 - EPS ||
        bounds.max[tangent] > center[tangent] + size[i] / 2 + EPS) return '越出支撑面';
  }
  return '';
}

function indexLayout(items, catalog, surfaces) {
  requireValid(Array.isArray(items), '蓝图缺少语义挂点');
  const assets = new Map(catalog.assets.filter(({ status }) => status === 'approved').map((asset) => [asset.id, asset]));
  const anchors = new Map();
  for (const item of items) {
    requireValid(isObject(item) && isId(item.id) && !anchors.has(item.id) && assets.has(item.assetId) &&
      isVector(item.at, 2) && (item.slide === undefined || isVector(item.slide, 2, (n) => Number.isFinite(n) && n >= 0 && n <= 1)) &&
      (item.turns === undefined || [0, 1, 2, 3].includes(item.turns)), '无效或重复的蓝图挂点 ' + item?.id);
    const onParent = item.parentInstanceId !== undefined || item.socketId !== undefined;
    requireValid(onParent ? isId(item.parentInstanceId) && isId(item.socketId) && item.surfaceId === undefined :
      surfaces.has(item.surfaceId), item.id + ': 蓝图支撑定义无效');
    anchors.set(item.id, item);
  }
  return { anchors, assets };
}

function slideOffsets(slide = [0, 0]) {
  const grid = 0.05;
  const offsets = [];
  const [u, v] = slide.map((n) => Math.floor(n / grid + EPS));
  for (let x = -u; x <= u; x++) {
    for (let y = -v; y <= v; y++) offsets.push([x * grid, y * grid]);
  }
  return offsets.sort((a, b) => dot(a, a) - dot(b, b) || a[0] - b[0] || a[1] - b[1]);
}

function tryPlacement(anchor, asset, support, placed) {
  const [u, v] = support.basis;
  const wall = support.normal[1] === 0;
  requireValid(!wall || !anchor.turns, anchor.id + ': 墙面挂载朝向由法线决定');
  const yaw = upright(turnCount(Math.atan2(-u[2], u[0])) + (anchor.turns ?? 0)) * quarter;
  let reason = '';
  for (const offset of slideOffsets(anchor.slide)) {
    const [along, across] = translate(anchor.at, offset);
    const position = support.center.map((n, i) => clean(n + along * u[i] + across * v[i]));
    const { id, assetId, parentInstanceId, socketId, surfaceId } = anchor;
    const instance = {
      id, assetId, position, rotation: [0, yaw, 0],
      ...(parentInstanceId ? { parentInstanceId, socketId } : { surfaceId }),
    };
    const bounds = boundsFor(instance, asset);
    reason = supportIssue(asset, instance, support, bounds);
    if (reason) continue;
    const collision = [...placed.values()].find((other) => overlap(bounds, other.bounds));
    if (collision) {
      reason = '与 ' + collision.instance.id + ' 的 AABB 重叠';
      continue;
    }
    return { instance, asset, bounds };
  }
  throw new Error(anchor.id + ': 无法布置，' + reason);
}

export function auditPrefab(prefab, catalog) {
  validatePrefab(prefab);
  validateCatalog(catalog);
  const assets = new Map(catalog.assets.map((asset) => [asset.id, asset]));
  const surfaces = surfacesFor(prefab.shell);
  for (const id of Object.values(prefab.shell.materials)) {
    requireValid(assets.get(id)?.status === 'approved' && assets.get(id).category === 'shell_mat', '无效壳体材质 ' + id);
  }
  const entries = new Map(prefab.instances.map((instance) => {
    const asset = assets.get(instance.assetId);
    requireValid(asset?.status === 'approved', instance.id + ': 仅可引用已通过的资产 ' + instance.assetId);
    return [instance.id, { instance, asset, bounds: boundsFor(instance, asset) }];
  }));
  const checked = new Set();
  const visiting = new Set();
  function visit(id) {
    if (checked.has(id)) return;
    const entry = entries.get(id);
    requireValid(entry, '未知父实例 ' + id);
    requireValid(!visiting.has(id), '循环挂载 ' + id);
    visiting.add(id);
    const { instance, asset, bounds } = entry;
    if (instance.parentInstanceId) visit(instance.parentInstanceId);
    const issue = supportIssue(asset, instance, supportFor(instance, surfaces, entries), bounds);
    requireValid(!issue, id + ': ' + issue);
    visiting.delete(id);
    checked.add(id);
  }
  const values = [...entries.values()];
  for (const [i, entry] of values.entries()) {
    visit(entry.instance.id);
    for (let j = 0; j < i; j++) {
      const other = values[j];
      requireValid(!overlap(entry.bounds, other.bounds), entry.instance.id + ' 与 ' + other.instance.id + ' 的 AABB 重叠');
    }
  }
  return prefab;
}

export async function solve(options = {}) {
  const resetOverrides = Boolean(options?.resetOverrides) || process.argv.includes('--reset-overrides');
  const [blueprint, catalog] = await Promise.all([readJson(BLUEPRINT), readJson(CATALOG).then(validateCatalog)]);
  validateShell(blueprint.shell);
  const surfaces = surfacesFor(blueprint.shell);
  const { anchors, assets } = indexLayout(blueprint.anchors, catalog, surfaces);
  const placed = new Map();
  const visiting = new Set();
  function place(id) {
    if (placed.has(id)) return;
    const anchor = anchors.get(id);
    requireValid(anchor, '未知父挂点 ' + id);
    requireValid(!visiting.has(id), '蓝图存在循环挂载 ' + id);
    visiting.add(id);
    if (anchor.parentInstanceId) place(anchor.parentInstanceId);
    const support = supportFor(anchor, surfaces, placed);
    placed.set(id, tryPlacement(anchor, assets.get(anchor.assetId), support, placed));
    visiting.delete(id);
  }
  for (const id of anchors.keys()) place(id);

  let finalInstances = [...placed.values()].map(({ instance }) => instance);
  if (!resetOverrides) {
    const overridePath = `${PREFAB_OVERRIDES_DIR}/${blueprint.id}.json`;
    const overrideDoc = await readJson(overridePath).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (overrideDoc) {
      requireValid(isObject(overrideDoc) && overrideDoc.prefabId === blueprint.id && Array.isArray(overrideDoc.instances),
        `无效的预制件覆盖文件 ${overridePath}`);
      const solvedById = new Map(finalInstances.map((inst) => [inst.id, inst]));
      const merged = overrideDoc.instances.map((ov) => ({ ...(solvedById.get(ov.id) || {}), ...ov }));
      const overrideIds = new Set(merged.map((inst) => inst.id));
      for (const inst of finalInstances) {
        if (!overrideIds.has(inst.id)) merged.push(inst);
      }
      finalInstances = merged;
    }
  }

  const { version, id, name, shell, indoorTrigger, lights, pois } = blueprint;
  const prefab = auditPrefab({
    version, id, name, shell, indoorTrigger, lights,
    instances: finalInstances,
  }, catalog);
  const shop = pois.find((poi) => poi.id === 'rouyan');
  requireValid(shop, '世界缺少肉燕铺 POI');
  const world = validateWorld({
    version, id: 'world_fudewan', name: '矾山福德湾', pois,
    plotStamps: [{
      id: 'rouyan_shop_plot', prefabId: prefab.id, prefabPath: 'scenes/prefabs/rouyan_shop.json',
      poiId: shop.id, position: shop.position, rotation: [0, 0, 0],
    }],
  });
  await writeJson(PREFAB, prefab);
  await writeJson(WORLD, world);
  console.log('04 求解：' + prefab.instances.length + ' 个实例、' + world.pois.length + ' 个 POI，0 悬空、0 AABB 重叠');
  return { prefab, world };
}

export async function validateScenes(catalog) {
  const [prefab, world] = await Promise.all([readJson(PREFAB), readJson(WORLD).then(validateWorld)]);
  auditPrefab(prefab, catalog);
  const stamp = world.plotStamps[0];
  const poi = world.pois.find(({ id }) => id === stamp.poiId);
  requireValid(stamp.prefabId === prefab.id && stamp.position.every((n, i) => Math.abs(n - poi.position[i]) <= EPS),
    '预制件图章与世界 POI 不匹配');
  return { prefab, world };
}

await runCli(import.meta.url, solve);
