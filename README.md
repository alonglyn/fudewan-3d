# 苍南矾山·福德湾 双方案实景漫游原型台

本项目将 **浙江省温州市苍南县矾山镇福德湾古村**（WGS-84: `27.3387°N, 120.4011°E`）的两种零边际成本实景漫游方案集成在同一个本地 Web 3D 原型台中，无需任何付费 API Key，完全免费本地运行。

## 快速启动

```bash
cd /Users/alonlyn/Documents/gemini-studio/fudewan-prototypes
npm run dev
```

打开浏览器访问 `http://127.0.0.1:5173`。

## 两套方案说明

1. **方案 B（真实地形 + GTA 第三人称漫游）**
   - `public/gis/` 内已预下载福德湾 3×3 真实高程瓦片（AWS Terrarium Z15）与 3×3 高清卫星瓦片（Esri World Imagery Z16），覆盖 1.2km × 1.2km 鸡笼山实景地形。
   - 支持 **步行 / 小电驴 / 航拍无人机** 三种模式、`晨雾 / 晴午 / 矿山夕阳 / 老街夜景` 四种天气、GTA 左下角卫星雷达小地图、6 大地标一键传送与打卡导览。
   - 支持直接导入在 Colab 或本地生成的 `.glb / .gltf` 建筑模型放到场景中。
2. **方案 A（3DGS 高斯泼溅实景漫游 + Colab 流水线）**
   - 内置 3DGS `.ply` 演示场景（`public/splats/fudewan_demo.ply`），支持多区域 `.ply / .splat / .ksplat` 拖入切换与坐标系一键摆正（`正向 / COLMAP / Nerfstudio`）。
   - 配套 Colab GPU 笔记本：`colab/fudewan_3dgs_and_ai3d.ipynb`（内置 B站福德湾视频拉取、自动切镜打分、YOLOv8 去路人水印、COLMAP + `gsplat` 抗锯齿训练，以及 `Hunyuan3D-2` 单图生 `.glb` 资产工厂）。

## 后续迁移到 Unreal Engine 5（UE5）的路径

- **地形**：使用 `public/gis/dem_15_*.png` 合成 16-bit 高度图导入 UE5 Landscape（或直接装 **Cesium for Unreal** 定位到 `27.338733, 120.401120`）。
- **方案 A 实景**：将导出的 `.ply` 用 UE5 插件（如 PostShot / Luma / XScene 3DGS）拖入关卡，搭配 UE5 第三人称模板。
- **方案 B 模型**：将生成的福德湾 `.glb` 模型拖入 UE5 Content Browser，开启 Lumen 光照即可获得高画质体验。
