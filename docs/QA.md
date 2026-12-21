# 验收记录 · QA

- 日期：2026-12-22（Asia/Shanghai；v1.2.1 手势修复）
- 机器：Windows 11，NVIDIA RTX 4060 Laptop 8 GB，Chrome 159（系统安装版，通过 Playwright Core 驱动）
- 被测版本：**v1.2.1「手绘极光冬夜 × Three.js 珠宝树 · 捏合放大照片」**
- 线上地址：<https://1212-AJX.github.io/starlit-letters/>

## 1. 自动验收结果（v1.2.1，本机）

| 检查 | 结果 |
| --- | --- |
| `npm run check`（全部 16 个 JS 模块语法） | 通过 |
| `npm test`（Node 原生测试） | **101 / 101**：手势 One Euro + 迟滞 22，原创配乐与音效 20，流星轨迹／生命周期 26，彩带数学/工厂 16，v1.2.1 捏合聚焦状态机 17 |
| `node scripts/qa.mjs`（真实 Chrome 端到端，本机） | **63 / 63**，0 运行时错误，0 WebGL shader 报错，0 第三方请求；0 失败 |
| 同一套 QA 在 GitHub Pages 公网地址直接复跑 | **63 / 63**，0 失败/0 运行时或 console 错误，0 第三方请求；公网 headless rAF **221.5 fps**；详见 §1.1 |
| 高画质主场景（1440×900，RTX 4060 ANGLE D3D11） | 未锁帧 headless Chrome rAF 实测 **217.5 fps**（v1.2.1 本机；加入手绘长卷、动态极光与全部新层后；前台真实浏览器由刷新率限制） |
| 主画面资产 | 52,000 主粒子 + 1,700 星芒 + 28 玻璃球／12 爱心／8 蝴蝶结（均衡 27,000/800/18-8-5，低 12,500/360/10-4-2）+ 8 流星池 + 8 星屑 + 4 鹿／3 木屋（高）+ 520 段缎带 + 6 花位烟花池 + 6 雪花／5 星徽记 |
| 混合架构 | 手绘长卷 `scene.background` + 动态极光片元平面；aurora 在 scene、fauna/fireworks/starSnow 在 camera、ribbon 在 scene，五个新层与相机/场景挂载均通过校验 |
| 互动星屑 | 8 个真实按钮在 1440×900 全部可见、都在视口内、与品牌/标题/顶栏/倒计时/底栏 0 相交；390×844 亦 8/8 在视口内且 0 压界面；星海态/照片聚焦/弹窗/无界面/导出时隐藏 |
| 星屑点击与拖拽 | 点击「烟粉」→第 1 层 y=.480，约 0.46 s 后强度 .431 写入 shader 第 1 个槽位，localStorage `[{rose,.48}]`，设置按钮文字变为 `恢复原本星光 · 1/8`；把「雾蓝」拖到树上 x=720,y=340 → 第 2 层精确落在 y≈.678325，0.7 s 后强度 .641，拖拽光环正确隐藏、pointerCapture 释放；保存 `[{rose,.48},{mist,.678}]` |
| 星屑恢复与清理 | 真实点开设置 → 点击「恢复原本星光」→ `stardustDrops=0`、8 个 uniform 强度全部 0、保存记录 `[]`、按钮 disabled；关闭面板后星屑重新可见 |
| 手放烟花 | 真实 `page.mouse.click(396,153)`（左空域）→ `spawnedTotal` 2→3、`activeCount=3`；此前 2 朵为自动烟花。烟花合法空域左右两块、吸附/拒绝/池满与 `elementFromPoint` 拒绝界面均在模块自检中测过 |
| 四花型与自动节拍 | 金柳 112–152、翡翠菊 112–152、冰蓝蒲公英 112–152、莓紫星尘 112–152 主星火（高/均衡/低为 112–152 / 96–128 / 80–98）；自动 3.5–6.5 s，偶尔双发；1 个 draw call、2,892 实例、固定缓冲、零逐帧分配；模块 20 分钟 harness 72,000 updates / 1,470 次 launchAt 无 NaN、并发 ≤6；真实截图见下 |
| 星海散开与聚回 | 点击「散成星河」420 ms 后 `starSnowfall.activeCount=132`、`stardustHidden=true`；星河稳定：10 张照片金环透明 .894、挂饰隐藏、流星 active≥1；中途折返后回树 2.05 s：金环全灭、实体挂饰恢复、mix=0、星屑层重新可见 |
| 首访入场（新雪谷） | 0.95 s：流星阶段 UI 隐藏、跳过按钮可用、树未出现、照片 0；7.57 s：标题/工具栏/10 张照片已经淡入；完成：intro=1、sessionSeen=1、class=skip、0 报错；五阶段新截图 `15-intro-comet/sigil/spiral/crown/reveal-1440.png` |
| 入场控制 | 「跳过开场」即时回到完整界面；Esc 亦可跳过；设置里的重播真实按钮实测重新进入开场（0.95 s 时 intro≈.113）；同会话重进自动跳过；全程 0 报错 |
| 手机 390×844 | 无横向溢出；六键工具栏、设置底部 sheet（top 207 / bottom 764）、许愿弹窗、导出弹窗、跳过按钮都在视口内；8 颗星屑全部在屏幕内且不压 UI；首屏保留全部 10 张拍立得；手机 8.4 s 入场与跳过正常 |
| 原有功能回归 | 上传 → 改手写说明 → 刷新恢复 → 单张删除 → IndexedDB 行数 0 → 示例恢复；空愿望校验/提交/重读/持久化；播放/暂停音乐；改画质（所有新模块 setQuality）无报错；自动环绕；两版明信片、两版星动短片下载；全部通过 |
| **v1.2.1 捏合放大照片** | 用与真实 MediaPipe 后处理共用的 `onHands` 入口 `__starlit.simulateHands` 驱动：捏合锚点对准「松间一盏灯」中心 → 触发 `focusPhoto` 聚焦、`state.focused===p`、`focus=.971`、照片高度放大 **2.68×**、`photo-open` 与 `#photoDock` 展开、状态机 `active/owned/claimed=true`；截图 [04b-gesture-pinch-1440.png](media/gesture-pinch-desktop.png) |
| **v1.2.1 松开与无残留** | `simulateHands([])` 模拟手离开画面 → `focused===null`、`focus=0.08`（舍入）、倍率回到 **1.03×**、`photo-open` 移除、dock 隐藏、`pinchFocus.active=false`、无运行时错误 |
| **v1.2.1 会话锁** | 再捏合同一张 → 聚焦后按住不动，用 `focusPhoto(null)` 模拟按 Esc/收好（此时 `focusBefore=.931`、仍 active/owned/claimed）→ 仍持续发送同一 pinch 250ms 不重开；松手 `active=false`；重新 pinch 可再次打开；收尾 `focused=null`、倍率 1.03×、光标/底栏/模态/面板/导出状态均复位，error 计数不变 |
| 摄像头 | 假摄像头：本地 MediaPipe 模型加载、640×480 预览、按钮状态、关闭后释放轨道；全程无异常（v1.2.1 只改 app 层 `onHands` 的动作与新增纯状态机，未改 `hands.js` / `gesture-core.js` 识别核心） |
| 运行时资源 | 字体、Three.js、MediaPipe WASM、手势模型、全部 Canvas2D 绘画与 shader 本地生成；0 外部请求；无新增图片/视频/音频/字体资产 |

