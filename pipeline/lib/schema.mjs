import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const REFERENCE = 'refs/fudewan_old_street_gt.jpg';
export const STATUS = Object.freeze(['approved', 'draft', 'rejected']);
export const BUDGET_KEYS = [null, 'tier1_shell', 'tier2_hero', 'tier3_clutter'];
export const CARDINAL = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];
export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isId = (value) => typeof value === 'string' && /^[a-z0-9_-]{1,64}$/.test(value);
export const isText = (value) => typeof value === 'string' && value.trim().length > 0;
export const isVector = (value, size, check = Number.isFinite) =>
  Array.isArray(value) && value.length === size && value.every(check);
export const isPositive = (value) => Number.isFinite(value) && value > 0;
export const isHex = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
export const isNormal = (value) =>
  isVector(value, 3) && CARDINAL.some((normal) => normal.every((n, i) => n === value[i]));
export const isRelativePath = (value) =>
  typeof value === 'string' && value.split('/').every((part) =>
    part !== '.' && part !== '..' && /^[a-zA-Z0-9_.-]+$/.test(part));
const version = (value) => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);
const integer = (value) => Number.isSafeInteger(value) && value > 0;

export function requireValid(condition, message) {
  if (!condition) throw new TypeError(message);
}

function unique(items, label) {
  requireValid(new Set(items.map(({ id }) => id)).size === items.length, `${label}: duplicate id`);
}

export async function readJson(relativePath) {
  return JSON.parse(await readFile(path.resolve(ROOT, relativePath), 'utf8'));
}

export async function writeAtomic(filename, content) {
  await mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    await rename(temporary, filename);
  } finally {
    await rm(temporary, { force: true });
  }
}

export const writeJson = (relativePath, value) =>
  writeAtomic(path.resolve(ROOT, relativePath), `${JSON.stringify(value, null, 2)}\n`);

export function validateStyle(style) {
  requireValid(isObject(style) && version(style.version) && isId(style.styleName), 'style: invalid identity');
  requireValid(integer(style.texelDensityPxPerMeter) && style.textureFilter === 'nearest' &&
    style.lighting === 'flat-diffuse-no-baked-shadows' && isText(style.promptPrefix), 'style: invalid render rules');
  const colors = ['slateBlue', 'wetStone', 'mossGreen', 'limePlaster', 'agedTimber', 'darkTile', 'signGreen',
    'lanternRed', 'warmTungsten', 'plasticRed', 'pvcGrey', 'alumTeal'];
  requireValid(isObject(style.palette) && colors.every((key) => isHex(style.palette[key])), 'style: invalid palette');
  requireValid(isObject(style.triBudget) && BUDGET_KEYS.slice(1).every((key) => integer(style.triBudget[key])),
    'style: invalid triangle budgets');
  return style;
}

export function validateSourceRef(ref, label = 'sourceRef') {
  requireValid(isObject(ref) && isRelativePath(ref.image) && ref.image.startsWith('refs/') &&
    isVector(ref.cropBox, 4, (n) => Number.isFinite(n) && n >= 0 && n <= 1), `${label}: invalid reference`);
  const [x, y, w, h] = ref.cropBox;
  requireValid(w > 0 && h > 0 && x + w <= 1 + 1e-9 && y + h <= 1 + 1e-9, `${label}: crop outside image`);
}

export const PIVOT_BY_MOUNT = {
  floor: 'bottom-center', tabletop: 'bottom-center', wall: 'back-center',
  eave: 'top-center', ceiling: 'top-center', pipe: 'back-center',
};

export function instanceScale(instance) {
  const { scale } = instance;
  if (scale === undefined) return [1, 1, 1];
  if (Number.isFinite(scale) && scale >= 0.1 && scale <= 5) return [scale, scale, scale];
  if (isVector(scale, 3, (n) => Number.isFinite(n) && n >= 0.1 && n <= 5)) return scale;
  throw new TypeError(`prefab: invalid scale for ${instance.id}`);
}

export function localBounds(dims, pivot) {
  const [w, h, d] = dims;
  if (pivot === 'bottom-center') return { min: [-w / 2, 0, -d / 2], max: [w / 2, h, d / 2] };
  if (pivot === 'top-center') return { min: [-w / 2, -h, -d / 2], max: [w / 2, 0, d / 2] };
  return { min: [-w / 2, -h / 2, 0], max: [w / 2, h / 2, d] };
}

export function faceBasis([x, y, z]) {
  return y === 0 ? [[z, 0, -x], [0, 1, 0]] : [[1, 0, 0], [0, 0, 1]];
}

