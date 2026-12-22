# 星愿来信 · 新对话交接摘要（截至 v1.2.1）

> 用途：这份对话已经过两次上下文压缩。**新开对话时，请先读这份文件**，再按需读 [README.md](README.md)、[docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。  
> 最后更新：2026-12-22（Asia/Shanghai）。本文件不替代 QA 记录；数字与部署状态均来自本轮实际运行。

## 1. 一眼现状

| 项目 | 现状 |
| --- | --- |
| 工作区 | `E:\圣诞树 3D 可交互版本`（Windows 11，PowerShell） |
| 远端 / 分支 | `git@github.com:1212-AJX/starlit-letters.git` · `main`（working tree 干净，与 `origin/main` 同步） |
| 当前版本 | **1.2.1**（`package.json` / `package-lock.json`） |
| 当前 HEAD | `4a5710c`（docs：公网 63/63 验收与 v1.2.1 文档）；功能提交 `8bfdbda`（fix：捏合放大照片）；更早 `4d860bb` / `9f77433`（v1.2）、`6d189c9` / `3188ca5`（v1.1） |
| 线上地址 | **https://1212-ajx.github.io/starlit-letters/** （GitHub Pages；刚核对线上 `package.json` 为 `1.2.1`） |
| 最新验收 | **Node 101/101，Chrome QA 63/63（本机）+ 63/63（公网）**；0 运行时/console/WebGL 错误；0 第三方请求；公网 headless rAF **221.5 fps**（本机 217.5 fps） |
| 临时进程 | 本地 4173 已在交付前关闭；没有运行中的本地服务 |
| 技能 | 交付时已关闭 `threejs` 组 10 个子技能；常驻仅 `frontend-design` + `impeccable`（按用户偏好） |
| 公网 QA 原始结果 | [docs/qa-report.json](docs/qa-report.json)（公网运行，63 passed / 0 failed，url 为线上地址） |
| 旧版录屏 | [docs/media/demo.mp4](docs/media/demo.mp4) 仍是 **v1.0** 旧录屏，**没有重录/剪辑新宣传视频** |

## 2. 可直接粘贴给新对话的开场提示

```text
请先阅读工作区根目录的 HANDOFF.md，以及 README.md、docs/QA.md、docs/DESIGN.md、THIRD_PARTY_NOTICES.md。
项目是《星愿来信》v1.2.1，已上线在 https://1212-ajx.github.io/starlit-letters/，main 分支工作树干净。
先盘点可用 skills / 插件 / 工具，再说明你对新需求的理解、准备改哪些文件、怎么验证，等我明确同意后再动文件。
如果需要智能体团队或临时启用额外 skill 组，请先说明分工和原因并征得我本次任务的同意；我用电脑怕卡顿，浏览器自动化和本地服务要串行、低并发、用完关闭。
我的新需求是：<在这里写下一轮要改什么>
```

## 3. 项目是什么

《星愿来信 / Starlit Letters》是一份可亲手完成的冬夜 3D 贺卡网页：一棵由 52,000 颗 GPU 粒子、深翡翠针叶、四股暖金灯带、玻璃球/红心/蝴蝶结、真实礼盒与拍立得照片组成的珠宝冷杉。点按钮或张开手掌，树散成暖金彩色星海，再聚回树上。第一次打开有 8.4 秒「流星 → 霜晶星盘 → 螺旋光带 → 树顶绽放 → 树与 UI」入场。可上传自己的照片、写愿望星、播放原创合成音乐、导出两版高清明信片与 10 秒星动短片。

**纯静态前端**：无打包器、无框架运行时、无服务端；ES modules 直接跑。Three.js r170、MediaPipe WASM + 手势模型、字体都在 `vendor/` / `fonts/` / `models/`，**运行时零外链、零遥测、零外部请求**。所有视觉均为程序化生成（Canvas2D / WebGL shader）或用户本机照片。

## 4. 版本演进（避免重复劳动）

### v1.0 / v1.1（历史完成）
- v1.0：工程起点与基础照片树、星河、愿望星、原创配乐、明信片与短片导出。
- v1.1：**珠宝冷杉**配色与四股灯带；1,700 星芒/光斑；28 清漆玻璃球 / 12 立体爱心 / 8 缎面蝴蝶结（实例化）；**8.4s 霜晶入场**（`js/entrance.js`）；相机空间远景流星池（`js/meteor-field.js`）；金环照片星泡；One Euro + 迟滞状态机（22 项单测）与 MediaPipe 跟踪。v1.1 当时的 51 项本机与公网 QA 全过（历史记录）。

### v1.2（2026-12-21，一次大改）
1. **Canvas2D 手绘冬夜长卷 + 动态极光**：`js/valley-sky.js` → `paintValleyBackdrop(canvas,{quality,seed})`、`createAuroraOverlay({THREE,camera,quality,seed})`。长卷成为 `scene.background`；动态极光叠加层。横屏雪线约 y=.70，竖屏雪线约 y=.60。
2. **小鹿与暖窗木屋**：`js/winter-fauna.js`，横屏 4 鹿 + 3 屋（右侧雪原/林线），竖屏 2 鹿 + 1 屋；Canvas2D 低帧率重画、镜头 offset 反投影、galaxy 淡出、reduced 定格。
3. **永久香槟金缎带**：`js/gift-ribbon.js`，3.4 圈真实 3D 带面（520/360/220 段）、缎面 shader、莓红滚边、霜蓝星雪刺绣、径向法线正背面隐藏；intro 显现、mix 碎裂成金尘可逆。`tests/ribbon.test.mjs` 16 项。
4. **四花型烟花**：`js/sky-fireworks.js`，金柳 / 翡翠菊 / 冰蓝蒲公英 / 莓紫星尘；自动 3.5–6.5s，左右空域，偶有双发；`launchAt(x,y)` 手放（合法区：左 x .06–.295 y .135–.50，右 x .68–.94 y .135–.77；吸附/拒绝界面/池满）。1 draw call、2,892 实例、固定池。
5. **星海雪花与五角星**：`js/star-snowfall.js`，星海稳定后 6 大六角雪花 + 5 金五角星（桌面；compact 5+4；竖屏 2+2），散开瞬间 `triggerBurst` 132 粒雪晶/星屑流；2 draw call。
6. **8 颗互动星屑**（`js/app.js` + `css/extras.css`）：月银/雾蓝/烟粉/杏桃/琥珀/翡翠/鸢尾/莓果；DOM `<button>` 星屑，点按或拖到树上按高度染色，最多 8 层，shader `aHeight` 高斯色带叠加，localStorage `xw-stardust-v2`；「恢复原本星光」按钮；手机 8 颗在边缘、40px 触控区；星海/焦点照片/弹窗/导出/无界面模式隐藏。
7. 手放烟花点击空白夜空（树态且非树区域）；新背景、新层已接入质量档、入场、导出、手机布局。三条独立 UI 修复：手机星屑引导 toast 改到顶部安全位置（不压标题/面板）、hint 12px/68% 白、面板打开时隐藏 toast。

v1.2 最终：60/60 QA、84/84 Node，`visual-auditor-v3` 快速只读审片 **PASS**（`artifacts/independent-review-v3.md`，本地产物）。

### v1.2.1（2026-12-22，本轮刚完成：捏合放大照片修复）
**用户反馈**：能捏住树上的照片，但捏住后照片不放大，只有轻微抬起/跟手。  
**根因**：我们 v1.1/v1.2 自己写的 `heldPhoto` 路径在 `onHands` 里只把照片挪到手掌投影位置（原深度），`heldK = 0.13` 只放大 13%，从未调用 `focusPhoto`；页面图例却写着“捏合放大”。  
**参考核对**：上游 MIT 工程 `yzh888/starlit-memories`（`9c7af3edca88`）的 `js/app.js` 在稳定 pinch 时 `grabAt → focusPhoto(best)`，所以视频里是“捏住→放大到眼前，松手→回树”。陈小皮 `night-v5` 源码只含星屑/聚散手势，没有照片捏合放大（照片只是分享信静态图）。
**修复内容**：
- 新增纯状态机 `js/gesture-focus.js`（`pinch-state-dev`，无 DOM/Three 依赖）：
  - 导出 `createPinchFocusState()` → `{active:false, owned:null, claimed:false}`；`stepPinchFocus(state,{gesture,focused,candidate,canAcquire})` → `{state, open, close}`；还有只读 `PINCH_FOCUS_IDLE`。**photo token 是对象引用，用 `!== null` 判断，不要整体 JSON 序列化 `pinchFocus`（owned 有循环引用）**。
  - 语义：只有 `gesture === "pinch"` 算捏合；一次 pinch 会话只 open 一次；开始前已有焦点（鼠标打开）→ 不抢、不关；按住期间用户关闭或切换到别的照片后，同一次 pinch 不重开也不误关新照片；释放时只在 `focused === owned` 时 close；搜索态每帧可重试；`canAcquire=false`（导出/影片/弹窗/入场前）可等待；除 pinch 外所有手势/手丢失/空输入都结束会话。
  - `tests/gesture-focus.test.mjs` **17 项**，累计 Node **101** 项。
- `js/app.js` 接入：
  - 删除 `state.heldPhoto / heldTarget`、`releaseHeld / grabAt / updateHeldTarget`、`heldK`、Photo.offset、`tmpV2`/`ZERO` 旧路径。
  - `onHands`：pinch 时在捏合锚点附近选最近照片（半径 `Math.max(72, Math.min(128, innerWidth * 0.12))` px），调用**现有 `focusPhoto(best)`** → 与点击照片相同的放大聚焦视图、`photo-dock`、暂停自动环绕。释放/手丢失/关摄像头/转 fist/open 时 `stepPinchFocus` 决定是否关闭。状态栏改为「捏合 · 放大一张照片 / 对准一张照片 / 捏住了 · 欣赏照片，松开回树上」。
  - 保留握拳聚树、张开散星河、张开手掌转视角；已有鼠标打开的照片不被抢/关。
  - debug (`?debug=1`) 新增 `__starlit.simulateHands(handsArray)`、getter `__starlit.pinchFocus`、`__starlit.handGesture`。`onHands` 已在本轮被真实 Chrome 的调试钩子/假摄像头生命周期走过；**未改 `js/hands.js` 和 `js/gesture-core.js` 识别核心**。
- 文案：`index.html` 与 `js/i18n.js` 的中英手势图例、摄像头状态文字、README 已同步为“放大到眼前，松开放回”。
- QA（`gesture-qa-dev`，`scripts/qa.mjs` 在桌面段 Escape 拍照后插入 3 条）：
  1. `pinching a photo lifts it up close (>2× its tree size) with the photo dock open` — 实测 **2.68×**、focus=.971、photo-open、dock 可见、状态机 owned/claimed；
  2. `releasing the pinch settles the photo back onto the tree and ends pinch focus` — focus=.077、倍率 1.03×、状态归零；
  3. `a pinch held through a manual close does not re-open until it is released and pinched again` — 按住中 `focusPhoto(null)` 后同 pinch 不重开，松手再 pinch 可重新打开；最终全部复位。
- 截图：[docs/media/gesture-pinch-desktop.png](docs/media/gesture-pinch-desktop.png)（来源 `artifacts/screenshots/04b-gesture-pinch-1440.png`）。
- 状态：本机 63/63、公网 63/63、Node 101/101、本机 headless 217.5 fps、公网 221.5 fps。版本 `1.2.1`，提交 `8bfdbda`（code）→ `4a5710c`（docs）；本文件为随后新增的交接文档提交。

## 5. 架构与文件地图

| 路径 | 作用 / 需要记住的接口 |
| --- | --- |
| `index.html` | 静态入口、语义结构、原创 SVG 图标、加载信封场景、设置面板、无障碍标签。修改 UI 文字/结构看这里。 |
| `css/style.css` / `css/ui.css` / `css/extras.css` | 墨夜蓝「冬夜来信」视觉系统、桌面工坊/手机 sheet、动态模态/星屑/toast 等。星屑样式和 `.toast--high` 在 extras.css 末尾。 |
| `js/app.js` | **总控，约 185 KB**：Three 场景、52k 粒子/星芒 shader、照片 Photo 类与 `focusPhoto/closePhoto/nearestPhotoAt`、`updatePhotos`、`onHands` 中的捏合手势适配、`renderFrame`、`applyQuality`、`refreshBackdrop`、`setMode`、入场时间线 `INTRO_TIMELINE`、导出流程、`__starlit` 调试面。改任何交互先读这个文件相关函数。 |
| `js/gesture-focus.js` | v1.2.1 新增纯状态机（见上）。 |
| `js/gesture-core.js` / `js/hands.js` | One Euro 滤波 + 掌宽归一化特征 + 迟滞/保持/冷却；pinch 阈值 enter .32 / exit .42，张开度 enter 1.52 / exit 1.38；MediaPipe HandLandmarker 本地推理+骨架预览。**本轮未改**。 |
| `js/valley-sky.js` | 静态手绘长卷 + 动态极光。导出 `paintValleyBackdrop`、`createAuroraOverlay`（返回 `mesh/update/setQuality/dispose`）。**无 Three import 的绘画部分与 shader 部分同文件**。 |
| `js/winter-fauna.js` | 相机空间鹿/屋；`createWinterFauna` → `group,update,setQuality,dispose`；依赖 `camera.fov/aspect/zoom/view offset`。 |
| `js/gift-ribbon.js` | 3D 缎带；`createGiftRibbon({THREE,tree,quality,seed})` → `group,update(time,{intro,mix,beat,dim}),setQuality,dispose`。`intro` 由根映射为 `(introElapsed-5.75)/2.0`；金色材质/遮挡参数见文件头 JSDoc。 |
| `js/sky-fireworks.js` | 四花型烟花；`createSkyFireworks` → `group,update(dt,time,{tree,galaxy,enabled,reduced,dim}),launchAt,setQuality,reset,dispose, activeCount, spawnedTotal`。debug `?skipintro=1&debug=1` 下 `skyFireworks.activeCount` 可用于 QA。 |
| `js/star-snowfall.js` | 星海徽记+散开星雪流；`createStarSnowfall` → `group,update(dt,time,{mix,dim,reduced}),triggerBurst,setQuality,reset,dispose, activeCount`。根传平滑 `m`；`triggerBurst` 在 mode 变为 galaxy 时调用。 |
| `js/entrance.js` | 8.4 秒霜晶入场 VFX；`ENTRANCE` 时间常量；`createEntranceFx` → `group,update(elapsed),reset,dispose`。 |
| `js/ornament-kit.js` | 实例化玻璃球/爱心/蝴蝶结；`createOrnamentKit({THREE,tree,seed,quality})` → `group,update({time,beat,mix,intro}),setQuality,dispose`。 |
| `js/meteor-field.js` | 相机空间流星池；`createMeteorField` → `group,update,spawn,reset,dispose,activeCount`。 |
| `js/music.js` | 原创 50 秒《冬夜来信》五声部 WebAudio 合成 + SFX + 本地音乐；需要用户手势启动。 |
| `js/store.js` | IndexedDB 照片仓库（数据库名 `starlit-letters`）。 |
| `js/demo-gallery.js` | 10 张 Canvas2D 原创示例拍立得（无外部图片）。 |
| `js/i18n.js` | 中英文字典与 `applyI18n`；修改可见文案要同步 `index.html` 初始文本（如有）与中英文。 |
| `scripts/qa.mjs` | 63 项真实 Chrome 端到端 QA（含 pinch 3 项、星屑、手放烟花、入场、手机、摄像头假流生命周期等）。用 `QA_URL` 环境变量切换本地/公网。 |
| `scripts/serve.mjs` | 零依赖本地静态服务器；`PORT=4173 node scripts/serve.mjs`。 |
| `tests/*.test.mjs` | Node 原生测试：gesture-core 22、music 20、meteor-field 26、ribbon 16、gesture-focus 17 = **101**。 |
| `docs/` | `QA.md`（最新验收）、`qa-report.json`（最终公网报告）、`DESIGN.md`（设计/原创边界）、`media/`（README 图）、`game-progress.md`（旧草稿，已过时，以 HANDOFF/README/QA 为准）。体积很小的 `artifacts/` 不进 Git。 |

**持久化 / 关键状态**：照片在 IndexedDB `starlit-letters`；标题/副标题/收件人/愿望/音量/画质/自动环绕/星屑入色等 localStorage；键名含 `xw-quality`、`xw-volume`、`xw-autorotate`、`xw-stardust-v2`、`sm-lang`（`xw-intro-seen` 与 `xw-stardust-hint` 是 sessionStorage）。`state.focused` 是当前放大的照片（点击或手势都走 `focusPhoto`）；`state.mode` = tree/galaxy；`state.mix` 原始 0..1，`m = smoothstep(mix)` 给粒子/光效。照片单独在 `photoScene` 后绘（复用渲染器，clearDepth 后 `renderer.render(photoScene,camera)`），不会被 bloom 洗白。

**模块挂载关系（根已接入，不要重复 add）**：
- `scene`：`particles`、`sparkles`、`ornamentKit.group`、`entranceFx.group`、`giftRibbon.group`、`auroraOverlay.mesh`、`farStars`、`snowGroup` 等。`scene.add(camera)` 已做。
- `camera` 子级：`meteorField.group`、`winterFauna.group`、`skyFireworks.group`、`starSnowfall.group`。所以相机旋转/缩放时这些远层保持屏幕构图。
- `updatePhotos` 的聚焦放大：`p.focus` 指数趋近，`focusPos` = 相机前 6.1 单位，`focusH = min(visH*.64, visH*.8*camera.aspect/p.aspect)`；`baseH` 随 hover 轻微增加。所以直接复用 `focusPhoto` 自动获得放大、照片信息条、暂停自动环绕；v1.2.1 实测 2.68×。

**`?debug=1` 的 `window.__starlit` 可用钩子**：`state, photos, wishes, setMode, exportPostcard, renderer, scene, camera, bloom, music, wishStars, tracker, particles, sparkles, ornamentKit, entranceFx, meteorField, auroraOverlay, winterFauna, giftRibbon, skyFireworks, starSnowfall, stardustDrops, stardustView, particleUniforms, addStardustDrop, quickAddStardust, resetStardust, treeDropInfoAt, INTRO_TIMELINE, skipIntroNow, replayIntro, focusPhoto, openWishDialog, simulateHands(handsArray), pinchFocus (state), handGesture`。`simulateHands` 直接调用真实 `onHands`，hand 格式 `{gesture:"pinch"|"none"|"open"|"fist", x, y, pinchX, pinchY, ...}`，坐标为 0..1 视口归一化。`pinchFocus.owned` 是 Photo 对象引用；只在页面内比较/布尔化，别把它返回并 JSON 序列化（循环引用）。

## 6. 测试、运行、发布流程

### 本地运行 / 检查
```powershell
# 工作区: E:\圣诞树 3D 可交互版本
npm install          # 仅 QA 需要 playwright-core；运行时不需要安装
npm run check        # node --check 全部 16 个 JS 模块
npm test             # Node 测试 101 项
$env:PORT=4173; node scripts/serve.mjs   # 终端 A 后台保持，或 IDE Run Configuration 跑 scripts/serve.mjs
node scripts/qa.mjs                      # 终端 B：真实系统 Chrome headless，约 2 分钟；写 artifacts/screenshots、artifacts/deliverables、artifacts/qa-report.json
```
- 本机测试环境：Windows 11、Node v26.15.0、Chrome 159、NVIDIA RTX 4060 Laptop 8GB（ANGLE D3D11）、ffmpeg/ffprobe 在 `E:\ffmpeg\bin`。QA 脚本使用 `chromium.launch({channel:"chrome", headless:true, args:["--use-angle=d3d11","--enable-gpu","--ignore-gpu-blocklist"]})`。
- `scripts/qa.mjs` 依赖系统 Chrome；使用 `QA_URL=https://1212-ajx.github.io/starlit-letters/ node scripts/qa.mjs` 可在**不启本地服务器**的情况下对公网跑同一套 63 项。
- QA 需要本地服务器时请只用一个后台作业；**测试后关掉**、确认端口 4173 空闲。不要同时开多个 headless Chrome / 多个服务器（用户对整机卡顿很敏感）。
- 本地/公网 QA 会重写 `artifacts/`（被 .gitignore 忽略）；把**最终公网**的 `artifacts/qa-report.json` 拷贝为 `docs/qa-report.json`。`docs/media/` 下最终图片/JPG 是手动/脚本挑选并 JPG 转码的展示文件，更新后记得提交并跑本地链接检查。

### 发布到 GitHub Pages
1. 改代码/测试/文档；`npm run check && npm test`。
2. 起本地服务 + `node scripts/qa.mjs`，直到全绿；看 `artifacts/screenshots`、必要时修测试阈值/实现。**不要为了让测试通过而弱化真实行为断言**（v1.2.1 只是把浮点舍入边界 `focus` 从 `<.08` 改为 `<=.08`，以及等待 `focus>.93` 让取整稳定——属测试健壮性）。
3. `git add -A; git commit -m "<type>(<scope>): ..."; git push origin main`。不要强推；如 stderr 把 Git 进度显示为红色只是 PowerShell 原生命令 stderr，不代表失败，确认输出里有 `main -> main` 并以 `git rev-parse HEAD` 为准。
4. GitHub Pages 自动构建（workflow `pages build and deployment`，约 30–60 秒）。在本机网络下用代理查 Actions API：
   ```powershell
   curl.exe -s -x http://127.0.0.1:17890 "https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8"
   ```
   找 `head_sha` 为最新提交的 run，等 `status=completed, conclusion=success`。如果代理不可用，改用当前环境可用网络/网页查 GitHub Actions。也可以在浏览器直接打开线上 URL 确认 `package.json` 版本和交互。
5. 对公网跑 `QA_URL=https://1212-ajx.github.io/starlit-letters/ node scripts/qa.mjs`；更新 `docs/QA.md`、README、`docs/qa-report.json`、截图等；commit/push docs；等 Pages 再次 `success`；用 `curl` 检查 `package.json`、`docs/qa-report.json`、新模块 URL 返回 200。
6. 清理：停本地服务/后台 job；若本轮启用了 `threejs` 等 hotplug 技能组，执行 `node 'C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs' off threejs` 并确认输出 disabled 列表；确认 `git status --short` 为空；需要时把 goal 标记 complete。

### 技能与团队（用户偏好）
- **常驻技能**：`frontend-design` + `impeccable`。3D 网页任务可按需启用 `threejs` 组：`node 'C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs' on threejs`（10 个子技能）；本轮实际加载使用了 `threejs-gameplay-systems`、`threejs-debug-profiler`、`threejs-qa-release`。**交付前 `off threejs` 并汇报**（已确认当前为关闭状态）。每次任务开始先声明准备启用的 skill / 临时组。
- **多智能体**：用户对复杂任务一般会授权团队协作，但**必须在当前任务中先说明理由/分工并征得明确同意**后才能启 subagent；每个 teammate 要有互不重叠的写入范围、明确交付/验收；根负责最终集成与验证，并在结束前等 teammate 完成。
- 本轮 v1.2.1 用过：`pinch-state-dev`（`js/gesture-focus.js` + `tests/gesture-focus.test.mjs`，已完成）、`gesture-qa-dev`（只改 `scripts/qa.mjs` 加 pinch 回归，已完成）；更早 v1.2 的 teammates：`valley-sky-dev`、`fauna-dev`、`ribbon-dev`、`fireworks-dev`、`starsnow-dev`；`visual-auditor-v3` 做过只读终审。旧会话中的 agent 名字不能在新会话直接调用，新会话需要重新建立团队任务。
- 用户技能/审美偏好：喜欢高质量审美、追求“比参考更漂亮”，不喜欢简陋；回答用中文，重要链接给绝对路径；希望进度/ETA 简洁明确。遇到设计 hook（impeccable）告警：审查真问题；我们已对 `index.html` 的 `radial-halo` 做了局部 `ignore-value`（加载信封 SVG 的 `<radialGradient id="ldHalo">` 是插画内暖光，不是页面背景光晕；配置在本地被忽略的 `.impeccable/config.json`）。
- **操作许可**：用户偏好改动文件/看板前先说明理解、改法与验证，等其明确同意再操作。若用户说“开始修改/按这个改”，即可执行；大改仍建议先列简短计划。

## 7. 已知限制与仍待探索

- **真实手部未实采**：自动 QA 的 pinch 通过 `__starlit.simulateHands` 调用真实 `onHands`，并用假摄像头验证 tracker 生命周期，不包含真人手部画面；MediaPipe 的阈值/光线/角度/摄像头帧率仍可能影响识别。如果用户实测仍有问题，优先让他强刷（Ctrl+F5，确认 1.2.1）、在光线足处让手正对镜头，把拇指尖/食指尖靠近（归一化距离约 <0.32 掌宽）；再考虑调 `gesture-core.js` 的 `pinchEnter/pinchExit`、`pinchMinOpennessEnter/Exit`，或加更宽松/更渐进的手势采集，但改识别阈值要补 `tests/gesture-core.test.mjs` 回归并说明。
- pinch 放大是**一次性打开聚焦视图**（与参考一致），不是“手指张开越大照片越大”的连续缩放。若未来用户要求连续缩放，是另一套设计（需要把 pinch 张合比例映射到缩放/位移，且与已释放、轻捏阈值解耦）。
- 自动验证覆盖 1440×900 桌面和 390×844 手机；**360 宽没有新断言**。Firefox/Safari/iOS 未逐一人工验收；WebM 回退由 `MediaRecorder.isTypeSupported` 检查，主验是 Chrome 159 的 MP4（H.264+AAC）。
- 手绘远景/鹿屋是固定屏幕构图的 2.5D 舞台（相机旋转时远景不做世界视差）；这是有意的混合渲染取舍。木屋为参考项目没有的原创补全。
- 高画质 headless 约 190–224 fps（RTX 4060）；4K/低端集显/后台标签会掉帧；自动降档只先降像素比，可手动切均衡/省电或减弱动效。手绘长卷在 resize/画质切换时会重绘约 0.23–0.35s（短暂掉帧）。
- 没有服务端、账号、云同步、公开留言墙；私人内容只在用户浏览器（IndexedDB/localStorage），导出通过 PNG/MP4。
- 旧 `docs/media/demo.mp4` 是 v1.0 录屏，不能作为 v1.2.1 当前视觉证据；README 已说明。v1.2.1 版媒体与抽帧在 `docs/media/`。
- 参考项目原作者的“同意参考/使用”是用户在对话中转述的；已记在 `THIRD_PARTY_NOTICES.md`，未独立取得书面许可文件。上游 MIT 项目许可与原作者版权保留；继续开发不要移除归属或声称原作者背书。陈小皮 `night-v5` 的代码/图片/视频不应直接复制；若需要再看，本机临时路径可能是 `%TEMP%\chen-tree-src\Tree\dist\night-v5\`（可能随清理/重启消失；重新下载前注意用户“不擅自下载视频”的偏好）。上游项目参考可通过 `https://raw.githubusercontent.com/yzh888/starlit-memories/9c7af3edca88/...` 读取（MIT），本机此前用代理 `127.0.0.1:17890`；仅作参考。
- 参考里有而本项目**未引入**的功能：可选树顶星 4 种、星海长按拖星光、参考的额外分享信/来信流程等；当前作品保留自己的愿望星/主星/OrbitControls/照片系统。若新需求是这些，属于新功能，先评估与现有交互的冲突。
- `docs/game-progress.md` 是较早草稿，可能和现状不一致；以 `HANDOFF.md`、`README.md`、`docs/QA.md`、代码为准。

## 8. 常用入口速查

- 线上：https://1212-ajx.github.io/starlit-letters/
- 最新 QA 摘要：[docs/QA.md](docs/QA.md) · 公网原始报告：[docs/qa-report.json](docs/qa-report.json) · 功能/运行说明：[README.md](README.md) · 设计与原创边界：[docs/DESIGN.md](docs/DESIGN.md) · 第三方与授权：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- 本轮关键截图：[手势捏合放大](docs/media/gesture-pinch-desktop.png) · [极光雪谷 hero](docs/media/hero-desktop.png) · [星海与雪花五角星](docs/media/galaxy-desktop.png) · [手动放烟花](docs/media/firework-desktop.png) · [星屑入树](docs/media/stardust-desktop.png) · [入场六幕](docs/media/intro-film-sheet.jpg) · [手机主视觉](docs/media/hero-mobile.png) · [最新明信片横版](docs/media/postcard-landscape.jpg) · [竖版](docs/media/postcard-portrait.jpg)
- 本地工作产物（通常不进 Git；新环境可能没有）：`artifacts/screenshots/`（QA 实拍，含 `04b-gesture-pinch-1440.png`）、`artifacts/deliverables/`（两版 PNG 明信片、两版 MP4 短片与 contact sheets）、`artifacts/tune/`（根调试脚本：`test-pinch.mjs`、`capture-clean-hero.mjs`、`tune.mjs`、`intro.mjs` 等）、`artifacts/independent-review-v3.md`。这些缺失不影响源码；可由 QA 重新生成（但 `artifacts/tune/` 是根私人脚本，不入库）。
- 复现命令在 §6；不要忘记 QA 后 `docs/qa-report.json` 要取最终公网版，而不是本地报告。

---

**交接完成时的状态一句话**：v1.2.1 的捏合放大照片已按参考行为修复并上线，视觉/功能/手势/导出全部回归通过（本机与公网 63/63、Node 101/101），仓库干净、本地服务关闭、`threejs` 技能组关闭，可以放心在这个工作区开启下一轮修改。