自动脚本在同一个真实 Chrome 中实际走完：安装并检查图层 → FPS → 首屏截图 → 点击空旷夜空验证手放烟花 → 点按/拖拽星屑并验证 shader 槽位与 localStorage → 打开设置点击「恢复原本星光」→ 树 → 星海（核对 132 粒星雪流/星屑隐藏/金环/挂饰）→ 强制远景流星 → 中途折返 → 回树 → 拍立得/翻页/Esc → **模拟捏合放大 / 松手收回 / 按住手动收好后不重开 / 重新捏合** → 愿望 → 上传/改说明/刷新/删除 → 音画/配乐/画质/自动环绕 → 两版明信片 → 两版短片 → 手机页与新截图 → 独立上下文首访入场/跳过/重播/重访 → 第二条带假摄像头 Chrome 验手势生命周期。

截图、导出物与中间图在 `artifacts/`（不进入 Git 仓库）：`artifacts/screenshots/01…17`、`04b-gesture-pinch-1440.png`、`15-intro-*`、`artifacts/deliverables/`；本机完整结果为 `artifacts/qa-report.json`，随仓库的 [qa-report.json](qa-report.json) 是最终公网运行结果。

### 1.1 公网部署复验

- **v1.2.1（2026-12-22 00:12，Asia/Shanghai）**：提交 `8bfdbda` 的 GitHub Pages 构建 `completed / success`。以 `QA_URL=https://1212-ajx.github.io/starlit-letters/ node scripts/qa.mjs` 对公网地址直接运行同一套 **63 项**测试：**63 / 63 通过**，0 失败，`errors` / `mobileErrors` / `introErrors` / `camErrors` 均为 0，0 第三方网络请求；公网 headless Chrome rAF **221.5 fps**（RTX 4060 ANGLE D3D11）。
  - 新增三条手势回归在公网同样通过：捏合放大 **2.68×**（`focus=.971`、照片聚焦与信息条打开）；松手后 `focus=.077`、倍率回 **1.03×**、手势状态归零；按住期间手动收好后同 pinch 不重开、松手再捏可重新打开。公网两版明信片 5,243,049 / 3,383,660 B；两版星动短片 **9.943 s / 9.940 s**，均 H.264 + AAC。
  - 本文件附带的 [qa-report.json](qa-report.json) 即这次公网运行的原始结果；截图与下载物在 `artifacts/`（本地工作产物）。
