# Third-party notices · 第三方组件与来源

《星愿来信 / Starlit Letters》是在 MIT 开源项目 **Starlit Memories** 基础上重写与扩展的原创作物。以下列出实际随仓库分发或作为实现依据的第三方组件。完整 MIT 许可文本见仓库根目录 [LICENSE](LICENSE)。

## 1. 工程起点与改写关系

| 项目 | 版本 / 提交 | 许可 | 在本项目中的关系 |
| --- | --- | --- | --- |
| [yzh888/starlit-memories](https://github.com/yzh888/starlit-memories) | `9c7af3edca88` (2026-12-12) | MIT，Copyright (c) 2026 yzh888 | 工程起点。保留 / 改编了本地 vendor 资源组织方式、IndexedDB 照片仓库思路、GPU 顶点混合的基础方向、Web Audio 与 MediaRecorder 的基本路线。树形生成、着色器、界面与文案、示例画、愿望星、相册管理、手势滤波与状态机、原创配乐与 SFX、高清明信片与星动短片导出、QA 体系为本项目重写／新增。 |

原始许可文本保留于 [LICENSE](LICENSE)，并在同一许可下补充了本项目新增部分的版权行。上游名称与原作者版权未被移除。

> v1.2.1 手势修复说明：v1.1/v1.2 曾把手势 pinch 改成自己实现的“跟手小抬起”；v1.2.1 恢复参考上游 MIT 工程 `js/app.js` 中 `pinch → grabAt → focusPhoto(best)` 的**行为思路**（放大到眼前、松手放回），代码以本项目的纯状态机 `js/gesture-focus.js` 与既有 `focusPhoto` 重新实现；这是对上游 MIT 代码行为的回归修复，不新增第三方资产或许可义务。

### 公开思路参考（未复制其代码或素材）

- [2766792840/christmas-tree-gesture](https://github.com/2766792840/christmas-tree-gesture)（MIT）：其 `app/docs/GESTURE.md` 中关于 One Euro、迟滞、候选保持、冷却与断手复位的思路，启发了 [js/gesture-core.js](js/gesture-core.js) 的独立实现与测试。
- [Timo8848/gesture-Christmas_tree-3d_with_photo](https://github.com/Timo8848/gesture-Christmas_tree-3d_with_photo)（MIT）：掌宽归一化的手势特征设计给了团队校验参考；没有复制其文件。
- [Zhouua/MerryChristmas](https://github.com/Zhouua/MerryChristmas)、[zebo101/christmas-tree](https://github.com/zebo101/christmas-tree)、[moleculemmeng020425/christmas-tree](https://github.com/moleculemmeng020425/christmas-tree) 及参考抖音视频：只用于理解「照片树 + 手势 + 保存」这一用户期待的产品体验；未复制其代码、图片、字体或音乐。

### v1.2 视觉与交互参考：作者授权记录

- **参考作品**：《点亮属于你的圣诞树》/ Brief Codex 制作手册，作者 **陈小皮是陈小皮吖**。公开手册 <https://trippreview2026.xyz/tree/>，可玩页面 <https://trippreview2026.xyz/tree/play/>；作者在抖音分享了同名视频与源码包 `Christmas-Tree.zip`。
- **授权情况**：2026-12-21，用户在本对话中告知：已向作者询问，作者同意我们可以使用/参考源码。本仓库依此用户确认记录来源，未独立取得另附的书面许可文件。感谢原作者的分享与许可。
- **借鉴范围**：我们阅读了其提示词与 `night-v5` 的 `art.js`、`deer.js`、`horizon.js`、`skyfire.js`、`starlight.js`、`cosmos.js` 等文件，借鉴了「静态手绘远景 + 动态光点」「多花型烟花」「鹿的若隐若现」「彩带落定后散成星火」「拖星屑入树分层染色」等**设计思路与产品结构**。本项目 v1.2 的代码与图形仍由我们按自己的 Three.js + Canvas2D 架构重新创作，不直接复制其矢量路径、图片、演示视频、字体或音乐；如后续增补直接改编的代码片段，将在对应源文件与本节注明。
- 该授权不表示原作者对本项目背书或参与制作；原作者仍保留其作品的全部权利。

## 2. 随站点分发的运行时库与资产

| 组件 | 路径 | 版本 | 许可 / 作者 |
| --- | --- | --- | --- |
| Three.js 与 examples/jsm postprocessing、OrbitControls 等 | `vendor/three/` | **r170** | MIT，Copyright © 2010-2024 three.js authors；许可全文见 `vendor/three/LICENSE` |
| MediaPipe Tasks Vision runtime（`vision_bundle.mjs`、WASM） | `vendor/mediapipe/` | 由上游随仓分发 | Apache License 2.0，Google LLC（<https://github.com/google-ai-edge/mediapipe>） |
| MediaPipe Hand Landmarker 模型（`hand_landmarker.task`） | `models/hand_landmarker.task` | 由上游随仓分发 | Apache License 2.0，Google LLC；模型卡见 MediaPipe 文档 |
| Great Vibes | `fonts/` | 上游随仓字体 | SIL Open Font License 1.1，Copyright © TypeSETit |
| Cormorant Garamond（含斜体） | `fonts/` | 上游随仓字体 | SIL Open Font License 1.1，Copyright © Christian Thalmann / Catharsis Fonts |
| esbuild（仅开发构建工具，不进入日常站点；用于生成 `js/gift-runtime.bundle.js`） | `package.json` devDependencies；npm 安装 | `^0.28.2` | MIT，Copyright © 2020 Evan Wallace；许可随 npm 包分发。生成的礼物运行时头部保留 Three.js/MediaPipe 许可声明 |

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
- v1.2 新增（在本项目内原创实现）：`js/valley-sky.js` 的 Canvas2D 冬夜长卷与动态极光帘；`js/winter-fauna.js` 的原创小鹿与暖窗木屋；`js/gift-ribbon.js` 的永久香槟金刺绣缎带；`js/sky-fireworks.js` 的四花型烟花；`js/star-snowfall.js` 的雪晶／五角星徽记与散开星雪流；`js/app.js` 的 8 颗可点按/拖拽的互动星屑与分层染色 shader。
- v1.4 新增（本项目原创）：`js/gift-export.js` 的纯本地自包含 HTML 打包器与数据转义/内联字体/映射实现；`js/gift-entry.js` 离线礼物入口；`js/film-showcase.js` 的短片逐张照片时间线、姿态与 Canvas2D 纸卡排版；对应 gift-export/film-showcase 测试。用户上传的本地音乐仅在用户主动导出且该曲为当前曲时写入其私人 HTML 文件，不进入仓库、不上传服务端。
- v1.5 新增（本项目原创）：`js/gesture-swipe.js` 的捏住期间手腕横向滑动纯状态机与31项测试；`index.html #i-hand-pinch` 按用户实拍 OK 手势重新绘制的原创线描图标。用户照片只作姿势参考，未作为位图、纹理或代码素材进入仓库。参考抖音视频仅用于观看手势交互行为，未下载/复用其代码、图像或音频。
- v1.6 新增（本项目原创）：`js/gesture-core.js` 的 OK-aware 支援三指几何特征与捏住滞回/专用时序，`js/gesture-swipe.js` v2 的手腕轨迹/速度状态机，`js/app.js` 本地手势诊断，以及对应手势测试与截图。方案研究参考 Google MediaPipe 官方文档与公开 GitHub 项目思路，但未复制/嵌入新的第三方代码、模型或素材，仍使用原 MediaPipe Tasks/WASM 与模型；无新增依赖。

## 4. 许可提示

- 本项目按 MIT 许可发布；第三方组件保留各自许可，见上表。
- 用户上传的照片、用户创作的文字、愿望仅保存在该用户设备中，不在本仓库中；本仓库不主张对这些用户内容拥有权利。
- 如果需要再分发本项目，请保留本文件、根目录 `LICENSE` 与 `vendor/three/LICENSE`。

## 5. v1.3 视觉参考说明（用户提供的公开视频）

2026-12-22，用户提供四段抖音视频作为新一轮形态参考，并在方案确认后授权开发。它们仅作为**设计研究与讨论**，不是代码或素材来源：

- **Annnu_**《可算做出來了！！！》`https://v.douyin.com/ZPh-KBtBPRk/`：观察了细光环→密集星尘环→金色螺旋引树长成→余辉的底座节奏与明暗层次。
- **看见我就催我创作**《手势交互的粒子圣诞树，需要自取》`https://v.douyin.com/UTC7pCp9628/`（图文第一幅）：观察了冬日雪景里金色线框/灯珠小鹿与红丝带的气质；第二幅是实拍手势演示，未用作素材。曾尝试参考其中提灯/挂灯造型的两盏 Canvas 灯饰已在 v1.3.1 完全移除。
- **i go！no morning say。**《那是我让圣诞老人 捎去的想念》`https://v.douyin.com/10nUMOm_2XA/`：观察了纸雕感层叠雪丘、森林小屋暖窗、极光与沿雪径的灯线；未采用其中的信封版式、文字、卡片人物或界面。
- **小肥和小宝vlog**《程序员的浪漫，藏在最后一行代码里》`https://v.douyin.com/eXlEChe8-Yg/`：观察了层叠羽状枝裙的饱满轮廓与“粒子从底部醒来、也属于同一片星尘”的形态；未复制其代码、湖面画面、配字或视频。

本仓库 v1.3.1 的 `fir-boughs.js`、`star-altar.js`、重绘的 `winter-fauna.js` 与 `valley-sky.js` 全部为原创程序化实现；没有下载、重分发或嵌入以上视频/音频/截图/源码，也没有新增第三方位图、模型、字体或音频资产。v1.3.0 短暂加入的 `winter-lanterns.js` 及单测因视觉反馈已删除，不在当前分发内容中。上述作者未被声称参与制作或为项目背书。原始视频版权归各自作者所有。
