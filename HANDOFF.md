# 星愿来信 · 新对话交接（当前 v1.7.0「回忆题字」）

> 最后更新：2026-12-23 晚间（Asia/Shanghai）。这是**当前有效的精简交接**；详细历史与逐项证据在 [docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[README.md](README.md)，旧版 HANDOFF 全文可从 git 历史查看。新对话先读本文件即可开工，不必重新调研整个项目。

## 0. 给新对话的开场提示

> 先读项目根目录 `HANDOFF.md`，按里面的现状、约束和发布流程继续。当前 **v1.7.0「回忆题字」**已上线并公网验收：用户上传照片后可自己编辑标题和日期，不编辑就是方案 A 默认值。目前没有待办，等我的新问题；先诊断并说明方案，得到我明确同意再修改，不要自动重做或大改。

## 1. 一眼现状（事实，不是计划）

| 项目 | 当前值 |
| --- | --- |
| 本地仓库 | `E:\圣诞树 3D 可交互版本`（Windows 11 / PowerShell） |
| 远端 | `origin` = `git@github.com:1212-AJX/starlit-letters.git`，分支 `main` |
| 线上 | <https://1212-ajx.github.io/starlit-letters/>（GitHub Pages） |
| 版本 | **1.7.0**，`package.json` / `package-lock.json`；功能入口 `appVersion`、`GIFT_APP_VERSION`、build stub、gift-export 测试断言均为 1.7.0 |
| 最终产品代码提交 | **`b396973`** `feat(v1.7.0): make photo titles and dates editable and persist them separately` |
| 验收文档提交 | **`5d5b435`** `docs(v1.7.0): record editable photo title and date QA and refresh handoff`；其后仅一次交接小提交（记录最终部署证据，只改 HANDOFF） |
| 最新用户反馈 | 用户发现存入照片后无法按自己意愿修改照片下方标题/时间，要求上传后可编辑标题与日期、不编辑即默认，先要诊断方案；明确回复“**A 开始修改**”并授权启用 skill 与智能体协作。功能已实现、本机与公网均通过并上线。 |
| 最终测试 | `npm run check` **24 模块**通过；`npm run check:gift` 通过；**Node 314 / 314**；真实 Chrome **本机 111 / 111、公网 111 / 111**；六类 error 全空、第三方请求 0 |
| 性能 | v1.7 最终完整 QA 高画质 headless rAF：本机 **215.9 fps**、公网 **220.8 fps**（RTX4060 Laptop；参考值，不保证前台）。未改渲染/粒子/手势，未重跑独立分档 perf |
| Bundle | `js/gift-runtime.bundle.js` **1,620,388 B**，**36 模块**，external/dynamic imports 0，SHA256 `e4690279ae2abe3e8e3e32273740417e676fc7bba04ec59dc8f3f3fe41b3dde1`；公网下载与本机逐字节相等。由 `scripts/build-gift-runtime.mjs` 生成，不要手改 |
| 当前工作树 | 本次交接写入前干净；无本地服务、无运行中协作者（本次协作者 photo-meta-dev / impact-scout / reviewer 均已完成/冻结）；threejs 技能组未启用 |
| 最终报告 | [docs/qa-report.json](docs/qa-report.json) 为最终公网原件，generatedAt `2026-12-23T14:15:25.162Z` UTC，111/111，0 errors，SHA256 `c5ade439a7e9cdc5e466d50833a5d174d374e41444125188b5282ae7343a0eaf`（与 `artifacts/qa-report.json` 同） |
| 发布证据 | Pages workflow `pages build and deployment`：产品 run **51352552466** 对应 `b3969730a747c35b7899c3d5d8b85e5db73d4135`，completed/success；文档 run **51353947623** 对应 `5d5b435a4ce2c51eac19e5db166331bd0dc99379`，completed/success；公网 `docs/qa-report.json` 与仓内深比较相等（SHA256 `c5ade439...`）；公网 `package.json` 已确认 1.7.0 后跑公网 QA；本地 4173 端口空闲 |

## 2. 用户偏好与不可忘的约束

- 用户要**做得稳、认真、不着急**，重视真实完成和证据，不喜欢只说计划或夸大“修好了”。回答用中文。
- 用户常要求：**先找问题、给方案，他同意后才修改**。新问题是新的任务，不要因为上一轮授权过就默认可以改；复杂任务要用智能体团队时，每次在当前任务获得明确同意后再开（本次已获同意：photo-meta-dev、impact-scout、reviewer）。
- 用户对卡顿敏感：浏览器自动化、本地服务器、多个实例不要乱并发。一个本地 Server、QA 串行、及时清理后台任务；报告可用 `job_output`/`job_list` 查看。本次发布时先停本地 server、确认 4173 空闲后才跑公网 QA。
- 常驻技能 `frontend-design`、`impeccable`；本轮已加载并遵循（并跑了 impeccable `context` / `detect --changed`，detector 返回空数组）。3D 相关按需热启用 `threejs` 组：`node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs on threejs`，交付前 `off threejs` 并确认关闭；**v1.7 未启用 threejs 组**（无 3D 场景改动）。新任务如需团队/技能要按当次授权和声明规则执行。
- 不要为了“优化”重新引入会被用户否决的灯：`winter-lanterns.js`/`winterLanterns`/`lanternIntro` 已在 v1.3.1 彻底删除，用户认为像贴图、很丑。保留现有星坛、粒子枝羽、鎏金鹿、极光松林等视觉与质感，除非新任务明确要求改。
- 不复制参考视频的素材/代码；项目无后端、无账号、无遥测，手部视频只在浏览器内存处理，不上传不保存。照片/标题/日期/愿望只在本机 IndexedDB/localStorage，无云端副本。
- 用户使用 `E:\圣诞树 3D 可交互版本` 现有源码继续；日常页面运行无需安装依赖，只有 QA/构建需要 `playwright-core`、`esbuild`（devDependencies 已安装）。
- **v1.7 方案 A 已被明确确认，不要擅自退回旧默认**：上传照片默认标题为空（拍立得只显示日期、信息条占位「未命名的回忆」），日期默认取文件 `lastModified`（只有不可用/非有限值才回退当天；0 是合法 1970-01-01），格式 `YYYY.MM.DD`；标题≤28 个 Unicode 码点、日期可用原生 date 控件选择，清空日期=不显示，可「恢复默认标题与日期」。不要恢复成 `caption = date = 日期`（旧版截图两处重复日期的来源）。
- **只读边界不变**：内置示例照片与 `gift-mode` 的只读 HTML 礼物不显示标题日期编辑入口、程序化调用也要拒绝；用户上传的自有照片才可编辑。HTML 礼物读内嵌 payload，不看 IndexedDB/localStorage；旧导出 HTML 仍冻结，需用 v1.7 重新导出才带最新题字与日期。不要为了新功能破坏导出/离线/只读门控。
- **存储语义**：IndexedDB 库 `starlit-letters` 版本仍为 **1**，`photos` store keyPath `id`；新记录整条 `{ id, blob, caption, date, defaultDate, added }`。`store.savePhoto` 是 `put` 整条覆盖，任何保存都必须带全字段；`date:""` 是新记录中用户主动清空日期，不能再被当旧记录用默认值覆盖。不要无证据升级 DB 版本（QA 硬编码 `indexedDB.open("starlit-letters", 1)`）。
- 推送 GitHub `main` 用命令行 `git push origin main`；Gitee/IDEA 的旧偏好与本事无关。不要在无用户明确要求下重置仓库、改历史或强推。

## 3. 当前产品是什么

静态单页《星愿来信》：冬夜圣诞树、鎏金鹿、极光松林、星坛、照片、愿望星、音乐、手势与导出。核心既有功能全部保留：

- **照片/回忆**：示例照片与用户上传、标题/日期编辑、拖拽挂树、放大、翻页、释回、导出。**v1.7 新增**：上传后标题默认空、日期默认文件日期/上传日；放大照片后信息条「编辑」打开信纸弹窗改标题与日期；设置→「回忆」管理区亦可改；保存后拍立得纹理/信息条/管理区立即更新，刷新后标题日期独立保留。
- **愿望星**：写下/取下，愿星与树顶的细线连接，散入星河；桌面与手机可用。主站愿望存 `localStorage` key `xw-wishes-v1`（刷新保留是旧设计，不是 bug；普通刷新/强刷不会清，路径「许愿」列表→该项右侧「取下」→约3秒内「再点确认」，全站清除数据会连照片/标题/偏好一起清）。只读 HTML 礼物读内嵌快照，不会看这个 localStorage。
- **手势**（设置里主动开启，默认不自动开摄像头）：握拳聚树；张手散星河、移动手掌旋转视角；**OK 圈捏住放大照片，保持捏住时手腕左移下一张、右移上一张，松开把当前这张放回树**。v1.7 在适配器加了“弹窗打开时不因手释放抢关照片”的保护，阈值/滤波/状态机未改。
- **声音/偏好**：原创 50 秒五声部音乐与 14 个 SFX 全由 Web Audio 合成；自定义本地音乐仅当前会话，不保存不上传；三档画质、减弱动效、自动环绕。
- **导出**：真实下载横/竖明信片 PNG、逐张照片星动短片（10张约21.5秒；12张实测过；24张只测排程32.872s，不要宣称24张真实录制过），自包含离线只读 HTML 礼物。v1.7 未改导出规格/管线，只用 `collectGiftPayload`/`restoreGiftPhotos` 的规范化按码点处理标题/日期。
- **v1.1→v1.6 历史**：v1.3 精修星坛/枝羽/鹿/极光；v1.3.1 删灯；v1.3.2 修流星拖尾方向；v1.4 离线HTML礼物+逐张星动短片；v1.5 OK 手势线稿图标+手腕横滑；v1.6 OK-aware 捏住时序 + 手腕轨迹 v2 + 本地手势诊断。细节看 docs/QA 与 git history。

## 4. v1.7 题字实现（最可能继续改的部分之一）

### 4.1 数据流与关键文件

```text
上传 file -> createUploadPhotoMeta(file.lastModified)
  -> Photo { caption:"", date:"YYYY.MM.DD", defaultDate:"YYYY.MM.DD" }  (方案 A)
  -> IndexedDB "starlit-letters" / "photos" 整条 { id, blob, caption, date, defaultDate, added }

载入 -> resolveStoredPhotoMeta(row) -> Photo { caption, date, defaultDate }

放大照片（#photoDock） -> #photoEdit（仅自有照片可见）
  -> #photoMetaModal（openOverlay(..., { keepPhoto:true })；信纸弹窗）
  -> submitPhotoMetaDialog -> commitPhotoMeta
       -> refreshPhotoPresentation(p.refreshCard()/更新 dock/管理区缩略图)
       -> persistPhotoMeta -> IndexedDB 整条写

设置→回忆管理区 #memoryManagerGrid
  [data-photo-caption] 标题输入 / [data-photo-date] 原生日期输入
  -> commitPhotoMeta -> 同一套重绘与整条保存

导出：collectGiftPayload（caption/date 用 normalizePhoto* 按码点）
  -> gift-export sanitize（schema 仍 starlit-gift/1；caption 160/date 40 未改）
  -> 礼物 restoreGiftPhotos -> Photo（只读，不显示编辑）
```

- `js/photo-meta.js`（**纯逻辑，无 DOM/THREE，Node 可测，勿塞浏览器依赖**）：
  - 常量 `PHOTO_TITLE_MAX=28`、`PHOTO_DATE_MAX=24`。
  - `formatPhotoDate(ms)` → 本地时区 `YYYY.MM.DD`（非 number/非有限/四位年越界返回 `""`）；`isPhotoDate(value)` 严格补零+真实公历日期（含闰年、0000 按公历闰年处理）。
  - `normalizePhotoTitle(value)`：仅 string，连续空白（含换行制表 NBSP/全角空格）折叠成一个空格、trim、按 Unicode 码点截到 28 再 trim；emoji 代理对不截坏。`normalizePhotoDate` 同理上限 24，不做格式转换。
  - `photoDateToInput(value)`/`photoDateFromInput(value)`：严格 `YYYY.MM.DD` ↔ `YYYY-MM-DD` 且必须是真实日期；不合法返回 `""`，不宽进。
  - `createUploadPhotoMeta(whenMs)`：`{ caption:"", date, defaultDate }`，`date=defaultDate=formatPhotoDate(whenMs)`；`whenMs` 无效才用 `Date.now()` 兜底。上传层直接传 `file.lastModified`，`0` 是合法 1970-01-01，不要再写 `|| Date.now()`。
  - `resolveStoredPhotoMeta(row)`：不抛异常、不改入参。**新记录** = `typeof row.date === "string"`（含空串）：`caption=normalizePhotoTitle(row.caption)`、`date=normalizePhotoDate(row.date)`（空串保持空）、`defaultDate=normalize(defaultDate) || date || formatPhotoDate(row.added)`。**旧记录**（无 string date，只有 id/blob/caption/added）：若 caption 规范化后是真实 `YYYY.MM.DD` → `{caption:"", date:caption, defaultDate:caption}`（旧自动日期标题迁移为方案 A 干净默认）；否则保留自定义 caption，`date=defaultDate=formatPhotoDate(row.added)`（原日期不可考，用上传日兜底；added 无效为空串）。迁移惰性在载入内存完成，不主动回写旧行；编辑后才固化新记录，结果幂等。
- `js/app.js` 接入细节：
  - `Photo` 构造新增 `defaultDate`（`this.defaultDate = defaultDate || this.date || ""`）；`refreshCard()` 重建 `paperCanvas`/新 `CanvasTexture`、dispose 旧纹理、`thumbUrl=null`。
  - `addFiles()`：`const meta = createUploadPhotoMeta(file.lastModified);` → `new Photo(small,{caption:meta.caption,date:meta.date,defaultDate:meta.defaultDate,id,alt:file.name,blob,added})` → `savePhoto({id,blob,caption,date,defaultDate,added})`。
  - `restorePhotos()`：`resolveStoredPhotoMeta(row)` 传给 Photo；`restoreGiftPhotos()` 的 caption/date 用 `normalizePhotoTitle/Date`（替代旧 `.slice` UTF-16）。
  - `refreshPhotoPresentation(p)`、`persistPhotoMeta(p)`、`commitPhotoMeta(p,nextMeta,{savedToast})`：`commitPhotoMeta` 先改 `p.caption/p.date`、重绘/更新，再 `await persistPhotoMeta`（整条写，失败 toast）；有变化返回 true。`persistPhotoMeta` 跳过 gift/demo/无 id 或无 blob。
  - `updatePhotoDock()`：caption 空显示「未命名的回忆」并加 `.is-placeholder`；`#photoEdit.hidden = giftMode || p.demo || !p.id || !p.blob`；meta 仍 `我的回忆 · 日期`。
  - 信息条操作组 `#photoEdit`：原创描边铅笔 SVG + 「编辑」文字，≤620px 只显示 31px 圆钮（CSS `.photo-dock__edit`）；`bindDynamicUi` 中点击调用 `openPhotoMetaDialog(state.focused)`。
  - 弹窗 `#photoMetaModal` 在 `injectDynamicUi()` 生成：`.paper-card.xw-photo-meta`；标题 `#photoMetaCaption`（**无 HTML maxlength**，`input` 走 `fitPhotoMetaTitleInput` 按码点实时截 28，计数 `#photoMetaCaptionCount` 看 `normalizePhotoTitle` 后的码点数）；日期 `#photoMetaDate`（原生 date，`min=0001-01-01`、`max=9999-12-31`）；内联错误 `#photoMetaError`（`role=alert`，`setPhotoMetaError`）；`#photoMetaReset`；取消/提交走通用 `[data-xw-close]`/form submit。
  - `openOverlay(modal, initialFocus=null, { keepPhoto=false } = {})`：仅 `keepPhoto:true` 时不 `closePhoto()`；`hideOverlay()` 中清 `photoMetaEdit`；编辑弹窗打开期间保留当前聚焦照片与 dock，隐藏焦点陷阱/Esc 走既有 overlay 逻辑，取消后焦点回 `#photoEdit`。`submitPhotoMetaDialog()` 校验日期：非空但 `photoDateFromInput` 失败（如五位年份）→ 留在弹窗、内联说明、聚焦日期框、不保存；成功才 `hideOverlay()` + `commitPhotoMeta` + 若 changed 则 `renderMemoryManager()`。`resetPhotoMetaDialog()` 只重置草稿为 caption=""、date=`photoDateToInput(p.defaultDate || p.date || "")`，不立即保存。
  - 手势弹窗并发保护：`settlePinchFocus()` 与 `handlePinchFocus()` 继续更新 `hs.pinchFocus`，但 `if (!state.modalOpen)` 才执行 `focusPhoto(step.open/close)`；否则由弹窗打开时手指离开/相机丢失触发 `focusPhoto(null)` 会把照片从弹窗后抢关。测试覆盖此场景；不要去掉保护或改手势纯状态机。
  - 管理区：`ensureMemoryManager()` 的 `change` 分 `[data-photo-caption]` 与 `[data-photo-date]` 两分支，分别 `normalizePhotoTitle` / `photoDateFromInput` + `commitPhotoMeta`（整条保存，非法日期回退并 toast）；新增 `input` 监听按码点截标题。`renderMemoryManager()` 每个自有照片卡：`img[data-photo-thumb]`、`input.xw-memory-caption[data-photo-caption]`（placeholder「未命名的回忆」）、`input.xw-memory-date[data-photo-date][type=date][min/max]`、remove 按钮；`renderMemoryManager` 仍先 `ensureMemoryManager`。`updatePhotoDock`/`refreshPhotoPresentation` 与它配合；弹窗保存 changed 后 `renderMemoryManager()` 同步管理区值（重建 grid 时面板是关闭的）。
  - `collectGiftPayload()` / `restoreGiftPhotos()`：caption/date 用 `normalizePhotoTitle`/`normalizePhotoDate`（码点，不是 UTF-16 slice）；gift schema/limits 未改。
  - CSS（`css/extras.css`）：`.photo-dock__caption.is-placeholder`、`.photo-dock__edit`（svg 13px/1.6 描边；≤620px 隐藏文字、31px 圆钮；dock meta 在手机可见 10px）、`.xw-memory-date`、`.xw-photo-meta*`（信纸弹窗：`body #xwModals .xw-photo-meta .modal__title` 为覆盖默认 43px 的优先级，标题一行；表单输入 48px 高、date 最大宽 220px、标题与日期提示 #655548、reset 链接、error 间距）。注意本项目的 `.paper-card .modal__title`/`body #xwModals .modal__title` 优先级，改弹窗字号需保留 `body #xwModals .xw-photo-meta .modal__title` 这种更高特异性。
- **测试落点**：
  - `tests/photo-meta.test.mjs` 26 项（默认值、闰年/非法日历、码点/emoji、日期往返、迁移各分支、空日期保留、幂等、不可变、恶意 getter/revoked Proxy、多时区复跑）。
  - `scripts/qa.mjs` 新增 26 项，分布在：上传/管理区/弹窗（约 690–1010 行）、手机 390 信息条/弹窗/管理区（约 1100–1230 行）、旧 IDB 三种记录迁移与二次刷新幂等（legacyContext 块）、离线礼物只读（giftReview 中 `editorBlocked` 与两字段检查）。截图 `docs/media/v17-photo-meta-editor.png`、`v17-photo-meta-editor-mobile.png`、`v17-photo-meta-album.png`。
  - 当前测试数字：Node **314/314**、Chrome QA **111/111**。旧 85 项全保留；Node 288 项全保留。

## 5. v1.6 手势实现（保留；v1.7 只加弹窗保护，不改参数）

```text
MediaPipe HandLandmarker (VIDEO, 1 hand)
  → js/hands.js HandTracker.processFrame()
  → js/gesture-core.js describeHandLandmarks() / classifyHandShape() / GestureGate
  → js/app.js onHands(hands)
  → handlePinchFocus(g,cx,cy) 打开/保持/释放照片
  → js/gesture-swipe.js stepPhotoSwipe() 仅在仍捏住放大时读手腕轨迹
  → 状态行/诊断层/已有 focusPhoto + playSfx("paper")
```

- `js/gesture-core.js`：旧字段 `x,y,pinchX/Y,openness,pinch,palmWidth,gesture` 保留；v1.6 加 `wristX/wristY,supportReach,extendedSupport,supportExtended[3]`。旧通用 pinch `pinchEnter .32/pinchExit .42`、`pinchMinOpennessEnter 1.52/exit 1.38`；OK-aware 分支 `pinch ≤ okPinchEnter .38`（已捏住 `.56`）+ `extendedSupport≥2` + `supportReach≥1.50`（保持≥1.42）→ `pinch`，不要求含弯曲食指的 openness。阈值在 `DEFAULT_THRESHOLDS`，**切勿无证据继续放宽**。
- 时序：`pinchEnterHoldMs=100`、`pinchExitHoldMs=200`、`pinchCooldownMs=120`（pinch 专用）；旧 `enterHoldMs160/exitHoldMs140/cooldownMs260/lostResetMs240` 继续给 open/fist/generic。OneEuro 原 7 通道不变 + wristX/wristY `{minCutoff:1.6,beta:3.0,dCutoff:1.2}`。`GestureGate` 接口 `reset()/lost(t)/update(features,t)`、`FEATURE_KEYS` 原7个、可选 wrist 新键不变。
- `js/hands.js`：输出含上述新字段；模型配置 `numHands:1`、`minHandDetectionConfidence:.55`、`minHandPresenceConfidence:.5`、`minTrackingConfidence:.5`、VIDEO+GPU→CPU回退；`tests/gift-export.test.mjs` 锁定该配置。
- `js/gesture-swipe.js`：`PHOTO_SWIPE_DEFAULTS={armMs:70,distance:.085,stillTolerance:.03,rearmMs:100,cooldownMs:150,axisRatio:1.5,windowMs:360,minVelocity:.12,minConsistency:.6,stillSpeed:.08}`；`active` 严格 true；左移 turn +1 下一张，右移 -1 上一张；真实 tracker 有 wrist 优先，否则 fallback x/y。armed 保留≤12样本/360ms；3点中值、横向≥1.5纵向、速度≥.12、净横向/总路径≥.6；单次滑动只翻一张、快速返回不反翻；`stillSpeed<minVelocity` 有意的迟滞约束（自定义 options 只改 velocity 可能抛 RangeError）。
- `js/app.js`：先 `handlePinchFocus` 再 `stepPhotoSwipe`；`active = g==="pinch" && focused && photos.length>1 && canPinchFocusNow()`；turn 时取当前 focused 循环 next，调用原 `focusPhoto(next)` + `playSfx("paper")`；如果 owned===old 重指向 next；手动打开 yielded `owned=null` 不要改成 own；swipeNotice/reset 原语义保留。**v1.7 加**：`handlePinchFocus`/`settlePinchFocus` 在 `state.modalOpen` 时跳过 focusPhoto 副作用（见 §4），保证编辑弹窗期间 photo 不被手势抢关；不改阈值/门控。
- UI：`index.html#i-hand-pinch` 原创 OK 线稿（三 path 闭 O 环+三指上伸+腕）；`.legend__ico--pinch svg` 18px/1.55；`gPinch`/`gPinchSwipe` 中英同步；不退回旧四括号圆点。
- 诊断：`#gestureDiag` details 默认折叠（summary「手势诊断 · 仅本机显示」），`#gestureDiagText` 最多 140ms 更新，`hs.diag` 计 frames/hand/lost/rawPinch/pinch/transitions/pinchDrops/turns；只读内存、无 fetch/上传/持久化，gift-mode 隐藏；`__starlit.gestureDiag` debug getter。若用户仍觉手感差，先请他在设置里展开诊断截图看真实读数再定向调，不盲改。
- 证据在 docs/QA §1.3（v1.6）与 §1.4（v1.7 并发保护），完整阈值/原因不要重做调研。

## 6. 验证与不能夸大的边界

- `npm test` → **314/314**（`tests/` 现有 14 个测试文件，含新增 `photo-meta.test.mjs`）。原 v1.6 的 288 项全保留；新增 `photo-meta` 26 项（见 §4）。
- `node scripts/qa.mjs` → **111/111** 本机与公网。原 85 项（手势 OK 图标/翻页/停稳/释放/张手不误触/诊断层、两版短片、明信片、离线 HTML 礼物/音乐/模型、手机、减弱动效、首访等）全部保留，新增 26 项覆盖 v1.7 题字默认/编辑/取消/恢复默认/清空/必填边界/持久化/管理区同步/手势并发/迁移/只读礼物（逐项见 docs/QA §1.4、§4）。
- Bundle：**36 模块、1,620,388 B**、external/dynamic imports 0、SHA256 `e4690279...`；`npm run build:gift` 生成、`npm run check:gift` 一致。改 `app/gesture/i18n/runtime/photo-meta` 后必须重建 bundle，再 `check:gift`。旧导出 HTML 不自动更新。`tests/gift-export.test.mjs` 每次会调用 build 脚本测试确定性（`npm test` 会写 bundle）。
- 最终本地记录 `artifacts/qa-local-v170.log`（generatedAt `2026-12-23T14:10:46.380Z` UTC，fps 215.9，111/111；本机旧 artifact 可被公网 run 覆盖）；公网 `artifacts/qa-public-v170.log`（generatedAt `2026-12-23T14:15:25.162Z` UTC，fps 220.8，111/111）；最终已 `Copy-Item artifacts/qa-report.json docs/qa-report.json`，公网下载/仓内 JSON 深比较一致（SHA256 c5ade...）。
- 最终导出：本机明信片 5,109,843 / 3,195,810 B；短片横竖 29,582,114 / 29,870,319 B（FFprobe 21.418021 / 21.417938 s，H.264+AAC，1080p）；HTML 26,670,887 B；自定义题字单照片礼物 25,223,858 B。公网：明信片 5,136,384 / 3,333,024 B；短片 29,709,514 B / 21.429500 s、29,819,570 B / 21.418063 s；HTML 26,670,177 B；编辑后单照片礼物 25,223,156 B。体积随随机粒子/录制起止略变；旧 v1.6/v1.5 基线见 QA §5，本轮未改导出管线。
- **v1.7 诚实边界**：旧记录只有 `{id,blob,caption,added}`，旧自定义标题的原日期不可找回，只能用 `added` 上传日兜底；旧标题恰好是合法 `YYYY.MM.DD` 会被当自动日期（启发式歧义）；迁移惰性在内存完成，编辑后才回写。输入先改内存/界面再等 IndexedDB，写入失败 toast，立即关页有未完成写入风险。28 码点不拆代理对但可能拆 ZWJ 组合序列。只在 Chrome 159（Windows 11，桌面+390×844）实测；Firefox/Safari/iOS 未逐一测。未采集真实用户数据。旧 HTML 礼物仍旧版只读快照。
- 历史基线（不是当前）：v1.6 Node288/Chrome本机&公网85；v1.5 Node264/Chrome84；v1.4 Node233/Chrome80；v1.3.x 更低；`docs/media/demo.mp4` 还是 v1.0，不是当前视觉。性能是 RTX4060 Laptop headless rAF 参考；未重跑独立分档 perf。
- 其他旧坑：星坛 `getState().presence` 不能当动画进度，用 uniforms；别为了视觉把星坛环/灯径穿过鹿区，`tests/valley-sky.test.mjs` 会拦；不要重新加灯。gift HTML 只读；照片/已有愿望只读、音乐/偏好/手势保留；内嵌自定义音乐仅导出时当前 file 模式；video 24 张只排程验证，别虚报实测。`docs/qa-report.json` 必须是最终公网原件，`artifacts/` 已 ignored 不提交；证据图在 `docs/media/` 可追踪。

## 7. 发布/继续工作流程（保持单实例、串行）

```powershell
# 在 E:\圣诞树 3D 可交互版本；先 git status 确认是否干净，再读当前任务涉及代码/测试
npm run check
npm test
node scripts/build-gift-runtime.mjs
npm run check:gift
npm start                         # 单独一个后台 job，本地 4173；不要同时多开
# 另一次调用 QA，串行：
node scripts/qa.mjs *> artifacts/qa-local-v1xx.log
# 本机通过后：git add -A; git commit -m "..."; git push origin main
# 停止本地 server job，确认 4173 空闲，再做公网（不要本地服务器）：
$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs *> artifacts/qa-public-v1xx.log
Copy-Item artifacts\qa-report.json docs\qa-report.json -Force
# 更新 docs/QA 的公网节（当前 v1.7 是 §7.4，下一版加 §7.5）、README/HANDOFF/DESIGN 数据；
# docs commit+push 后等该 SHA 的 Pages workflow success，再 curl 公网 docs/qa-report.json 与 docs/qa-report.json 深比较；git status为空
# 收尾：关本地 server、关浏览器、node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs off threejs（若启用过）
```

- **等 Pages 再跑公网**：push 后先查 Actions API 对应 SHA 的 `pages build and deployment` 为 completed/success，并确认公网 `package.json` 是新版本再跑公网 QA。v1.7 产品 run `51352552466` 对应 `b3969730a747c35b7899c3d5d8b85e5db73d4135` success；文档 run `51353947623` 对应 `5d5b435a4ce2c51eac19e5db166331bd0dc99379` success，公网 `docs/qa-report.json` 与仓内 deepEqual true（SHA256 `c5ade439...`）；公网 `js/photo-meta.js` HTTP200 7,036 B，runtime 1,620,388 B 与本地逐字节相等。Actions 查询本项目用过：`curl.exe -s -x http://127.0.0.1:17890 "https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8"`（代理不可用换正常网络/浏览器）。
- 每次发版更新版本号需查全：`package.json`、`package-lock.json`（2 处根版本）、`js/app.js` `collectGiftPayload.appVersion`、`js/gift-export.js` `GIFT_APP_VERSION`、`scripts/build-gift-runtime.mjs` 的 stub 常量、`tests/gift-export.test.mjs` 多处字面量/断言；`package.json` `check` 链需含新模块（v1.7 为 24 条，含 `js/photo-meta.js`）；`docs/QA.md`、README、HANDOFF、DESIGN 的版本文案。重建 bundle 并复跑。改 hand config 要同步 gift-export 测试。当前 `npm test` 314、Chrome 111。
- QA 的 public metric 不能填本地数据；`docs/qa-report.json` 必须是最终公网原件。临时 `artifacts/` 已 ignored，不提交；文档图在 docs/media 可追踪。v1.7 新增文件：`js/photo-meta.js`、`tests/photo-meta.test.mjs`、`docs/media/v17-photo-meta-{editor,editor-mobile,album}.png`。
- QA 失败先读具体 check（detail 会打出），区分真实回归还是旧测试期望；改文案/逻辑后同步 QA 断言但不得降低真实断言。用户仍在会话时不要并发开多个 browser/server；收尾用 `job_list`/`Get-NetTCPConnection -LocalPort 4173` 核对无残留。

## 8. 交接结论

v1.7.0 已完成并上线：用户明确同意方案 A 与智能体协作，功能/迁移/只读边界/移动端均通过本机 111/111、公网 111/111、Node 314/314；公网报告 `docs/qa-report.json` 已回填，docs 提交并按 Pages 流程复核。没有未完成的修复/待部署。后续若提新问题，从**当前干净 main + `b396973` 产品代码 + 本文件**开始；先读相关代码/测试、定位原因、保留上述门控与安全边界，再报告方案并等同意。不要重置仓库、不要重做已完成的手势升级或题字功能、不要恢复 `caption=date` 旧默认、不要重新加已删灯饰，也不要未经同意扩大改动范围。