- **v1.2（历史）（2026-12-21 23:20）**：提交 `9f77433` 的 GitHub Pages 构建成功；同一套当时的 60 项测试在公网 **60 / 60** 通过、0 错误、0 第三方请求；公网 headless Chrome rAF 222.9 fps。v1.2.1 的 63 项 QA 保留全部 60 项旧检查并全部通过。

## 2. 媒体实测（v1.2.1 最终导出）

用本机 FFmpeg 探测器读取真实下载文件，不按体积猜测：

| 产物 | 尺寸 / 时长 / 帧率 | 编解码与音轨 |
| --- | --- | --- |
| 明信片 · 横版 | 2400 × 1500 PNG · **5,243,049 B（约 5.24 MB）** | sRGB PNG |
| 明信片 · 竖版 | 1350 × 1688 PNG · **3,383,660 B（约 3.38 MB）** | sRGB PNG |
| 星动短片 · 横版 | 1920 × 1080 · **9.943 s** · 约 29.17 fps | H.264 + AAC、48 kHz 立体声、约 11.0 Mbps |
| 星动短片 · 竖版 | 1080 × 1920 · **9.940 s** · 约 30.14 fps | H.264 + AAC、48 kHz 立体声、约 11.1 Mbps |
| v1.0 演示录屏（旧版；本轮按要求未重录/未剪辑新宣传视频） | 1920 × 1080 · 42.8 s · 25 fps | H.264 + AAC 立体声，约 −18 LUFS、−3 dBTP |

- 新版横/竖星动短片抽帧：[docs/media/starfilm-landscape-sheet.jpg](media/starfilm-landscape-sheet.jpg)、[starfilm-portrait-sheet.jpg](media/starfilm-portrait-sheet.jpg)，均为本次 QA 下载文件的真实 ffmpeg 抽帧。
- 新明信片：[postcard-landscape.jpg](media/postcard-landscape.jpg)、[postcard-portrait.jpg](media/postcard-portrait.jpg)（PNG 原文件在 `artifacts/deliverables/`；这里的 JPG 用高画质重编码用于 README 展示）。
- 横版与竖版均为导出时按目标纵横比重绘手绘长卷：横版 2400×1500 保持 16:10 的雪线与右侧鹿群；竖版 1350×1688 用竖屏构图（雪线约 60%），避免把桌面背景硬拉变形。
- 短片首段 2.2 s 左右的真实帧内可见金柳/星尘烟花与鹿群；4.4 s 左右的星河段大雪花与五角星、照片金环、极光同时在场。由镜头记录，不是剪辑插入。
- `docs/media/demo.mp4` 仍是 v1.0 的旧操作录屏；v1.2.1 的视觉请以最终截图、抽帧或在线页面为准。

## 3. 团队分工与视觉验收

本轮由用户明确授权的 5 个并行模块 teammate + 根代理完成；所有写入范围互不重叠，根负责最终集成与回归：

