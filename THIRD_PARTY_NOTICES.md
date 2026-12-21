# Third-party notices · 第三方组件与来源

《星愿来信 / Starlit Letters》是在 MIT 开源项目 **Starlit Memories** 基础上重写与扩展的原创作物。以下列出实际随仓库分发或作为实现依据的第三方组件。完整 MIT 许可文本见仓库根目录 [LICENSE](LICENSE)。

## 1. 工程起点与改写关系

| 项目 | 版本 / 提交 | 许可 | 在本项目中的关系 |
| --- | --- | --- | --- |
| [yzh888/starlit-memories](https://github.com/yzh888/starlit-memories) | `9c7af3edca88` (2026-12-12) | MIT，Copyright (c) 2026 yzh888 | 工程起点。保留 / 改编了本地 vendor 资源组织方式、IndexedDB 照片仓库思路、GPU 顶点混合的基础方向、Web Audio 与 MediaRecorder 的基本路线。树形生成、着色器、界面与文案、示例画、愿望星、相册管理、手势滤波与状态机、原创配乐与 SFX、高清明信片与星动短片导出、QA 体系为本项目重写／新增。 |

原始许可文本保留于 [LICENSE](LICENSE)，并在同一许可下补充了本项目新增部分的版权行。上游名称与原作者版权未被移除。

### 公开思路参考（未复制其代码或素材）

- [2766792840/christmas-tree-gesture](https://github.com/2766792840/christmas-tree-gesture)（MIT）：其 `app/docs/GESTURE.md` 中关于 One Euro、迟滞、候选保持、冷却与断手复位的思路，启发了 [js/gesture-core.js](js/gesture-core.js) 的独立实现与测试。
- [Timo8848/gesture-Christmas_tree-3d_with_photo](https://github.com/Timo8848/gesture-Christmas_tree-3d_with_photo)（MIT）：掌宽归一化的手势特征设计给了团队校验参考；没有复制其文件。
- [Zhouua/MerryChristmas](https://github.com/Zhouua/MerryChristmas)、[zebo101/christmas-tree](https://github.com/zebo101/christmas-tree)、[moleculemmeng020425/christmas-tree](https://github.com/moleculemmeng020425/christmas-tree) 及参考抖音视频：只用于理解「照片树 + 手势 + 保存」这一用户期待的产品体验；未复制其代码、图片、字体或音乐。

## 2. 随站点分发的运行时库与资产

| 组件 | 路径 | 版本 | 许可 / 作者 |
| --- | --- | --- | --- |
| Three.js 与 examples/jsm postprocessing、OrbitControls 等 | `vendor/three/` | **r170** | MIT，Copyright © 2010-2024 three.js authors；许可全文见 `vendor/three/LICENSE` |
| MediaPipe Tasks Vision runtime（`vision_bundle.mjs`、WASM） | `vendor/mediapipe/` | 由上游随仓分发 | Apache License 2.0，Google LLC（<https://github.com/google-ai-edge/mediapipe>） |
| MediaPipe Hand Landmarker 模型（`hand_landmarker.task`） | `models/hand_landmarker.task` | 由上游随仓分发 | Apache License 2.0，Google LLC；模型卡见 MediaPipe 文档 |
| Great Vibes | `fonts/` | 上游随仓字体 | SIL Open Font License 1.1，Copyright © TypeSETit |
| Cormorant Garamond（含斜体） | `fonts/` | 上游随仓字体 | SIL Open Font License 1.1，Copyright © Christian Thalmann / Catharsis Fonts |

- 以上库和字体随站点本地分发，运行时不需要连接任何 CDN。
- Apache 2.0 全文：<https://www.apache.org/licenses/LICENSE-2.0>；SIL OFL 1.1 全文：<https://openfontlicense.org/open-font-license-official-text/>。
- 上游 Starlit Memories 的 README 同样记载了上述 Three.js、MediaPipe、字体许可与示例画均为程序绘制的声明。

## 3. 本项目原创内容

以下内容为本项目独立创作，未使用第三方付费素材或参考视频的素材：

- 界面版式、SVG 图标、品牌信封 / 火漆星、文案与最终「星愿来信 / STARLIT LETTERS」视觉系统（`index.html`、`css/*`）；
- 示例回忆 10 幅：`js/demo-gallery.js` 全部用 Canvas2D 程序绘制，无外链图、无字体依赖、无网络；
- 原创配乐《冬夜来信》与 14 个 SFX：`js/music.js` 全部通过 Web Audio 合成，无外部音频文件；不是《Jingle Bells》或参考视频配乐；
- 冷杉粒子几何 / 着色器、礼盒丝带、地面星轨、主星、愿望星；拍立得纸卡；手势状态机；明信片与短片的排版与自动化；所有测试与脚本。
- v1.1 新增（全部原创、无外部素材）：`js/entrance.js` 的流星／霜晶星盘／螺旋光带／树顶绽放程序化入场 VFX；`js/ornament-kit.js` 的实例化清漆玻璃球、立体爱心、缎面蝴蝶结与程序化光晕；`js/meteor-field.js` 的相机空间远景流星池；`js/app.js` 的冷杉绿／宝石色配色、四角星芒与光斑粒子层、金环照片星泡和散开冲击环。
- 用户提供的新参考仅用于理解“更复杂的珠宝树、暖金多彩星海、流星霜晶入场”的风格目标；没有下载或复制其中的视频、图片、音乐、字体、代码或专属符号。

## 4. 许可提示

- 本项目按 MIT 许可发布；第三方组件保留各自许可，见上表。
- 用户上传的照片、用户创作的文字、愿望仅保存在该用户设备中，不在本仓库中；本仓库不主张对这些用户内容拥有权利。
- 如果需要再分发本项目，请保留本文件、根目录 `LICENSE` 与 `vendor/three/LICENSE`。