function validateSocket(socket, bounds, label) {
  requireValid(isObject(socket) && isId(socket.id) && isVector(socket.localPos, 3) &&
    isVector(socket.size, 2, isPositive) && isNormal(socket.normal), `${label}: invalid socket`);
  const axis = socket.normal.findIndex((n) => n !== 0);
  const face = socket.normal[axis] > 0 ? bounds.max : bounds.min;
  requireValid(Math.abs(socket.localPos[axis] - face[axis]) < 1e-6, `${label}: socket ${socket.id} is off its face`);
  faceBasis(socket.normal).forEach((direction, i) => {
    const tangent = direction.findIndex((n) => n !== 0);
    const half = socket.size[i] / 2;
    requireValid(socket.localPos[tangent] - half >= bounds.min[tangent] - 1e-6 &&
      socket.localPos[tangent] + half <= bounds.max[tangent] + 1e-6,
    `${label}: socket ${socket.id} extends outside asset`);
  });
}

export function validateAsset(asset) {
  requireValid(isObject(asset) && isId(asset.id) && isText(asset.name), 'asset: invalid identity');
  const label = `asset ${asset.id}`;
  requireValid(['shell_mat', 'furniture', 'prop', 'signage', 'decal', 'foliage', 'utility'].includes(asset.category) &&
    [1, 2, 3].includes(asset.tier) && STATUS.includes(asset.status), `${label}: invalid category, tier or status`);
  requireValid(isVector(asset.dims_m, 3, isPositive) && Object.hasOwn(PIVOT_BY_MOUNT, asset.mount) &&
    PIVOT_BY_MOUNT[asset.mount] === asset.pivot, `${label}: invalid dimensions, pivot or mount`);
  requireValid(isObject(asset.collider) && ['box', 'none'].includes(asset.collider.type) &&
    isVector(asset.collider.size, 3, (n) => Number.isFinite(n) && n >= 0) &&
    (asset.collider.type === 'none' || asset.collider.size.every(isPositive)), `${label}: invalid collider`);
  if (asset.sockets !== undefined) {
    requireValid(Array.isArray(asset.sockets), `${label}: sockets must be an array`);
    const bounds = localBounds(asset.dims_m, asset.pivot);
    asset.sockets.forEach((socket) => validateSocket(socket, bounds, label));
    unique(asset.sockets, `${label} sockets`);
  }
  const render = asset.render;
  requireValid(isObject(render) && ['procedural_pixel', 'pixel_card', 'pixel_sign', 'glb'].includes(render.kind) &&
    isId(render.preset) && isHex(render.tint) &&
    (render.emissive === null || isHex(render.emissive)) &&
    (render.verbatim_text === null || isText(render.verbatim_text)), `${label}: invalid render metadata`);
  requireValid(isRelativePath(render.texture) && /^assets\/textures\/[a-z0-9_-]+\.png$/.test(render.texture) &&
    (render.kind === 'glb'
      ? isRelativePath(render.glb) && render.glb.endsWith('.glb')
      : render.glb === null), `${label}: invalid texture or glb path`);
  requireValid(asset.category !== 'signage' || isText(render.verbatim_text), `${label}: signage needs verbatim_text`);
  requireValid(isText(asset.lore) && (asset.note === undefined || typeof asset.note === 'string'), `${label}: invalid lore or note`);
  validateSourceRef(asset.sourceRef, label);
  requireValid(asset.recipePath === `pipeline/recipes/${asset.id}.json`, `${label}: invalid recipe path`);
  return asset;
}

export function validateCatalog(catalog) {
  requireValid(isObject(catalog) && version(catalog.version) && version(catalog.styleVersion) &&
    typeof catalog.generatedAt === 'string' && Number.isFinite(Date.parse(catalog.generatedAt)) &&
    Array.isArray(catalog.assets), 'catalog: invalid metadata');
  catalog.assets.forEach(validateAsset);
  unique(catalog.assets, 'catalog');
  requireValid(new Set(catalog.assets.map(({ render }) => render.preset)).size === catalog.assets.length,
    'catalog: duplicate render preset');
  requireValid(catalog.assets.filter(({ status }) => status === 'approved').length >= 32,
    'catalog: at least 32 approved assets are required');
  return catalog;
}