| 负责人 | 交付 |
| --- | --- |
| valley-sky-dev | `js/valley-sky.js`：Canvas2D 冬夜长卷 + 动态极光；39/39 自检；预览 [valley-preview.jpg](media/valley-preview.jpg) |
| fauna-dev | `js/winter-fauna.js`：原创小鹿与暖窗木屋，随相机/纵横比/镜头 offset 反投影；预览 [fauna-preview.jpg](media/fauna-preview.jpg) |
| ribbon-dev | `js/gift-ribbon.js` + `tests/ribbon.test.mjs`：3.4 圈缎带、正背面遮挡、碎裂金尘；预览 [ribbon-preview.jpg](media/ribbon-preview.jpg) |
| fireworks-dev | `js/sky-fireworks.js`：四花型烟花，单 draw call、固定池、自动 + 手放；预览 [fireworks-preview.jpg](media/fireworks-preview.jpg) |
| starsnow-dev | `js/star-snowfall.js`：6 雪花 + 5 星徽记、132 粒散开星雪流；预览 [starsnow-preview.jpg](media/starsnow-preview.jpg) |
| lead（根） | app.js/CSS/index/i18n 集成；互动星屑按钮 + shader 着色 + localStorage + 设置恢复；手放烟花点击；质量/导出/入场适配；QA 与文档 |

- 各模块均有真实浏览器实拍预览与静态/合约自检；根接入后 `npm run check`、`npm test` 全部通过；v1.2 的 60 项真实 Chrome QA + v1.2.1 的 3 项手势回归共 **63 项**全部通过。
- 本轮另请 `visual-auditor-v3` 做了只读快速审片，报告在 `artifacts/independent-review-v3.md`（本地工作产物）。结论与处理见 §3.1。
- 根实际调色/调整过的地方：降低动态极光叠层亮度（valley-sky-dev 完成，-16%）；小鹿整体 alpha 降低 12–18% 并修复最右裁切；缎带加深金泽并提高滚边/刺绣可读性；星海徽记把右下大雪花上移、降亮 16%；星屑移动端坐标内收以适配 40px 触控区。以上均有真实截图复核。

### 3.1 独立审片结论

独立的只读审片 `visual-auditor-v3`（未参与实现、不跑浏览器）看了最终 QA 静帧、clean hero、短片抽帧与两版明信片，结论 **PASS，无阻断问题，可交付**（完整报告：本地 `artifacts/independent-review-v3.md`）。它提出 3 个非阻断微修，本轮处理：

1. **390 首访态引导 toast 会与标题/工坊文字重叠**：根新增 `toast(message, "high")` 变体，星屑相关的引导/入色/恢复/满层提示在手机上改到上方空域（最终 `top: calc(var(--safe-top) + 122px)`、`width:min(288px, calc(100vw - 36px))`、`bottom:auto`，正好避开顶部两枚星屑与顶栏图标）；同时打开设置面板时立即收起任何 toast。标题、副标题与工坊说明不再被遮。
2. **桌面顶部 hint 略淡**：`.hint` 从 11.5px / 50% 白改为 **12px / 68% 白**，阴影加深、`max-width` 620px；仍低于主标题一个层级。重拍 clean hero 确认极光亮带上的可读性。此改动仅 CSS，无布局溢出。
3. **星海核心偏热（可选）**：审片实测中心 200×180 均值 170/255、9.8% 像素 ≥235、**0% ≥250**，说明没有硬切白；为保留“星核发光”的观感，本轮不改 bloom/核心亮度。介意眩光的用户可切「均衡」档，或使用「减弱动效」。

审片认可的真实优点：hero 主次稳（标题在左下深蓝区、小鹿木屋在暗雪原、香槟金彩带来引视到树顶）；星海 6 雪花 + 5 星都在外围安全区、不压照片与标题；四花型烟花可辨、手放爆点避开树与标题；从开场四幕到两版明信片的叙事成片，旧竖版问候语与跳过按钮问题保持修好。审片覆盖上限：新图只有 390×844，没有 360 宽新图，故不对 360 作外推（CSS 为流式 + 星屑在 760px 以下走边缘布局，但 360 不是本轮实测断言）。

### 3.2 v1.2.1 捏合放大照片修复

