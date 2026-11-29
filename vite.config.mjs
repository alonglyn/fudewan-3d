import { lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { defineConfig } from 'vite';
import { auditPrefab } from './pipeline/04_solve_prefab.mjs';
import { isId, isObject, STATUS, validateCatalog, writeAtomic } from './pipeline/lib/schema.mjs';

const MAX_BODY_BYTES = 5 * 1024 * 1024;

function replaceExact(source, target, replacement, label) {
  if (!source.includes(target)) {
    throw new Error(`patchGaussianSplatsNonShared anchor not found: ${label}`);
  }
  return source.replace(target, replacement);
}

/**
 * Patches `@mkkellogg/gaussian-splats-3d` so `sharedMemoryForWorkers: false` works
 * on non-COOP/COEP hosts (such as GitHub Pages) by never requesting shared WASM memory
 * or shared-memory WASM binaries, and surfacing worker init errors instead of hanging.
 */
export function patchGaussianSplatsNonShared(code) {
  let out = code;

  out = replaceExact(
    out,
    `    let sourceWasm = SorterWasm;

    // iOS makes choosing the right WebAssembly configuration tricky :(
    const iOSSemVer = isIOS() ? getIOSSemever() : null;
    if (!enableSIMDInSort && !useSharedMemory) {
        sourceWasm = SorterWasmNoSIMD;
        // Testing on various devices has shown that even when shared memory is disabled, the WASM module with shared
        // memory can still be used most of the time -- the exception seems to be iOS devices below 16.4
        if (iOSSemVer && iOSSemVer.major <= 16 && iOSSemVer.minor < 4) {
            sourceWasm = SorterWasmNoSIMDNonShared;
        }
    } else if (!enableSIMDInSort) {
        sourceWasm = SorterWasmNoSIMD;
    } else if (!useSharedMemory) {
        // Same issue with shared memory as above on iOS devices
        if (iOSSemVer && iOSSemVer.major <= 16 && iOSSemVer.minor < 4) {
            sourceWasm = SorterWasmNonShared;
        }
    }`,
    `    let sourceWasm = SorterWasm;
    if (!useSharedMemory) {
        sourceWasm = enableSIMDInSort ? SorterWasmNonShared : SorterWasmNoSIMDNonShared;
    } else if (!enableSIMDInSort) {
        sourceWasm = SorterWasmNoSIMD;
    }`,
    'createSortWorker WASM selection',
  );

  out = replaceExact(
    out,
    `            const sorterWasmImport = {
                module: {},
                env: {
                    memory: new WebAssembly.Memory({
                        initial: totalPagesRequired,
                        maximum: totalPagesRequired,
                        shared: true,
                    }),
                }
            };
            WebAssembly.compile(sorterWasmBytes)
            .then((wasmModule) => {
                return WebAssembly.instantiate(wasmModule, sorterWasmImport);
            })`,
    `            let sorterWasmImport;
            try {
                sorterWasmImport = {
                    module: {},
                    env: {
                        memory: new WebAssembly.Memory({
                            initial: totalPagesRequired,
                            maximum: totalPagesRequired,
                            shared: Boolean(useSharedMemory),
                        }),
                    }
                };
            } catch (err) {
                self.postMessage({ sortError: String(err && err.message ? err.message : err) });
                return;
            }
            WebAssembly.compile(sorterWasmBytes)
            .then((wasmModule) => {
                return WebAssembly.instantiate(wasmModule, sorterWasmImport);
            })`,
    'sortWorker WebAssembly.Memory shared flag',
  );

  out = replaceExact(
    out,
    `                } else {
                    self.postMessage({
                        'sortSetupPhase1Complete': true
                    });
                }
            });`,
    `                } else {
                    self.postMessage({
                        'sortSetupPhase1Complete': true
                    });
                }
            })
            .catch((err) => {
                self.postMessage({ sortError: String(err && err.message ? err.message : err) });
            });`,
    'sortWorker instantiate catch',
  );

  out = replaceExact(
    out,
    `    setupSortWorker(splatMesh) {
        if (this.isDisposingOrDisposed()) return;
        return new Promise((resolve) => {
            const DistancesArrayType = this.integerBasedSort ? Int32Array : Float32Array;
            const splatCount = splatMesh.getSplatCount();
            const maxSplatCount = splatMesh.getMaxSplatCount();
            this.sortWorker = createSortWorker(maxSplatCount, this.sharedMemoryForWorkers, this.enableSIMDInSort,
                                               this.integerBasedSort, this.splatMesh.dynamicMode, this.splatSortDistanceMapPrecision);
            this.sortWorker.onmessage = (e) => {`,
    `    setupSortWorker(splatMesh) {
        if (this.isDisposingOrDisposed()) return;
        return new Promise((resolve, reject) => {
            const DistancesArrayType = this.integerBasedSort ? Int32Array : Float32Array;
            const splatCount = splatMesh.getSplatCount();
            const maxSplatCount = splatMesh.getMaxSplatCount();
            this.sortWorker = createSortWorker(maxSplatCount, this.sharedMemoryForWorkers, this.enableSIMDInSort,
                                               this.integerBasedSort, this.splatMesh.dynamicMode, this.splatSortDistanceMapPrecision);
            this.sortWorker.onerror = (err) => reject(new Error(err?.message || '3DGS sort worker error'));
            this.sortWorker.onmessage = (e) => {
                if (e.data && e.data.sortError) {
                    reject(new Error(e.data.sortError));
                    return;
                }`,
    'setupSortWorker error propagation',
  );

  out = replaceExact(
    out,
    `            this.splatRenderReady = false;
            return new Promise((resolve) => {`,
    `            this.splatRenderReady = false;
            return new Promise((resolve, reject) => {`,
    'addSplatBuffers reject signature',
  );

  out = replaceExact(
    out,
    `                                    this.runAfterNextSort.push(() => {
                                        removeSplatProcessingTask();
                                        resolve();
                                    });
                                }
                            });
                        });`,
    `                                    this.runAfterNextSort.push(() => {
                                        removeSplatProcessingTask();
                                        resolve();
                                    });
                                }
                            }).catch((err) => {
                                removeSplatProcessingTask();
                                reject(err);
                            });
                        }).catch((err) => {
                            removeSplatProcessingTask();
                            reject(err);
                        });`,
    'addSplatBuffers sortWorkerSetupPromise catch',
  );

  return out;
}

function reply(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function jsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new Error('JSON body exceeds 5 MiB');
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!isObject(body)) throw new Error('Expected a JSON object');
  return body;
}

