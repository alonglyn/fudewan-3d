# 苍南矾山·福德湾 3D 实景漫游（Fudewan 3D）

浙江省温州市苍南县矾山镇福德湾古村（WGS-84: `27.3387°N, 120.4011°E`）Web 3D 实景漫游与场景编辑项目，集成真实高程地形 GTA 第三人称漫游（含可交互肉燕铺微场景与资产管线）及 Colab 3DGS 高斯泼溅实景重建。

## 在线预览

- **Cloud Run（asia-east1 东亚节点，推荐）**：https://fudewan-3d-579835012581.asia-east1.run.app
- **GitHub Pages**：https://alonglyn.github.io/fudewan-3d/

## 团队成员快速开始

需要 Node.js `>= 20`：

```bash
git clone https://github.com/alonglyn/fudewan-3d.git
cd fudewan-3d
npm ci
npm run dev
```

启动后访问 `http://127.0.0.1:5173`。

常用命令：

```bash
npm test                 # 运行资产管线与布局校验测试
npm run build            # 构建生产静态包至 dist/
npm run preview          # 本地预览 dist/ 构建结果
npm run pipeline:run     # 运行完整素材生成与预制件求解管线
npm run pipeline:validate # 校验目录、世界与预制件 Schema
```

## 项目目录结构

- `src/`：前端核心逻辑（`main.js`、`schemeA.js` 3DGS 漫游器、`schemeB.js` 真实地形 GTA 漫游与 `src/schemeB/` 场景/编辑器模块）
- `public/gis/`：福德湾 3×3 真实高程 DEM（AWS Terrarium Z15）与 3×3 卫星图瓦片（Esri Z16）
- `public/splats/`：Colab L4 训练导出的 3DGS 实景（`fudewan_aerial_village.splat` 与 `manifest.json`）
- `public/assets/` & `public/scenes/`：像素风资产图集、材质贴图、世界配置（`world_fudewan.json`）与预制件布局
- `pipeline/`：场景资产提取、编译、归一化质检与预制件求解脚本及配方（`recipes/`、`blueprints/`）
- `tests/`：Node 原生测试套件（`tests/pipeline.test.mjs`）
- `colab/`：Colab GPU 3DGS 重建与 `Hunyuan3D-2` 单图生 3D Notebook（`fudewan_3dgs_and_ai3d.ipynb`）
- `Dockerfile` & `nginx.conf`：Cloud Run 生产容器与 Gzip/缓存配置

## 部署到 Cloud Run

```bash
npm run build
gcloud run deploy fudewan-3d \
  --source . \
  --region asia-east1 \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 256Mi \
  --cpu 1 \
  --max-instances 5
```

## 团队协作规范

1. 从 `main` 拉取功能分支：`git checkout -b feat/<your-feature>`
2. 提交前在本地确认检查全部通过：`npm test && npm run build`
3. 推送分支并在 GitHub 发起 Pull Request（CI 会自动运行 `npm ci`、`npm test` 与 `npm run build`）
4. 请勿提交 `.env`、`node_modules/` 或 `dist/` 等构建/本地配置文件