- **用户反馈**：v1.2 能捏住树上的照片，但捏住后不会像参考视频那样放大；多次尝试仍然只是轻微提起。**根因**：`js/app.js` 的 v1.1/v1.2 手势分支把 pinch 接到了自写的 `heldPhoto` 旧路径——`grabAt()` 只记下最近照片，`updateHeldTarget()` 把照片挪到手掌的投影位置但保留原深度，`updatePhotos()` 的 `heldK=0.13` 只增加 13% 大小，从未设置 `state.focused` / `p.focus`；而页面图例写的是“捏合放大”，与实现不符。
- **参考核对**：上游 MIT 工程 `yzh888/starlit-memories`（提交 `9c7af3edca88`）的 `js/app.js` 里，稳定 pinch 后 `grabAt(cx, cy)` 找到最近照片会调用 `focusPhoto(best)`，由 `updatePhotos()` 将位置插值到镜头前 `focusPos`、高度插值到 `focusH`，松手时 `focusPhoto(null)`；其 `hands.js` 用拇指/食指距离 <0.32 且张开度 >1.15 判 pinch。这是视频里“捏住→放大、松手→回树”的来源；陈小皮 `night-v5` 的手势只控制星屑/聚散，没有照片捏合放大，其照片是分享信静态图。
- **实现（只改 app 层手势动作与文案，不动识别核心）**：新增纯状态机 `js/gesture-focus.js`（`pinch-state-dev`，无 DOM/Three 依赖；17 项 Node 单测）管理捏合会话；`app.js` 的 `onHands` 在 pinch 时对锚点附近最近照片调用**与点击相同的 `focusPhoto()`**，由现有 `p.focus` 完成聚焦与放大；正常松手、手丢失、摄像头关闭或切换为握拳/张开时由状态机决定是否关闭（仅当当前聚焦的仍是这次手势拥有的照片）；按住期间手动关掉或换了别的照片，同一次捏合不会重开、也不会误关用户新打开的照片。旧 `heldPhoto/heldTarget/updateHeldTarget/heldK` 路径已全部删除。捏合抓取半径从旧 110px/12% 放宽为 `max(72, min(128, 12vw))` px。
- **文案与其他**：`camStatus` 改为「捏合 · 放大一张照片 / 对准一张照片 / 捏住了 · 欣赏照片，松开回树上」；中英文图例与 README 已同步；`README`、`docs/DESIGN.md`、`THIRD_PARTY_NOTICES.md` 记录上游行为回归来源；版本号 `1.2.1`。
- **真实浏览器验证**：`gesture-qa-dev` 扩展的 3 条 QA 检查（与原有 60 条并肩通过）通过调试钩子 `__starlit.simulateHands()`（直接调用真实 `onHands` 的同一入口）：照片放大 **2.68×**、聚焦与 `photoDock` 打开、状态机 owned/claimed；`simulateHands([])` 后倍率回到 **1.03×**、`photo-open` 移除、状态机复位；捏合按住中 `focusPhoto(null)` 后同一 pinch 不再打开，松手再捏可重新打开。手工探针实测 2.27× / 回位 1.00× 亦一致。新截图 [gesture-pinch-desktop.png](media/gesture-pinch-desktop.png)。
- **测试**：`tests/gesture-focus.test.mjs` 17/17；现有 84 项加新增 17 = **101/101**；本机真实 Chrome QA **63/63**，部署后在 GitHub Pages 公网复跑同样 **63/63**（0 错误，221.5 fps）；`node --check` 全部 16 个 JS 模块通过。

## 4. 历史回归（保持有效）

- v1.1 的 51/51 本地与公网回归、v1.2 的 60 项 QA 与 v1.2.1 的 63 项 QA 已覆盖原有功能；v1.0/v1.1 的 6 个评审问题（连续导出含音轨、竖版照片越框、星河压标题、工具栏残影、导出标题孤字、手机可改标题提示）在 v1.2.1 最终回归中仍通过。
- v1.1 的独立评审 3 项非阻断修复（手机提示胶囊、竖版明信片问候语上移、跳过胶囊不盖倒计时）继续有效；v1.2 的竖版明信片/短片已验证问候语与标题不压树身亮饰。

## 5. 尚未覆盖 / 诚实限制