async function safeDirectory(root, parts, create) {
  let directory = await realpath(root);
  for (const part of parts) {
    const child = path.resolve(directory, part);
    if (create) {
      await mkdir(child).catch((error) => {
        if (error.code !== 'EEXIST') throw error;
      });
    }
    const stat = await lstat(child);
    if (!stat.isDirectory() || await realpath(child) !== child) {
      throw new Error('Unsafe directory: ' + child);
    }
    directory = child;
  }
  return directory;
}

function isSameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    const scheme = req.socket.encrypted ? 'https://' : 'http://';
    return req.headers.origin === new URL(scheme + req.headers.host).origin;
  } catch {
    return false;
  }
}

export function createDevApi(root, logger = console) {
  let catalogUpdate = Promise.resolve();

  async function savePrefab({ prefabId, data }, res) {
    if (!isId(prefabId) || !isObject(data) || data.id !== prefabId || !Array.isArray(data.instances)) {
      return reply(res, 400, { error: 'Invalid prefabId or prefab data' });
    }

    const catalogPath = path.join(root, 'public', 'assets', 'catalog.json');
    const hasCatalog = await lstat(catalogPath).then((st) => st.isFile(), () => false);
    if (hasCatalog && (prefabId === 'rouyan_shop' || data.shell !== undefined)) {
      try {
        const assetsFolder = await safeDirectory(root, ['public', 'assets'], false);
        const safeCatalog = path.join(assetsFolder, 'catalog.json');
        const catalog = validateCatalog(JSON.parse(await readFile(safeCatalog, 'utf8')));
        auditPrefab(data, catalog);
      } catch (error) {
        return reply(res, 400, { error: '布局校验未通过：' + error.message });
      }
    }

    const folder = await safeDirectory(root, ['public', 'scenes', 'prefabs'], true);
    const target = path.resolve(folder, prefabId + '.json');
    if (path.dirname(target) !== folder) return reply(res, 400, { error: 'Invalid prefab path' });
    await writeAtomic(target, JSON.stringify(data, null, 2) + '\n');
    const overrideFolder = await safeDirectory(root, ['pipeline', 'workspace', 'prefab_overrides'], true);
    const overrideTarget = path.resolve(overrideFolder, prefabId + '.json');
    if (path.dirname(overrideTarget) !== overrideFolder) return reply(res, 400, { error: 'Invalid override path' });
    await writeAtomic(
      overrideTarget,
      JSON.stringify({ version: '1.0.0', prefabId, updatedAt: new Date().toISOString(), instances: data.instances }, null, 2) + '\n',
    );
    return reply(res, 200, {
      ok: true, path: 'public/scenes/prefabs/' + path.basename(target), count: data.instances.length,
    });
  }

  async function flagAsset({ assetId, status, note = '' }, res) {
    if (!isId(assetId) || !STATUS.includes(status) || typeof note !== 'string') {
      return reply(res, 400, { error: 'Invalid assetId, status or note' });
    }

    const write = catalogUpdate.then(async () => {
      const folder = await safeDirectory(root, ['public', 'assets'], false);
      const target = path.join(folder, 'catalog.json');
      if (!(await lstat(target)).isFile()) throw new Error('Catalog must be a regular file');
      const catalog = JSON.parse(await readFile(target, 'utf8'));
      const asset = catalog.assets.find((entry) => entry.id === assetId);
      if (!asset) return false;
      asset.status = status;
      asset.note = note;
      await writeAtomic(target, JSON.stringify(catalog, null, 2) + '\n');
      return true;
    });
    catalogUpdate = write.catch(() => {});
    if (!await write) return reply(res, 404, { error: 'Asset not found' });
    return reply(res, 200, { ok: true, assetId, status });
  }

  return async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const route = req.url.split('?', 1)[0];
    const handle = {
      '/api/dev/save-prefab': savePrefab,
      '/api/dev/flag-asset': flagAsset,
    };
    if (!Object.hasOwn(handle, route)) return next();
    if (!isSameOrigin(req)) return reply(res, 400, { error: 'Invalid request origin' });

    let body;
    try {
      body = await jsonBody(req);
    } catch {
      return reply(res, 400, { error: 'Invalid JSON body' });
    }
    try {
      await handle[route](body, res);
    } catch (error) {
      logger.error(error.message);
      return reply(res, 500, { error: 'Unable to write dev data' });
    }
  };
}

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  optimizeDeps: {
    include: ['three'],
    exclude: ['@mkkellogg/gaussian-splats-3d'],
  },
  plugins: [
    {
      name: 'patch-gaussian-splats-nonshared-wasm',
      transform(code, id) {
        if (id.includes('gaussian-splats-3d')) {
          return { code: patchGaussianSplatsNonShared(code), map: null };
        }
        return null;
      },
    },
    {
      name: 'fudewan-dev-api',
      apply: 'serve',
      configureServer(server) {
        return () => server.middlewares.use(createDevApi(server.config.root, server.config.logger));
      },
    },
  ],
});
