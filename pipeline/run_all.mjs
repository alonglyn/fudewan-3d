import { extract, runCli } from './01_extract.mjs';
import { compile } from './02_compile_gen.mjs';
import { qa, validateAssets } from './03_normalize_qa.mjs';
import { solve, validateScenes } from './04_solve_prefab.mjs';

await runCli(import.meta.url, async (options) => {
  if (options.validate) {
    const catalog = await validateAssets();
    const { prefab, world } = await validateScenes(catalog);
    console.log('验证通过：' + catalog.assets.length + ' 个资产、' + prefab.instances.length +
      ' 个实例、' + world.pois.length + ' 个 POI');
    return;
  }
  await extract(options);
  await compile(options);
  await qa();
  await solve(options);
});