- **真人手部识别未实采**：手势核心 22 项合成轨迹测试、假摄像头生命周期、捏合聚焦状态机 17 项单测与 3 项真实浏览器模拟抓手通过；v1.2.1 未改 `hands.js` / `gesture-core.js` 的识别核心。真实手型、光线、角度与摄像头帧率仍可能影响 pinch 稳定度；若你的手掌捏合一直识别不到，可在光线充足处让手正对镜头，把拇指尖与食指尖靠近到约半个掌心宽以内。自动验收中的“捏合放大”走与真实手势相同的 `onHands` 处理入口，但未采集真人手部视频。
- **浏览器覆盖**：本机 Chrome 159 实测 MP4 导出；WebM 回退由 `MediaRecorder.isTypeSupported` 检查，Firefox/Safari/iOS 未逐一验收，仍可导出 PNG 明信片。
- **手绘远景 + 相机**：长卷与相机空间的鹿/屋是固定屏幕构图（相机旋转时远景不产生世界视差，树与前景照常绕转）。这是有意的 2.5D 舞台选择；极远山、银河与雪线在极端超宽/折叠屏比例未逐一人工审美调校。
- **小鹿/木屋**：横屏 4 鹿 + 3 屋，竖屏 3 个极小演员（2 鹿 + 1 屋）；是侧视站姿插画，不走路、不位移。竖屏 mini 鹿只有约 20–30px，高细节自然收敛为剪影。它们只避开现有 UI，不避让用户上传的新照片；若照片移到鹿的位置，会由 DOM/树的层级自然遮挡。
- **星屑**：8 色最多 8 层；一层落点即一圈以该高度为中心的渐变，多个同色可按设计分散。拖到树外的弹回由 pointerup 不满足落点触发；若在拖拽中途 Alt-Tab/触屏中断，pointercancel 会清理状态而不入色。星屑只保存本机 localStorage，不随明信片/短片导出（导出画面会记录当前树色，但查看者不会带上你的入色记录）。
- **星屑键盘可达**：Tab 可到每个星屑按钮，Enter/Space 触发默认点按高度；精细“拖到任意高度”是鼠标/触屏操作，键盘用户只能使用各色默认高度。恢复按钮在设置抽屉内，需打开设置并滚动到体验偏好。
- **烟花**：自动只在树态与 `enabled` 时发；星海/聚回暂停。手放只接受左右两块合法空域（桌面上 y .135–.77 内的左右侧），点在画面正中/标题/工具栏/底栏不会生成——这是为避免抢夺交互与 UI 的设计边界。`prefers-reduced-motion` 下自动烟花停用，手放仍保留但粒子减少。
- **星海徽记**：桌面 11 枚（6 雪花 + 5 星）；0.82–1.45 宽高比自动用 5+4 compact 布局；竖屏 2+2。它们只有装饰性，不接收点击（DOM/照片层在其上）；移动端个别徽记可能与用户自传的更多照片相交，需用户自行减少照片或切画质（低画质会减量）。
- **性能**：本机 RTX 4060 无锁帧约 190–224 fps；4K/低端集显或后台标签会变慢，自动档先降像素比。高画质下新层共增加约数个低负载 draw call 与大块预分配缓冲；所有新层都按画质档减量。手绘长卷在 resize/画质切换时重绘约 0.23–0.35 s，此时可能有一次短暂掉帧，随后恢复。
- **星动短片/明信片中极光与烟花是录制瞬间状态**：由于它们是实时点阵/着色器动画，不同运行次数的截图/短片会看到不同花型与亮度瞬间，验收不依赖像素完全一致；所有输入/输出/安全区断言可重复。
- **没有服务端**：照片、标题、愿望、星屑入色只在本机；公网页面不会包含你的私人内容。
- **演示视频**：`docs/media/demo.mp4` 仍是 v1.0 旧录屏，未按本轮制作新宣传视频；`scripts/record-demo.mjs` 为旧版可选脚本，不保证适配新入场节奏。
- **独立审片**：本轮只有快速只读审片（见 §3.1），未做多轮视觉评审委员会或真人可用性测试。

## 6. 复现命令

```powershell
npm install
npm run check
npm test
npm start                         # 终端 A，保持运行
node scripts/qa.mjs               # 终端 B（约 2 分钟）
```

`scripts/qa.mjs` 使用系统 Chrome（`channel: "chrome"`）与 RTX 4060 D3D11 后端；没有 Chrome 时安装 Chrome，或按脚本注释改用 `msedge` 通道。脚本会在 `artifacts/` 写入截图、下载物与 `qa-report.json`，不会改产品文件。新入场的五阶段截图、手机入场、雪谷静帧、互动星屑/手放烟花和两版导出都可由该脚本重新生成（手绘背景含确定性随机种子）。

原始结果：[docs/qa-report.json](qa-report.json)。设计说明：[docs/DESIGN.md](DESIGN.md)。模块预览板在 [docs/media/](media/)；旧版评审在本地 `artifacts/independent-review.md` 与 `artifacts/independent-review-v2.md`。