export function validateSurface(surface, label = 'surface') {
  const allowedMounts = {
    '1': ['floor'],
    '0': ['wall'],
    '-1': ['ceiling', 'eave'],
  };
  requireValid(isObject(surface) && isId(surface.id) && isVector(surface.center, 3) &&
    isVector(surface.size, 2, isPositive) && isNormal(surface.normal) && Array.isArray(surface.mounts) &&
    surface.mounts.length > 0 && surface.mounts.every((mount) => allowedMounts[surface.normal[1]].includes(mount)),
    `${label}: invalid support surface`);
}

export function validateShell(shell) {
  requireValid(isObject(shell) && isObject(shell.materials) &&
    ['floor', 'brickwork', 'plinth', 'timber', 'roof', 'plaster'].every((key) => isId(shell.materials[key])) &&
    Array.isArray(shell.surfaces), 'shell: invalid materials or surfaces');
  shell.surfaces.forEach((surface) => validateSurface(surface));
  unique(shell.surfaces, 'shell surfaces');
  requireValid(isObject(shell.doorway) && isVector(shell.doorway.position, 3) &&
    isVector(shell.doorway.size, 2, isPositive), 'shell: invalid doorway');
  const street = shell.street;
  requireValid(isObject(street) && [street.startZ, street.topY].every(Number.isFinite) &&
    isVector(street.x, 2) && street.x[0] < street.x[1] && [street.length, street.treadDepth, street.rise].every(isPositive) &&
    Math.abs(street.length / street.treadDepth - Math.round(street.length / street.treadDepth)) < 1e-6,
  'shell: invalid street steps');
}

export function validatePrefab(prefab) {
  requireValid(isObject(prefab) && prefab.id === 'rouyan_shop' && version(prefab.version) &&
    isText(prefab.name) && Array.isArray(prefab.instances) && prefab.instances.length >= 38, 'prefab: invalid header or instance count');
  validateShell(prefab.shell);
  requireValid(isObject(prefab.indoorTrigger) && isVector(prefab.indoorTrigger.center, 3) &&
    isVector(prefab.indoorTrigger.size, 3, isPositive), 'prefab: invalid indoor trigger');
  requireValid(Array.isArray(prefab.lights) && prefab.lights.length > 0, 'prefab: missing lights');
  for (const light of prefab.lights) {
    requireValid(isObject(light) && isId(light.id) && light.type === 'point' && isHex(light.color) &&
      isVector(light.position, 3) && isPositive(light.intensity) && isPositive(light.distance), 'prefab: invalid light');
  }
  unique(prefab.lights, 'prefab lights');
  for (const instance of prefab.instances) {
    requireValid(isObject(instance) && isId(instance.id) && isId(instance.assetId) && isVector(instance.position, 3) &&
      isVector(instance.rotation, 3) && instance.rotation[0] === 0 && instance.rotation[2] === 0 &&
      Math.abs(instance.rotation[1] / (Math.PI / 2) - Math.round(instance.rotation[1] / (Math.PI / 2))) < 1e-6,
    'prefab: invalid instance transform');
    instanceScale(instance);
    const supportingInstance = instance.parentInstanceId !== undefined || instance.socketId !== undefined;
    requireValid(supportingInstance
      ? isId(instance.parentInstanceId) && instance.parentInstanceId !== instance.id &&
        isId(instance.socketId) && instance.surfaceId === undefined
      : isId(instance.surfaceId), `prefab: invalid support for ${instance.id}`);
  }
  unique(prefab.instances, 'prefab instances');
  return prefab;
}

export function validateWorld(world) {
  requireValid(isObject(world) && world.id === 'world_fudewan' && version(world.version) && isText(world.name) &&
    Array.isArray(world.pois) && world.pois.length === 6 &&
    Array.isArray(world.plotStamps) && world.plotStamps[0]?.prefabId === 'rouyan_shop', 'world: invalid metadata');
  for (const poi of world.pois) {
    requireValid(isObject(poi) && isId(poi.id) && isText(poi.name) && isText(poi.desc) && isVector(poi.position, 3),
      'world: invalid POI');
  }
  unique(world.pois, 'world POIs');
  for (const stamp of world.plotStamps) {
    requireValid(isObject(stamp) && isId(stamp.id) && isId(stamp.prefabId) && isId(stamp.poiId) &&
      world.pois.some(({ id }) => id === stamp.poiId) &&
      stamp.prefabPath === `scenes/prefabs/${stamp.prefabId}.json` &&
      isVector(stamp.position, 3) && isVector(stamp.rotation, 3), 'world: invalid plot stamp');
  }
  unique(world.plotStamps, 'world plot stamps');
  return world;
}
