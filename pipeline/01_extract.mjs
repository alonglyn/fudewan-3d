import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { isObject, REFERENCE, requireValid, ROOT, validateSourceRef, writeAtomic, writeJson } from './lib/schema.mjs';

export const OBSERVATIONS = 'pipeline/workspace/observations.json';
const photo = path.join(ROOT, 'public', REFERENCE);
const exec = promisify(execFile);
const cacheFolder = path.join(ROOT, 'pipeline/workspace/cache');
const zones = {
  storefront: { cropBox: [0, 0, 0.39, 0.89], description: '左侧木构店面、售卖窗和招牌' },
  stairs: { cropBox: [0.15, 0.38, 0.45, 0.62], description: '中央巷道石阶和近地面公用设施' },
  eaves: { cropBox: [0.29, 0, 0.45, 0.32], description: '上方屋檐、遮雨布和沿街挂件' },
  workshop: { cropBox: [0, 0.22, 0.15, 0.53], description: '左缘可见的柜台及其附近，室内陈设的参考区' },
};

const top = ([w, h, d]) => [{ id: 'top', localPos: [0, h, 0], size: [w, d], normal: [0, 1, 0] }];

// The dimensions and use notes are production estimates. Crop boxes for context entries point to the relevant setting.
const specs = [
  ['blue_brick', '青砖墙', 'shell_mat', 1, [1, 1, .18], 'wall', 'slateBlue', 12, '灰蓝青砖以错缝砌筑，雨后巷墙颜色更深。', 'stairs', [.16, .46, .12, .18]],
  ['rubble_plinth', '乱石基', 'shell_mat', 1, [1, .6, .3], 'wall', 'wetStone', 12, '依坡筑屋时，乱石垒起台基，挡住坡土与雨水。', 'stairs', [.44, .29, .046, .092]],
  ['cedar_planks', '老杉木板', 'shell_mat', 1, [1, 1, .06], 'wall', 'agedTimber', 12, '老铺杉木板呈纵向木纹，柜窗边常被手掌磨亮。', 'storefront', [.168, .21, .143, .243]],
  ['curved_roof_tile', '小青瓦', 'shell_mat', 1, [1, .15, 1], 'floor', 'darkTile', 24, '屋面以小青瓦搭叠接缝，屋檐把雨水引向石巷。', 'eaves', null],
  ['bluestone_pavers', '青石板地砖', 'shell_mat', 1, [1, .12, 1], 'floor', 'wetStone', 12, '石阶踏面被上下坡的脚步磨平，板角仍留有凿痕。', 'stairs', [.244, .543, .221, .2]],
  ['lime_plaster', '斑驳石灰内墙', 'shell_mat', 1, [1, 1, .03], 'wall', 'limePlaster', 12, '砖墙刷灰后更亮，老屋受潮处常露出底下的粗墙。', 'workshop', null],
  ['pounding_stump', '矾山打肉燕老木墩', 'furniture', 2, [.65, .79, .62], 'floor', 'agedTimber', 192, '矾山师傅在木墩上捶打肉泥。墩面一圈刀痕记录着反复使用的年头。', 'workshop', null, { sockets: top }],
  ['eight_immortals_table', '八仙木桌', 'furniture', 2, [1.10, .79, 1.04], 'floor', 'agedTimber', 156, '四方桌四面都可落座，乡邻围桌吃一碗热肉燕。', 'workshop', null, { sockets: top }],
  ['open_sales_counter', '木质敞口售卖台', 'furniture', 2, [1.84, .96, .64], 'floor', 'agedTimber', 204, '敞口木柜方便从巷子里递餐，也能让客人看见当天的点心。', 'storefront', [0, .193, .074, .48], { sockets: top }],
  ['drinks_shelf', '饮料货架', 'furniture', 2, [1.18, 1.18, .41], 'floor', 'agedTimber', 192, '铺面窄，瓶装饮料便紧贴店墙排上木架。', 'storefront', [0, .241, .067, .24], { sockets: top }],
  ['coal_briquette_stove', '煤球炉', 'utility', 2, [.58, .59, .56], 'floor', 'slateBlue', 240, '老式蜂窝煤炉火力平稳，合适吊着小锅慢慢煮汤。', 'workshop', null, { sockets: top }],
  ['aluminum_soup_pot', '铝汤锅', 'prop', 2, [.45, .35, .38], 'tabletop', 'pvcGrey', 296, '宽口带耳铝锅方便舀汤，常在煤球炉上温着一锅。', 'workshop', null],
  ['red_plastic_stool', '红塑料凳', 'furniture', 2, [.36, .45, .34], 'floor', 'plasticRed', 116, '轻便的塑料凳能摞在门后，忙时才搬到桌边。', 'workshop', null],
  ['old_wood_bench', '老木长凳', 'furniture', 2, [1.30, .43, .29], 'floor', 'agedTimber', 84, '靠墙摆的长凳让客人等碗，也让挑担人坐一会儿。', 'storefront', null],
  ['pvc_surface_pipe', '青砖明装PVC水管', 'utility', 2, [.12, 1.22, .084], 'wall', 'pvcGrey', 248, '明装水管沿墙布置，在砖墙上留下另一个年代的痕迹。', 'stairs', [.226, .511, .03, .148], { sockets: ([w, , d]) =>
    [{ id: 'outlet', localPos: [0, -.39, d], size: [w, .11], normal: [0, 0, 1] }] }],
  ['brass_faucet', '黄铜水龙头', 'utility', 2, [.11, .096, .18], 'pipe', 'warmTungsten', 192, '小龙头供铺门口洗手淘洗，常年使用后铜面逐渐发暗。', 'stairs', null],
  ['electric_meter_box', '电表箱', 'utility', 2, [.27, .36, .14], 'wall', 'pvcGrey', 92, '露天表箱做成窄铁匣，抄电表时才打开。', 'storefront', null],
  ['woven_bamboo_tray', '竹编晾晒簸箕', 'prop', 2, [.49, .055, .44], 'tabletop', 'warmTungsten', 160, '竹篾簸箕透气，摊开番薯粉或小食都方便。', 'storefront', null],
  ['bamboo_steamer', '竹蒸笼', 'prop', 2, [.37, .29, .37], 'tabletop', 'warmTungsten', 196, '蒸笼叠成几层，掀开竹盖能闻到蒸汽里的竹香。', 'workshop', null],
  ['red_lantern', '红灯笼', 'prop', 2, [.25, .41, .25], 'eave', 'lanternRed', 212, '老街檐下点红灯笼，窄巷里抬头便能辨认铺面。', 'eaves', [.406, .021, .025, .053], { emissive: 'warmTungsten' }],
  ['rain_awning', '遮雨棚', 'utility', 2, [2.22, .25, 1.04], 'wall', 'agedTimber', 104, '收放的遮雨篷替门边摊位挡雨，布边会在巷风里摆动。', 'eaves', [.414, .077, .148, .121], {
    sockets: ([w, h, d]) => [{ id: 'underside', localPos: [0, -h / 2, d / 2], size: [w, d], normal: [0, -1, 0] }],
  }],
  ['sign_linyan_rouyan', '林燕肉燕绿底竖招', 'signage', 3, [.32, 1.04, .065], 'wall', 'signGreen', 12, '绿底竖牌高挂临街，沿石阶上来就看得到店号。', 'storefront', [.235, 0, .087, .208], { text: '林燕肉燕' }],
  ['sign_fanshan_matishong', '矾山马蹄松红底招牌', 'signage', 3, [.94, .29, .044], 'wall', 'lanternRed', 12, '马蹄松得名于点心的轮廓，是矾山老街会顺手带走的茶点。', 'eaves', [.516, 0, .041, .064], { text: '矾山马蹄松' }],
  ['handwritten_menu', '手写价目牌', 'signage', 3, [.35, .49, .024], 'wall', 'agedTimber', 12, '铺里手写的价目表列出按碗和按份卖的小食。', 'workshop', null, { text: '肉燕 12\n马蹄松 8' }],
  ['award_1984', '1984年矾矿先进个人奖状', 'decal', 3, [.45, .32, .009], 'wall', 'limePlaster', 2, '墙上的奖状保留了矾矿职工受到嘉奖的年代记忆。', 'workshop', null, { text: '1984年矾矿先进个人' }],
  ['old_almanac', '老黄历', 'decal', 3, [.24, .39, .014], 'wall', 'limePlaster', 2, '挂历上印着时节岁次，每日撕掉一页就能看日子。', 'workshop', null, { text: '黄历\n廿四' }],
  ['blue_owl_papercut', '窗棂蓝猫头鹰剪纸贴花', 'decal', 3, [.31, .42, .008], 'wall', 'alumTeal', 2, '木窗上的蓝猫头鹰让人从整排灰褐色铺面中认出这扇窗。', 'storefront', [.074, .255, .068, .179]],
  ['rainbow_pinwheel', '七彩小风车', 'prop', 3, [.26, .32, .048], 'wall', 'warmTungsten', 24, '风车固定在柜窗一侧，窄巷来风时小轮转得很快。', 'storefront', [.123, .421, .041, .053], { kind: 'pixel_card' }],
  ['wooden_mallet', '肉燕木槌', 'prop', 3, [.37, .10, .14], 'tabletop', 'agedTimber', 72, '木槌反复捶打肉泥，使肉燕皮能擀得薄而有韧性。', 'workshop', null],
  ['starch_wood_tray', '番薯粉木盘', 'prop', 3, [.26, .053, .24], 'tabletop', 'limePlaster', 80, '竹木盘里撒开番薯粉，便于给擀好的肉燕皮拍粉防粘。', 'workshop', null],
  ['stacked_porcelain_bowls', '堆叠瓷碗', 'prop', 3, [.20, .18, .20], 'tabletop', 'limePlaster', 112, '青边瓷碗摞好备在手边，午间一忙就一只只拿下来。', 'workshop', null],
  ['vinegar_soy_bottles', '醋瓶酱油瓶', 'prop', 3, [.25, .22, .12], 'tabletop', 'agedTimber', 112, '矾山肉燕上桌时可以按口味添醋，深色瓶里另装酱油。', 'workshop', null],
  ['bagged_matishong', '袋装马蹄松', 'prop', 3, [.27, .22, .20], 'tabletop', 'warmTungsten', 72, '出炉晾凉的马蹄松分袋装，客人路过可以带回家。', 'storefront', [0, .749, .119, .103]],
  ['nongfu_water_row', '农夫山泉矿泉水瓶排', 'prop', 3, [.64, .24, .10], 'tabletop', 'pvcGrey', 36, '透明瓶和一排红瓶盖，是老铺柜窗里的日常陈列。', 'storefront', [0, .392, .056, .097], { kind: 'pixel_card', text: '农夫山泉' }],
  ['hanging_cured_meat', '悬挂腊味', 'prop', 3, [.44, .51, .09], 'ceiling', 'lanternRed', 36, '风干腊味常挂到高处，便于通风也腾出灶台。', 'workshop', null, { kind: 'pixel_card' }],
  ['bluestone_threshold', '青石门槛', 'prop', 3, [1.46, .075, .34], 'floor', 'wetStone', 12, '一条整石压在门口，棱边被进出铺子的鞋底磨圆。', 'storefront', null],
  ['door_god_print', '门神贴画', 'decal', 3, [.19, .42, .008], 'wall', 'lanternRed', 2, '年节贴红底门神，旧画褪色后仍留着门柱上的红印。', 'storefront', null],
  ['moss_stone_planter', '青苔石盆栽', 'foliage', 3, [.34, .43, .30], 'floor', 'mossGreen', 96, '背阴石盆留住水气，细叶和青苔从盆沿探出。', 'stairs', [.342, .479, .032, .064]],
  ['enamel_washbasin', '搪瓷洗手盆', 'utility', 3, [.32, .115, .30], 'floor', 'alumTeal', 96, '浅口搪瓷盆放在水管下，蓝边掉瓷处露出铁胎。', 'stairs', null],
  ['dented_kettle', '旧铝茶壶', 'prop', 3, [.30, .235, .22], 'tabletop', 'pvcGrey', 112, '壶柄缠过布条，倒茶时好提也隔热。', 'workshop', null],
  ['eave_wind_chime', '檐下风铃', 'prop', 3, [.13, .25, .13], 'eave', 'alumTeal', 84, '风从石阶往上走，檐下铜片碰撞会发出轻响。', 'eaves', null],
  ['bare_bulb_pendant', '老铺钨丝灯', 'utility', 3, [.16, .24, .16], 'ceiling', 'warmTungsten', 64, '木梁下吊一盏暖灯，照亮晚间的柜面。', 'workshop', null, { emissive: 'warmTungsten' }],
];

export const assetProfiles = new Map(specs.map(([id, name, category, tier, dims, mount, color, triangles, lore, zone, cropBox, options = {}]) => [
  id, { id, name, category, tier, dims, mount, color, triangles, lore, zone, cropBox, ...options },
]));

const clusters = [
  ['storefront', 'sign_linyan_rouyan', 'cedar_planks', 'blue_owl_papercut', 'rainbow_pinwheel', 'open_sales_counter'],
  ['storefront', 'drinks_shelf', 'nongfu_water_row', 'bagged_matishong'],
  ['stairs', 'blue_brick', 'rubble_plinth', 'bluestone_pavers', 'bluestone_threshold', 'moss_stone_planter'],
  ['stairs', 'blue_brick', 'pvc_surface_pipe', 'brass_faucet', 'enamel_washbasin'],
  ['eaves', 'rain_awning', 'red_lantern', 'sign_fanshan_matishong', 'eave_wind_chime'],
  ['workshop', 'pounding_stump', 'wooden_mallet', 'starch_wood_tray', 'woven_bamboo_tray'],
  ['workshop', 'coal_briquette_stove', 'aluminum_soup_pot', 'bamboo_steamer', 'hanging_cured_meat'],
  ['workshop', 'eight_immortals_table', 'red_plastic_stool', 'stacked_porcelain_bowls', 'vinegar_soy_bottles', 'dented_kettle'],
  ['workshop', 'lime_plaster', 'handwritten_menu', 'award_1984', 'old_almanac', 'bare_bulb_pendant'],
];

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function cliOptions(args) {
  let mode = 'seed';
  let concurrency = 3;
  let validate = false;
  let resetOverrides = false;
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--mode': mode = args[++i]; break;
      case '--concurrency': concurrency = Number(args[++i]); break;
      case '--validate': validate = true; break;
      case '--reset-overrides': resetOverrides = true; break;
      default: throw new Error('未知参数 ' + args[i]);
    }
  }
  requireValid(['seed', 'live'].includes(mode), '--mode 必须为 seed 或 live');
  requireValid(Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 8, '--concurrency 必须为 1–8 的整数');
  return { mode, concurrency, validate, resetOverrides };
}

export async function runCli(moduleUrl, action) {
  if (!process.argv[1] || pathToFileURL(path.resolve(process.argv[1])).href !== moduleUrl) return;
  try {
    await action(cliOptions(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

export async function pool(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  let failure;
  const workers = Array.from({ length: Math.min(items.length, limit) }, async () => {
    while (!failure && next < items.length) {
      const i = next++;
      try {
        results[i] = await task(items[i], i);
      } catch (error) {
        failure ??= error;
      }
    }
  });
  await Promise.all(workers);
  if (failure) throw failure;
  return results;
}

export async function geminiCache(command, args, { ext, inputHashes = [], decode }) {
  const binary = process.env.GEMINI_API_BIN || 'gemini-api';
  const key = sha256(JSON.stringify({ cacheVersion: 1, binary, command, args, inputHashes }));
  const filename = path.join(cacheFolder, command, key + '.' + ext);
  const relativePath = path.relative(ROOT, filename).split(path.sep).join('/');
  try {
    return { path: relativePath, value: decode(await readFile(filename)) };
  } catch (error) {
    if (error.code && error.code !== 'ENOENT') throw error;
  }

  const staging = path.join(path.dirname(filename), randomUUID() + '.' + ext);
  try {
    await mkdir(path.dirname(filename), { recursive: true });
    const { stdout } = await exec(binary, [command, ...args, ...(ext === 'png' ? ['--out', staging] : [])], {
      cwd: ROOT, encoding: 'buffer', timeout: 5 * 60_000, maxBuffer: 8 * 1024 * 1024,
    });
    const bytes = ext === 'png' ? await readFile(staging) : stdout;
    const value = decode(bytes);
    await writeAtomic(filename, bytes);
    return { path: relativePath, value };
  } catch (error) {
    const details = error.stderr?.toString().trim() || error.code || error.message;
    throw new Error('gemini-api ' + command + ' [' + key.slice(0, 10) + ']: ' + details, { cause: error });
  } finally {
    await rm(staging, { force: true });
  }
}

function seedSightings() {
  return [...assetProfiles.values()].map(({ id, zone, cropBox }) => ({
    assetId: id, zone, evidence: cropBox ? 'photo' : 'context', confidence: cropBox ? .92 : .35,
    sourceRef: { image: REFERENCE, cropBox: cropBox ?? zones[zone].cropBox },
  }));
}

function validateSightings(observations, zone) {
  requireValid(Array.isArray(observations), '观察结果必须是数组');
  for (const entry of observations) {
    requireValid(isObject(entry) && assetProfiles.has(entry.assetId) && Object.hasOwn(zones, entry.zone) &&
      (!zone || entry.zone === zone) && ['photo', 'context', 'gemini'].includes(entry.evidence) &&
      Number.isFinite(entry.confidence) && entry.confidence >= 0 && entry.confidence <= 1,
    '观察资产、区域或置信度无效');
    validateSourceRef(entry.sourceRef);
    requireValid(entry.sourceRef.image === REFERENCE, '观察结果必须指向老街参考图');
  }
  return observations;
}

export function validateObservations(document) {
  requireValid(isObject(document) && document.version === '1.0.0' && ['seed', 'live'].includes(document.mode) &&
    document.reference?.image === REFERENCE && /^[a-f0-9]{64}$/.test(document.reference.sha256) &&
    Array.isArray(document.coOccurrences), '观察清单格式无效');
  validateSightings(document.observations);
  const ids = new Set(document.observations.map(({ assetId }) => assetId));
  for (const relation of document.coOccurrences) {
    requireValid(isObject(relation) && Object.hasOwn(zones, relation.zone) &&
      ['photo', 'context', 'gemini'].includes(relation.evidence) &&
      Array.isArray(relation.assetIds) && relation.assetIds.length >= 2 &&
      new Set(relation.assetIds).size === relation.assetIds.length && relation.assetIds.every((id) => ids.has(id)),
    '观察共现关系无效');
  }
  return document;
}

export async function extract({ mode = 'seed', concurrency = 3 } = {}) {
  const bytes = await readFile(photo);
  requireValid(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff, '老街参考图必须是 JPEG');
  const photoHash = sha256(bytes);
  const observations = seedSightings();
  const coOccurrences = clusters.map(([zone, ...assetIds]) => ({
    zone, assetIds, evidence: assetIds.every((id) => assetProfiles.get(id).cropBox) ? 'photo' : 'context',
  }));

  if (mode === 'live') {
    const live = await pool(Object.entries(zones), concurrency, async ([zone, region]) => {
      const candidates = [...assetProfiles.values()].filter((asset) => asset.zone === zone);
      const names = candidates.map((asset) => asset.id + ': ' + asset.name).join(', ');
      const prompt = [
        '检查提供的福德湾老街照片。区域：' + region.description + '；全图归一化区域 ' + JSON.stringify(region.cropBox) + '。',
        '在该区域内只标记以下确实可见的物品：' + names + '。',
        '返回 JSON 数组，每项含 assetId, cropBox [x,y,w,h]（相对全图，0 到 1）, confidence（0 到 1）。看不见返回 []。',
        '不要推断遮挡物体，不要附加说明。',
      ].join('\n');
      const { value } = await geminiCache('analyze', ['--model', 'gemini-4-hydrogen', '--input', 'public/' + REFERENCE, prompt], {
        ext: 'json', inputHashes: [photoHash],
        decode(bytes) {
          const raw = JSON.parse(bytes.toString().trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
          requireValid(Array.isArray(raw), 'Gemini 观察结果必须是数组');
          const candidateIds = new Set(candidates.map(({ id }) => id));
          const sightings = raw.map((row) => {
            requireValid(isObject(row) && candidateIds.has(row.assetId), 'Gemini 返回了未请求的观察资产');
            return {
              assetId: row.assetId, confidence: row.confidence, zone, evidence: 'gemini',
              sourceRef: { image: REFERENCE, cropBox: row.cropBox },
            };
          });
          return validateSightings(sightings, zone);
        },
      });
      return { zone, sightings: value };
    });
    for (const { zone, sightings } of live) {
      observations.push(...sightings);
      const assetIds = [...new Set(sightings.map(({ assetId }) => assetId))].sort();
      if (assetIds.length > 1) coOccurrences.push({ zone, evidence: 'gemini', assetIds });
    }
  }

  const document = validateObservations({
    version: '1.0.0', mode, reference: { image: REFERENCE, sha256: photoHash }, observations, coOccurrences,
  });
  await writeJson(OBSERVATIONS, document);
  console.log('01 提取：' + observations.length + ' 条观察，' + coOccurrences.length + ' 组共现（' + mode + '）');
  return document;
}

await runCli(import.meta.url, extract);
