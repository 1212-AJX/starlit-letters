# 验收记录 · QA

- 日期：2026-12-24 凌晨（Asia/Shanghai；v1.8.1「俯视终章」）
- 机器：Windows 11，NVIDIA RTX 4060 Laptop 8 GB，Chrome 159（系统安装版，Playwright Core 驱动，ANGLE D3D11），Node v26.15.0
- 被测版本：**v1.8.1「星河成片 · 俯视终章 · 16 张相册 · 自适应轻拉远」**
- 版本文件：`package.json` / `package-lock.json` 均为 `1.8.1`
- 线上地址：<https://1212-ajx.github.io/starlit-letters/>

## 1. 最终结果总览（本机）

| 检查 | 结果 |
| --- | --- |
| `npm run check`（25 个应用/构建模块语法） | **通过**：`js/film-showcase.js`、`js/app.js`、`js/gift-export.js` 等更新；另 `npm run check:gift` 预构建产物一致 |
| `npm test`（Node 原生单测） | **341 / 341**：v1.8.0 的 338 项对应保留；`tests/film-showcase.test.mjs` 扩到 **40 项**（终章 5.4s、tilt 2.1s、拉远分档函数、最多16张与钳制、时长/边界）；`tests/gift-export.test.mjs` 写入上限同步16；0 failed |
| `npm run build:gift` | 通过：esbuild 预打包 **37 模块**，`gift-runtime.bundle.js` **1,630,877 B**，external/dynamic import 0，SHA256 `342c6af8fa0118be319618c1e0c554be212a99efcef89975ae60eb62f5b91fd5`；film-showcase / film-finale / 新短片与上限逻辑都在运行时中，版本 1.8.1 |
| `node scripts/qa.mjs`（真实 Chrome 端到端，本机最终版） | **120 / 120**；六类 error 全 0、0 第三方请求；v1.8.0 的 117 项对应保留；新增横版/竖版终章相机 tilt 检查与相册 16 张上限检查共3项（见 §1.6、§4） |
| 同一套 QA 在 GitHub Pages 公网直接复跑 | **120 / 120**，0 failed；六类 error 全 0、0 第三方请求；公网 headless rAF **220.2 fps**；见 §7.6 与随仓 `docs/qa-report.json` |
| 最终本地 QA（`artifacts/qa-local-v181.log`） | `generatedAt=2026-12-23T18:46:36.234Z`，`fps=216.1`，`passed=120 failed=0`；六类 error 全空 |
| 最终公网 QA（`artifacts/qa-public-v181.log`） | `generatedAt=2026-12-23T18:51:13.558Z`，`fps=220.2`，`passed=120 failed=0`；`docs/qa-report.json` 与 `artifacts/qa-report.json` SHA256 均为 `f492c8ab8f40a0c3b8bf863efeb52eb6c97da320408cec23b2970a7bc45f6fe6`（公网原件） |
| 性能说明 | 本轮不改主粒子/手势阈值；完整 QA 高画质 headless rAF 本机 **216.1 fps**、公网 **220.2 fps**（RTX4060 Laptop ANGLE D3D11；仅参考、不保证前台）。未重跑独立分档 perf；真实短片录制见 §1.6。 |
| 数据单位/时间线 | 短片时间线：入场 8.4s + N×slot（N≤16）+ 星河 3.6s + 回树 1.7s + 愿望 2.35s（无愿望 1.0s）+ 终章 **5.4s**；10 张有愿望 **38.42s**、无愿望 **37.07s**；16 张 46.938 / 45.588s；终章 2.1s 内极角 86°→24.3°（smoothstep），拉远 ≤14 张 1.23× / 15–16 张 1.25×；第一次散开不变。照片新上传上限16；旧本地相册17–24张保留并阻止新增/短片/HTML礼物导出直到取下至16；旧HTML礼物读取上限24。明信片三款不变；照片标题日期/只读礼物边界保持 v1.7 语义；零第三方运行时请求 |

### 1.1 错误与声明核对

最终公网 QA 报告（`docs/qa-report.json`，generatedAt `2026-12-23T18:51:13.558Z` UTC）：`errors=[]`、`mobileErrors=[]`、`introErrors=[]`、`calmErrors=[]`、`camErrors=[]`、`giftErrors=[]`（均为长度 0）；全部 runtime resource 均来自本站，无外链字体/CDN/遥测。离线礼物页独立的请求监测只有 `file://`/`data:`/`blob:`，无 HTTP(S) 请求；另带自定义题字的单照片礼物也在 `file://` 离线打开并单独确认零 console/page error、编辑入口隐藏。所有发布模块（film-finale / film-showcase / app / i18n / photo-meta）公网 HTTP200。

## 1.3 v1.6.0 历史新增：更灵敏、更稳的 OK 捏住与手腕轨迹滑动

- **用户反馈与原则**：v1.5上线后用户实际用摄像头体验，认为“最后的捏住和移动还是不太灵敏”，要求先调研成熟方案再动。复核 MediaPipe 官方文档、社区与 Kazuhito00 等开源实现后，没有直接替换成黑盒/重新训练模型，而是保留既有张手/握拳/散星河/旋转，针对失败点做三件事：更符合 OK 手型的几何特征、更合理的捏住时序与保护、基于短轨迹/速度的手腕滑动；同时加本地诊断，便于按用户真实手型/光线继续调，而不是凭感觉放宽到误触。
- **OK-aware 捏住（`js/gesture-core.js`）**：保留旧 `pinchEnter=.32/pinchExit=.42`、`pinchMinOpennessEnter=1.52/exit=1.38` 的通用判定，旧调用没有新字段时完全走旧路径。`describeHandLandmarks()` 对真实21点额外计算：`supportReach`=中/环/小指腕→尖平均/掌宽；`extendedSupport`=三根支援指中同时满足“腕→尖/腕→MCP≥1.35且 PIP 内角≥160°”的数量；`wristX/wristY`=镜像手腕landmark0。OK new route：`pinch≤okPinchEnter .38`（已捏住≤`.56`）+ `extendedSupport≥2/3` + `supportReach≥1.50`（保持≥1.42）即判 PINCH，不要求包含弯曲食指的四指平均值。原理：正常OK其余三指伸直，握拳/蜷指不满足伸展数量，普通张手拇指食指距离大，V手势拇指不靠近。旧通用path仍可命中，所以没放宽到握拳。
- **更及时又稳的 Gate 时序**：保留原 `enterHoldMs=160/exitHoldMs=140/cooldownMs=260` 给 open/fist/generic；新增仅 pinch 的 `pinchEnterHoldMs=100`（首次捏住更快）、`pinchExitHoldMs=200`（离开 pinch 要稳定更久才回位）、`pinchCooldownMs=120`（松后再捏不被260卡）。其他手势普通冷却仍260；pinch 候选可使用 pinch 专用ready时间。短暂丢手仍按原 `lost` exitHold=140 和240滤波重置保护；捏住移动中1–2帧噪声靠进入/退出带差+时序吃掉，真张开/手离开仍释放。OneEuro仍有 wristX/wristY 新通道 `{minCutoff:1.6,beta:3.0,dCutoff:1.2}`；原7特征滤波键不变，`HandTracker` hands新增 `wristX/wristY/rawOpenness/rawPinch/supportReach/extendedSupport`，旧 app/debug 字段保留。
- **手部追踪配置**：`numHands:2→1`（app每次只消费一只手，少一手干扰和开销）、`minHandDetectionConfidence .6→.55`（官方默认.5，不动tracking .5）、显式 `minHandPresenceConfidence:.5`；still VIDEO+GPU→CPU回退不变。该配置也由 `tests/gift-export.test.mjs` 的嵌入式 HandTracker 断言锁定。
- **v2 手腕滑动（`js/gesture-swipe.js`）**：app对真实追踪的 `h.wristX/wristY` clamp后传入（模拟流无wrist则fallback x/y，保持旧QA/单测兼容），只在 `g==='pinch' && focused && photos.length>1 && canPinchFocusNow()` 时 active。新默认 `PHOTO_SWIPE_DEFAULTS={armMs:70,distance:.085,stillTolerance:.03,rearmMs:100,cooldownMs:150,axisRatio:1.5,windowMs:360,minVelocity:.12,minConsistency:.6,stillSpeed:.08}`：起滑等待140→70ms、行程14%→8.5%屏宽、重锚220→100ms、冷却260→150ms。armed保留最多12样本/360ms扁平轨迹；最近3样本中值须离锚点≥.085且横向≥1.5纵向；近期带符号速度同向≥.12屏宽/s；窗口净横向位移/总路程≥.6（抑振荡）；单帧尖峰被中值挡住。明显纵向/45°斜向不翻，纯竖移以当前姿态重锚；继续同向滑动或快速回程时速度>.08永不rearm（`stillSpeed<minVelocity`强制，能翻的速度不可能被当静止），所以一次持续滑只翻一张，不反翻；速度回落到≤.08并静止≥rearmMs且距turn≥cooldownMs后重新armed以当前姿态为锚。不改变左=下一张/右=上一张、循环/owned重指向/释放归位/张手不翻。
- **默认折叠的本地手势诊断**：`index.html#gestureDiag` details 默认关闭（summary中英文“手势诊断·仅本机显示”），`#gestureDiagText` 每次最多140ms更新，展示采样帧/有手/未检测、原始稳定捏住帧、当前手势/raw/gate/切换/捏住时掉锁、捏距/四指平均/支援三指均值与伸直数、滑动phase/dx/dy/翻页数。仅读内存与现有输出，无fetch/上传/本地持久；旧 live UI 无变化。离线礼物通过 `body.gift-mode .gesture-diag` 隐藏以保留收礼页简洁；`__starlit.gestureDiag`只读调试getter。`artifacts/tune/v16-*`/docs截图 `v16-gesture-diagnostics.png`（1440×900展开、OK示例值）与 `v16-gesture-diagnostics-mobile.png`（390×844，details x25..365宽340、pre x35..355宽320、panelScrollW=clientW=376、scrollW390无溢出0错误）。注意诊断数值来自模拟手帧示例仅作UI证明，实际真人需用诊断看自己数值；新特征/时序由Node单元测试与真实Chrome渲染器simulateHands路径验证，**没有采集用户真人视频**。
- **测试增量**：`gesture-pinch.test.mjs` 11项（21点合成 OK/松拳/张手/V/只有拇指食指靠但支援指弯；rotation/mirror不变性；enter/exit边界、扣住稳定、失手释放、快速再捏、wrist滤波与回退、hands诊断字段）；`gesture-swipe.test.mjs` 44项（wrist优先/fallback、阈值/轴比边界、慢滑.15/s、极慢.1不翻、跳点、同向一致性、单滑一次/快返不反翻/停稳连翻、坏输入/时钟、自定义options迟滞约束、JSON/克隆/确定性、4000帧混合、fuzz/5000帧定长）。全量 **288/288**。旧v1.4/v1.5 GIF/影片/照片/愿望/礼物等测试保持。
- **真实Chrome回归**：85/85本机通过（`artifacts/qa-local-v160.log`，fps214.9，六类error空）。原v1.5关键断言仍全过：OK DOM图标18×18/1.55/指南、小抖动与纵向不翻、左移下一张、继续同向不连翻、停稳重锚右移上一张、释放归零、张手不翻；新v1.6新增诊断DOM默认折叠、累计捏住帧、记录3次翻页且展开输出≥5行。两版21.5秒档短片、两版明信片、HTML礼物离线file://全链路、假摄像头启动/清理、390px手机和减弱动效等原回归不改。
- **诚实边界**：新阈值/轨迹用合成21点人体工学姿态、单测和真实Chrome模拟手势流验证，**未用真人视频逐帧调参**；默认已更灵敏但真假摄像头/不同肤色/光照/手形仍可能差，用户可直接展开本地诊断，如仍不顺手可据“支援三指均值/伸直数、捏距、丢掉次数、滑动速度”继续定向调整。没有接入云端训练或上传任何手部数据；不改张手旋转阈值或视觉/动效；旧导出的HTML仍固定旧版，需用1.6重导才带新识别/诊断；Firefox/Safari未逐一测。

## 1.4 v1.7.0 本轮新增：照片标题与日期可编辑

- **用户反馈与决定**：用户发现存入照片后照片下方的标题/时间无法按自己的意愿修改，希望“上传后用户可自己编辑标题和日期，不编辑就是默认”。主控先只读诊断并说明方案；用户明确回复“A 开始修改”并授权启用 skill 与智能体协作。`photo-meta-dev` 编写纯逻辑与 26 项单测；`impact-scout` 只读盘点版本位点/影响面/风险；`reviewer` 独立审 diff，未发现阻断项，提出 4 个中低边界问题（标题长度 UTF-16 截断、手势在弹窗期间抢关照片、`lastModified===0`、五位年份日期提交无提示）均在提交前修复并由测试覆盖；主控负责 app/UI/CSS/QA/集成/发布。
- **默认值（方案 A）**：上传标题默认为空，拍立得与星动短片只显示日期，放大信息条用「未命名的回忆」占位；日期取 `file.lastModified`（仅非有限/不可用值回退当天，`lastModified === 0` 视为 1970-01-01），格式 `YYYY.MM.DD`。标题、日期、默认日期初始值由 `createUploadPhotoMeta` 产出；不再出现旧版“标题和日期都写一遍 2026.12.23”。
- **纯逻辑 `js/photo-meta.js`**：导出 `PHOTO_TITLE_MAX=28`、`PHOTO_DATE_MAX=24`、`formatPhotoDate`、`isPhotoDate`、`normalizePhotoTitle`、`normalizePhotoDate`、`photoDateToInput`、`photoDateFromInput`、`createUploadPhotoMeta`、`resolveStoredPhotoMeta`。标题按 Unicode 码点截断（emoji 不被截半）、折叠连续空白并 trim；日期输入/显示只接受严格补零且真实存在的日历日；迁移规则：新记录（`typeof row.date === "string"`，含空串）原样保留空日期；旧记录没有 date 字段时，日期形状的旧默认 caption 迁为「空标题 + 该日期」，自定义旧标题保留并以 `added` 上传日兜底 `date/defaultDate`，不臆造原日期，不修改入参。
- **IndexedDB 字段与旧 bug**：上传首写与每次题字保存都是整条 `{ id, blob, caption, date, defaultDate, added }`；恢复用 `resolveStoredPhotoMeta(row)`，不再以 `row.caption` 作为日期。修复“只改标题后刷新，日期变成标题文字”的旧 bug。DB 版本保持 1、不增 upgrade 事务；旧行惰性解析，不改写原记录，编辑后才固化新字段；显式 `date:""` 刷新后仍为空，不被默认值覆盖。
- **放大信息条编辑入口**：`#photoDock` 操作组新增原创铅笔线稿「编辑」按钮（`#photoEdit`，`aria-label="编辑标题和日期"`）；仅自有照片（非 demo、非 gift，且有 id/blob）显示。≤620px 手机把它收成 31px 圆形图标按钮，信息条仍保留日期一行。点击打开 `#photoMetaModal`（`paper-card` 信纸弹窗，`role=dialog`、`aria-modal`，复用 `openOverlay/hideOverlay/focusTrap`）：标题输入、原生 `input[type=date]`（`min=0001-01-01`、`max=9999-12-31`）、字数计数、提示、「恢复默认标题与日期」、取消和「收好修改」。`openOverlay(..., { keepPhoto: true })` 不收起当前照片；取消、Esc、点遮罩都丢弃草稿并把焦点还给 `#photoEdit`；五位年份等超出范围的非法日期提交时保持弹窗、在 `#photoMetaError` 内联说明且不保存（输入变化清除错误）。标题输入去掉 HTML `maxlength`（避免 UTF-16 截断），在 `input` 时按码点实时截到 28（可输入 28 个 emoji，计数 28/28），失焦/提交再折叠空白并 trim。清空日期＝不显示；恢复默认＝标题空 + `defaultDate`（文件日期或上传日）。
- **保存联动**：`commitPhotoMeta` 在首个 `await` 前同步更新 `p.caption/p.date`，调用 `refreshPhotoPresentation`（`p.refreshCard()` 重建拍立得纹理并 dispose 旧纹理、更新 `material.map`/`paperCanvas`/`thumbUrl`、更新聚焦信息条、就地替换管理区缩略图），再把完整记录写入 IndexedDB；失败 toast 提示。保存自定义标题/日期后立即可见，刷新后两字段独立保留；信息条占位样式与 28 字计数为单独状态。
- **设置 →「回忆」管理区**：`#memoryManagerGrid` 保留 `[data-photo-caption]` 标题输入并新增 `[data-photo-date]` 原生日期输入（同样 min/max）；`input` 事件按码点截标题；`change` 事件分别规范化并整条保存，非法日期回退并 toast。从信息条弹窗保存后管理区同步；允许空标题（显示「未命名的回忆」占位，占位对比度提高）。`collectGiftPayload` 与 `restoreGiftPhotos` 对 caption/date 也改用同一规范化（按码点，替代旧 `.slice` 的 UTF-16 截断）。
- **手势/弹窗并发修复**：`settlePinchFocus` / `handlePinchFocus` 继续更新 `hs.pinchFocus` 状态，但 `state.modalOpen` 为真时跳过 `focusPhoto(open/close)` 的副作用。Chrome QA 实测：由捏住手势拥有的自有照片，在编辑弹窗打开后让手离开，照片仍留在弹窗后方保持聚焦；取消后焦点回到 `#photoEdit`、信息条不消失。手势阈值、滤波与会话状态机未改。
- **只读 HTML 礼物**：`gift-mode` 不创建管理区；`#photoEdit` 对示例/礼物/无 id 或 blob 照片隐藏，`openPhotoMetaDialog` 层守卫拒绝 `giftMode`/`demo`/缺少 id/blob；即使脚本对隐藏按钮调用 `click()` 也不会打开弹窗或改数据。新导出礼物内嵌自定义题字/日期并在 `file://` 离线打开显示、编辑器不可见；旧导出 HTML 不自动更新，保持冻结。
- **版本与构建**：`package.json`、`package-lock.json`、`appVersion`、`GIFT_APP_VERSION`、build stub 与 `tests/gift-export.test.mjs` 版本断言统一为 **1.7.0**；`npm run check` 加入 `js/photo-meta.js`（共 **24** 模块）；`npm run build:gift` 生成 **36** 模块、**1,620,388 B**，SHA256 `e4690279ae2abe3e8e3e32273740417e676fc7bba04ec59dc8f3f3fe41b3dde1`，`check:gift` 通过。礼物 schema 仍为 `starlit-gift/1`，导出限制（caption 160 / date 40）未收紧。
- **测试增量**：Node **314/314**：新增 `tests/photo-meta.test.mjs` **26 项**（方案 A 默认、本地日期与补零、真实日历/闰年、空白与码点上限含 emoji、严格日期往返、新/旧记录迁移各分支、空日期保留、幂等、不修改入参、恶意 getter/已撤销 Proxy、多时区复跑）。真实 Chrome QA 85→**111**（新增 **26 项**，本机与公网同套）：上传默认空标题＋文件日期、首写 IDB 独立字段、管理区标题/日期分别编辑并重载独立保留、信息条编辑按钮/弹窗预填/不收起照片、五位年份日期内联报错且不保存、取消丢弃草稿且焦点回编辑、恢复默认标题空白＋日期回默认、清空日期隐藏且默认仍可恢复、emoji 28 码点限制、自定义标题/日期保存即重绘拍立得＋信息条＋管理区同步＋再次刷新持久化、手势拥有照片在弹窗期间防抢关、带自定义题字的真实礼物导出并在 `file://` 离线核对只读与无编辑入口、390×844 信息条/弹窗/管理区无溢出、旧 IDB 三类记录迁移与二次刷新幂等、离线礼物标题/日期独立字段与程序化调用被拒。原 85 项全部保留通过。
- **诚实边界**：旧版只存过 caption（即旧默认日期或用户改写后的标题）+ added，未独立存过原文件日期；旧自定义标题的原日期无法无损恢复，用上传日兜底并明确告知。旧标题若恰好等于合法 `YYYY.MM.DD` 字符串会被当作旧自动日期（不可避免的启发式歧义）。迁移惰性完成于内存，用户再次编辑后才写回整条新记录。未在 Firefox/Safari/iOS 上逐一实测原生 date 控件与编辑弹窗（本机与公网均 Chrome 159）；390×844 已测，未逐一测所有手机尺寸。所有新字段只在本机 IndexedDB，原“无后端/无上传/无遥测”边界未变。

## 1.2 v1.5.0 历史新增：OK 捏住图标 + 捏住时手腕横滑翻照片（已被v1.6取代阈值）

- **用户目标与取舍**：用户指出参考视频后面还有「切换照片」手势，并给出自己实拍的 OK 手势（拇指尖与食指尖相接成圆，其余三指自然向上伸开），说这个姿势实测可以捏住；要求重画「捏住」图标。只读查看参考视频第二页后发现约3.5–4.3秒、5.2–6.4秒是张开手掌横向扫过切换放大照片。直接照搬会与现有「张开手掌散成星河＋移动手掌旋转视角」冲突，也会打断「捏住放大、松开放回」。用户确认采用更保守方案：**保留现有捏住判定，只在仍捏住时用手腕左右移动翻页；张手手势一律不变**。
- **纯状态机 `js/gesture-swipe.js`**（不依赖DOM/THREE/计时器；`PHOTO_SWIPE_DEFAULTS`）：`armMs=140ms` 进入后 anchor 跟随手部，刚打开照片的定位游移不计位移；armed 后需 `|dx|≥0.14 归一化屏宽` 且 `|dx|≥1.5|dy|`；**手向左 dx<0 → turn +1 下一张，向右 dx>0 → turn -1 上一张**；无速度门槛，慢滑也可。明显纵向（`|dy|≥1.5|dx|` 且 dy≠0）只重设基线、不累计成横滑；模糊斜向不触发也不改基线。每次 turn 后进入 `rearm`：至少距上次 turn `260ms` 且连续静止 `≥220ms`（移动≥`0.03`就重置静止基准和计时）才重新 armed/锚定当前手位，因此一次持续横移只翻一张、立刻原路返回不会反翻；停稳后可在同一捏住会话继续左右翻。状态为纯函数、每次返回全新扁平snapshot、不修改入参；坏输入安全归 idle；仅非法 options 抛 RangeError。
- **app 接入边界**：只在 `handlePinchFocus(g,cx,cy)` 之后、`g==='pinch' && state.focused && photos.length>1 && canPinchFocusNow()` 时 `active:true`；传同一只手的镜像归一化**掌心** `x=clamp(h.x,0,1), y=clamp(h.y,0,1)` 和 `performance.now()`。张手/握拳/放松/手丢失/摄像头关闭/导出/影片/弹窗/照片不聚焦都传 inactive 并重置；`!hands.length` 与 `toggleCamera` 关闭分支直接清空滑动状态。因此张手滑动的原行为（散星河、orbitBy）与新模块无关；纯单测也覆盖 open 等 inactive 永远不产生 turn。
- **翻页主体正确性**：turn 时从 `photos.indexOf(state.focused)` 计算循环下一/上一张，调用现有 `focusPhoto(next)`（同一聚焦动画/金座/说明条）、`playSfx("paper")`。若本次捏住拥有的 `hs.pinchFocus.owned === old`，随即把 owned 重指向新照片，所以**松开释放的是刚翻到的这张**（不是翻页前的旧照片）；若是手动点开的 yielded 会话（owned=null），维持原「不占有/不自动关闭手动打开的照片」语义。状态栏在 armed 显示「捏住成圈 · 左右移动手腕翻照片，松开回树上」，翻页瞬间显示「已翻到下一张/上一张…」，rearm 提示稍停。仅 debug `__starlit.gestureSwipe/swipeNotice` 暴露状态用于回归。
- **OK 图标重画**：`index.html #i-hand-pinch` 从旧的四向内括号+中心圆点改为原创纯描边三path：右下闭合椭圆 O 环由拇指与食指相接构成，上方三根圆头指分别向上略扇开（中指最长），左侧掌缘收进左下开口的腕部；24×24 viewBox、全在边界内、无位图/文字/照片像素复用。仅此图标专用 `.legend__ico--pinch svg {width:18px;height:18px;stroke-width:1.55}`，兄弟手势仍15px/1.4；暖/霜色继承 currentColor，2x/3x清晰度与1x18px像素审计通过，预览见 ignored `artifacts/tune/icon-preview-pixels-audit.png`。
- **指南/文案排版**：手势图例最后一项改为整行全宽，两行层级：第一行「**捏住成圈（拇指＋食指）：放大照片**」，第二行暖金提示「**手腕左移：下一张 · 右移：上一张 · 松开回树**」。英文 `gPinch/gPinchSwipe` 同步；旧默认回退文案也更新；原 `gesturePinch` 调试标签改「捏住 / OK pinch」。实际v1.5设置截图见 [完整页面](media/v15-gesture-guide.png) / [手势卡放大](media/v15-gesture-closeup.png)。
- **手机排版实测**：390×844移动视口打开设置滑到手势区：scrollWidth=390无横向溢出；卡片x25..365、宽340、高52.78，整行容纳两行指南/18px图标；面板x6..384/y207..764在屏内，0错误。截图 [手机手势卡](media/v15-gesture-mobile.png)。
- **判定阈值未改**：仍是 `pinchEnter≤0.32 / pinchExit≤0.42` 掌心宽、`openness≥1.52/1.38`（非握拳），所以用户已实测可用的 OK 圈仍是同一判定，没有加宽到握拳、没有发明新手势分类，也没改 hands.js 的 MediaPipe/滤波核心。翻照片只是 `gesture-swipe.js` 读已有稳定 pinch 帧的手位序列。
- **单测**：`tests/gesture-swipe.test.mjs` **31 / 31**。覆盖方向/浮点边界、慢滑、微小抖动、纯纵向与轴比、单次持续位移、快速返程不反翻、重静止/冷却边界、连续多张、inactive/丢失/重新进入、坏state/NaN/重复/回退时间戳、非法options、冻结不变性、JSON安全、4000帧确定性混合流与1500条垃圾fuzz。全量 Node **264/264**。
- **真实 Chrome 回归（新增4项，总84）**：真实渲染器+`simulateHands` 注入已过滤的稳定手势帧，完全走 `onHands` 集成：①捏住候选打开→超过140ms跟随稳定→小抖动±.01与纵向+.2都只留在 armed 不翻→向左移.20 恰好在阈值处切下一张（index0→1），继续左移不连翻，随后松手照片归零、pinch inactive、swipe idle；②再次打开、左移切下一张→停稳重锚→右移.18回上一张（index1→0），松开归树；翻页后 `pinchFocus.owned` 均指向当前显示的这张；③张手（gesture:"open"）从.7横移.2且手动打开照片时 index不动、滑动状态始终idle、pinchFocus不激活，清理后 mode=tree；④读取实际DOM确认OK图标3条path/闭合环/无旧圆点、18×18/1.55、完整指南方向和全宽排版。原捏住保持、手动关闭不重开、松开放回、摄像头加载与离线HTML回归均通过。
- **诚实边界**：新翻页用真实Chrome渲染器与合成手势流/纯状态机验证，未用真人手部视频逐帧调参；默认阈值基于屏宽比例并与128px抓取半径对照，建议用户真机试握感。仅 `pinch` 期间生效，不改变摄像头模型/识别库；HTML收礼页的新图标/文案/翻页能力由同一app随runtime打包，旧版已导出的HTML不会自动更新，需重新导出。Firefox/Safari及低端手机真机未逐一验证。

## 1.5 v1.8.0 本轮新增：星动短片焕新与横版明信片重做

- **用户反馈与决定**：用户实测星动短片后指出：①开头应有咱们的星坛→圣诞树入场特效；②每张照片展示稍慢一点；③结尾停在树上/第一张照片，希望转到像星河页面那样的“星河+照片+大标题”，并明确**不要工具栏**；随后又指出横版明信片设计不佳，希望横版直接给两张（圣诞树放大、旁边有流星烟花；散开星河那张按页面样子），竖版明信片保持原设计；竖版短片同步横版的新节奏。经几轮反馈确认：短片结尾用 **A + 无愿望缩短版**——照片→星河→回树亮愿望星（有愿望 2.35s 并显示最新愿望；无愿望只亮星约 1s）→再散成星河终章；横版明信片不带工具栏/提示/倒计时；两张横版独立选择、各自下载。用户回复“开始改吧 启动你应该启用的skill和智能体协助”，并提醒只保留必要的子智能体。
- **技能/协作**：启用 `threejs` 技能组（10 个技能；交付前关闭），继续 `frontend-design`、`impeccable`；两位新子智能体：`film-timeline-dev` 只改 `js/film-showcase.js` 与 `tests/film-showcase.test.mjs`，`film-finale-dev` 只新建 `js/film-finale.js` 与 `tests/film-finale.test.mjs`；主控负责 app/渲染/明信片/QA/文档/发布。v1.7 的旧子智能体均 inactive 未再调用。
- **短片新时间线（横竖共用，纯逻辑 `js/film-showcase.js`）**：彻底移除旧 `filmClock`/2.35s opening/10+N×slot 语义；导出常量 `FILM_ENTRANCE_DURATION=8.4`、`FILM_GALAXY_DURATION=3.6`、`FILM_RETURN_DURATION=1.7`、`FILM_WISH_DURATION=2.35`、`FILM_NO_WISH_DURATION=1.0`、`FILM_FINALE_DURATION=3.6`；照片比例 `20% enter / 58% hold / 22% exit`；`photoSlotForCount(n)=round3(1.365 + 0.62·exp(−n/16))`（1/3/10/12/24 张 = 1.947/1.879/1.697/1.658/1.503 秒）。`durationForPhotoCount(photoCount,{hasWish})` 与 `createFilmSchedule(photoCount,{slot,enterRatio,exitRatio,hasWish})` 返回完整边界/阶段（`entrance、showcase(有照片时)、galaxy、return、wish、finale`）与 `items`；`filmBeatAt` 用 `[start,end)` 判定，返回对应 phase id / `"ended"`。精确总时长：0 张 19.65/18.3s；1 张 21.597/20.247s；10 张 **36.62/35.27s**；12 张 39.546/38.196s；24 张 55.722/54.372s（有/无用户愿望，round6）。
- **短片开场·真实星坛入场**：`renderFrame` 的 intro 逻辑识别录音中短片开场（`state.film.active && filmSequence`）：开场 0–8.4s 按 filmNow 直接驱动 `state.intro`/`state.introElapsed`，`introLive=true`，而不是被 `state.exporting` 强制跳过。因此真正的星坛（`starAltar.update` live、非 steady）、入口白光/银丝/流星/涟漪、树逐层生长（`particleUniforms.uIntro.value`）、挂饰/礼盒/愿望星/丝带按 `INTRO_TIMELINE` 出现，冠顶 5.38–6.3s 点亮，树 2.15–5.95s 生长；`entranceFx.update(ie)`、`ornamentKit intro`、`ribbonIntro`、`fauna` 等沿用真实入场时钟。录制时 `reducedNow` 不压短片（录成片始终包含入场）；`syncIntroUi` 在 filming 期间跳过；短片开场 camera 固定为 (0,2.3,26.4)→target (0,0.6,0)，不自动环绕，树成形后才自动旋转。
- **短片开场·排版节奏**：`drawFilmFrame` 在 entrance 前 6.75s 不画品牌/标题；6.75–7.8s overlayIn 将 `drawOverlayBrand` 与 `drawCoverTypography` 淡入（`fadeWish=0`，不在前段显示愿望）。非照片段保留安静章节字：入场 “I. 雪落成树”、星河/回树/愿望按是否有照片与是否 hasWish 决定是否显示；**终章完全不画章节字**。
- **短片照片段**：沿用 `drawPhotoShowcase` 的纸卡/章题/计数视觉，不改变单张排版；照片段从 8.4s 开始，10 张到 25.37s 结束（16.97s vs v1.7 11.47s）；每张 1.697s（进入 .339s、停留 .985s、退出 .373s；原 1.147s/.585s）。24 张每张 1.503s，停留 .87s。短片的 camera/renderer/output canvas 仍为 1920×1080 / 1080×1920；最终录制由 MediaRecorder 输出 MP4（H.264+AAC）。
- **短片结尾·A + 无愿望缩短**：`applyFilmTimeline` 按 `filmBeatAt` 更新：showcase/return/wish → tree；galaxy/finale → galaxy；入 galaxy 与 finale 各触发一次 `morph` SFX，return 进入 0.4s 触发 `wish` SFX；music mood 由 filmWish/mix 自动切换。`drawFilmFrame`：return/wish 仍有 `drawCoverTypography`（fadeWish 仅当 `schedule.hasWish && (return||wish)` 时淡入，并显示 “IV. 把愿望挂上星梢” 章节）；`schedule.hasWish=false` 时 wish 段仅 1.0s、无愿望语、无章节字；wish 段时长与 `fadeWish`/SFX 全由新 schedule 驱动，**不再读旧 t=7.15/6.2/6.35**。finale 期间（phase 3.6s）state.mode=galaxy（从 tree 自动 1.45s 过渡）、controls.autoRotateSpeed=0.30（缓慢转视角），filmWish=0；`drawFilmFrame` 在 finale 只画 renderer + `drawFilmFinaleTitle`，**不画品牌、称呼、副标题、愿望语、章节、工具栏、提示、倒计时**；最后 0.7s 淡出到深蓝。`drawFilmFinaleTitle(ctx,{w,h,portrait,title:currentCopy().title,progress})` 为纯 Canvas2D 新模块 `js/film-finale.js`：横版左对齐于左下安全区，竖版底部居中；Great Vibes 400、nominal 字号 13.5%h / 18.5%w，自动按 measureText 缩小到 28% 下限，仍超宽才字素簇截断加省略号；仅一次 fillText、可选 ≤0.20 底部压暗；返回 `{drawn,text,fontSize,font,x,y,width,align,truncated}`。progress 0→不画、1→完整、NaN→1；只画大标题，任何工具栏/品牌字符串均不出现。
- **导出/恢复健壮性**：`exportFilm` 保存/恢复 live camera pose、target、zoom、state.mode/mix/autoRotate、lastModeForPulse、scatterPulse、filmWish、wishBurstAt、uDim 等；开始前固定短片机位、清空 `uFlash`/散射闪光/照片 focus，避免从星系/聚焦状态导出时开场被闪光洗白；结束后 `filmSequence=null,state.film=null`、恢复现场并 `renderFrame(0,true)`。`state.film` 记录 schedule/beat/elapsed/phaseStart/photoIndex/hasWish 供进度条与 QA 探针读取；`updateFilmProgress`/导出按钮文案改为“星坛亮起，圣诞树正在醒来 / 第 x / N 张回忆 / 散成星河 / 回树 / 愿望星 / 星河终章”；导出面板短片小字含“含星坛入场 · 约 36.6 秒”或无人愿望时 35.3 秒。
- **明信片旧缺陷定位**：旧 `exportPostcard` 直接抓当前 renderer 帧：①不重置相机轨道/zoom，用户转过/缩放过横版树会变小/偏；②从 galaxy 模式导出时强制 `state.mode="tree", state.mix=0; renderFrame(0,true)` 会被 renderFrame 的 mode-change 逻辑当成一次真实“散开/聚回”，`state.scatterPulse=1` → `uFlash=1`、bloom +0.20、冲击波/闪白，正好抓到发白帧（第一张用户截图）；③没有星河明信片。QA v1.7 只在树状态导出，没暴露①/②。v1.8 修复并改为按 variant 专门布景，导出前后恢复用户现场与 live 状态，不触发散射闪光。
- **横版·圣诞树（2400×1500 PNG）**：固定机位 camera (0,2.0,22.1)→target (0,0.95,0)，zoom 1（旧默认 z=26.4；树明显放大且顶星/底部礼物/星坛/金鹿/窗灯/极光都保留）；导出前重置 mode/pulse/uDim/focus；`skyFireworks.reset()` 后用新公共 API `launchPreview(xNorm,yNorm,{style,age,power})` 在归一化屏幕精确摆放两朵（右 .80,.25 金柳 willow age 1.62 power 1.0；左 .17,.24 翡翠菊 chrysanthemum age 1.5 power .86），不走 DOM 点击/手动天区吸附；`meteorField.reset()` 后用新 `spawnPreview(plan)` 精确摆两道流星（左上→上中金色亮流星：x0 -.72,y0 .72,dx .86,dy -.2,tau .2,life 1.75,age .92,tier 2,color 1；右上淡紫小流星：x0 .82,y0 .84,dx -.6,dy -.14,tau .24,life 1.6,age .72,tier 1,color 2），reduced/export 时 `meteorField` 对导出仍启用；`renderFrame(0,true)` 只取这一帧确定性布景。相机/状态/脉冲/粒子亮度/照片 focus 在 finally 恢复；合成 2400×1500 PNG 并加同款品牌、称呼、大标题、副标题、愿望语、细线框（无工具栏/提示/倒计时/章节）。实测本机 5,313,605 B / 公网 5,315,669 B。
- **横版·星河（2400×1500 PNG）**：固定机位 camera (0,2.3,25.2)→target (0,0.65,0) + galaxy 状态（mode galaxy,mix 1,lastModeForPulse=galaxy,scatterPulse=0）；重置 fireworks/meteor 场；render 后同款品牌/标题/副标题/愿望语/细线框；不含工具栏/提示/倒计时。实测 6,636,592 B 本机 / 6,614,544 B 公网；画面即用户要的“散开星河”样子。
- **竖版·圣诞树（1350×1688 PNG）**：保留用户认可的旧设计：原竖版构图、相机路径（withExportView recenter/zoom 0.82）、品牌 + 居中称呼/大标题/愿望语/副标题 + 细线框；只加入与横版共用的状态重置/恢复健壮性，不改任何视觉参数；实测本机 3,142,852 B / 公网 3,142,871 B。未新增竖版星河卡。
- **导出面板与文件名**：`injectDynamicUi` 的 `.xw-export-grid` 变为 6 项：A 横版·圣诞树（`postcard-landscape-tree`，`星愿来信-明信片-横版-圣诞树.png`）、B 横版·星河（`postcard-landscape-galaxy`，`星愿来信-明信片-横版-星河.png`）、C 竖版（`postcard-portrait`，原文件名）、D 短片横版、E 短片竖版、✦ HTML。弹窗 lead 说明改成新短片叙事与双横版；初始焦点在 A。手机 390×844 实测 `.xw-export-dialog` 高 712px、在视口内、无横向溢出。
- **新/更新模块**：`js/film-showcase.js`（时间线 v2、删除 filmClock/旧常量、绘制未改）；`js/film-finale.js`（新，纯 Canvas2D 片尾大标题）；`js/sky-fireworks.js` 新增 `launchPreview`；`js/meteor-field.js` 新增 `spawnPreview`（不改变 live 自动节奏/默认随机流）；`js/app.js` 接新 import、intro/film/终章/导出/明信片；`package.json` check 25 条（加 film-finale）。版本号 `package.json`/`package-lock.json`（2处）、`appVersion`、`GIFT_APP_VERSION`、build stub、`tests/gift-export.test.mjs` 全 1.8.0；gift schema/limits 未改。Bundle 37 模块、**1,629,335 B**，SHA256 `9813e47...`，external/dynamic import 0。
- **单测**：Node **338/338**（`tests/film-showcase.test.mjs` 37 项：新常量/slot 精确值/有愿望与无愿望总时长/阶段连续/边界 filmBeatAt/items 比例/自定义 options/坏参安全/绘制适配；`tests/film-finale.test.mjs` 21 项：单次 fillText 只画大标题、横左/竖中安全区、长标题缩小/省略不溢出、空标题/坏 ctx 安全、progress 0/0.5/1/NaN、样式与 save/restore、冻结入参、可选渐变降级；其余 v1.7 314 项中相关测试保持通过，新增后全量 338）。
- **真实 Chrome QA（117/117 本机与公网）**：新增/重写 10 项：导出面板 6 卡与“含星坛入场/36.6 秒”小字；横版圣诞树 2400×1500 且 >1.5MB；横版星河 2400×1500 且 >1.5MB；竖版仍 1350×1688、>350KB；**从 galaxy 模式连续导出三张明信片后 live 仍 galaxy、mix>0.9、scatterPulse<0.01、uFlash<0.01、exporting=false**（专门覆盖旧发白 bug）；横版短片全相位探针——入场早段 beat=entrance/introLive/altarLive/treeGrow<.05、入场 3.6s 后 treeGrow 在(0.05,.999)/altarLive、showcaseStart=8.4/slot=1.697/showcaseEnd=25.37/holdRatio=.58/count=10/photoIndex≥0、wish beat duration=2.35/status“星梢”、finale beat=galaxy/filmWish=0/status“星河终章”/total=36.62；横版短片下载 MP4，状态/结果文案 36.6 秒/10 张回忆；竖版短片同样的入场→慢照片→wish→finale/36.62 探针与 36.6 秒下载；清空用户愿望时打开导出面板显示“约 35.3 秒、含星坛入场”，随后内存恢复；其它 107 项 v1.7 回归全部保持（上传/题字弹窗/手势/迁移/礼物/手机/首访/减弱动效/摄像头等）。
- **成片目检（真实录制视频抽帧）**：本机与公网导出片均用 FFprobe：横版 1920×1080 H.264+AAC **36.616733s / 36.619333s**（本机/公网），竖版 1080×1920 **36.628667s / 36.629900s**；本机 49,958,762 / 50,310,332 B；公网 49,927,382 / 50,265,624 B；HTML 26,679,821 / 26,679,135 B。实际抽帧确认：0.5–8.1s 可见流星落地→涟漪星坛→金螺旋→树成形→标题淡入；照片段慢停留清晰；wish 帧有愿望语与品牌/章题；finale 帧只剩星河+照片+Merry Christmas 大标题、无任何工具栏/品牌/章题；竖版终章居中标题安全。实拍存 `docs/media/v18-film-entrance.jpg`、`v18-film-wish.jpg`、`v18-film-finale.jpg`、`v18-postcard-tree.jpg`、`v18-postcard-galaxy.jpg`、`v18-export-panel.png`。
- **诚实边界**：有愿望与无愿望的短片**只真机录制了有愿望路径**（10 张 36.6s，本机与公网各两条）；无愿望 1.0s 分支由 film-showcase 的 `hasWish:false` 纯时间线单测 + 导出面板 35.3 秒元信息检查覆盖，未再额外录制一条无愿望 35.3s 成片；最终的 wish 不出字/不画章题逻辑由代码分支与 schedule 保证。录制是实时的：10 张约需 37s、24 张约需 56s，需要页面在前台；横竖两版均测了 10 张实拍，未逐一真机录制 1/3/12/24 张长片；24 张等时长由纯逻辑锁定。未在 Firefox/Safari/iOS 上实测新短片与明信片（Chrome 159 本机/公网均验）；录制帧率随机器、随机星点/烟花/录制起止略变，体积/时长有几十毫秒级波动。竖版明信片只做健壮性共享，不改变原设计；未新增竖版星河卡（用户未要求）。

## 1.6 v1.8.1 本轮新增：终章俯视转平 + 16 张上限

- **用户反馈与最终批准**：用户实测 v1.8.0 成片后指出“最后一次散开没改、和第一次散开不一样”，澄清他要的不是给终章加明信片文字，而是**用演示页能转的星河视角，把第一次的“横铺”界面在最后一次转成“平铺”**；先做预览经用户确认。之后讨论大量照片时俯视粒子显小，提出按张数微调角度或把上限降到16；主控投影核算后建议保留24并自适应拉远，用户进一步定夺为 **上限16张**；最终用户在 10/12/14/16 四档真实预览上确认：**俯视角统一24.3°，10–14张拉远1.23×，15–16张拉远1.25×**，并明确“就这样改”，授权启用的 skill/智能体。旧子智能体全部 inactive 未复用；本轮仅用有限新协作者（纯时间线/单测与只读复核）。
- **新时间线常量（`js/film-showcase.js`）**：`FILM_FINALE_DURATION=5.4`（原3.6，总时长+1.8s）；新增 `FILM_FINALE_TILT_DURATION=2.1`（终章前2.1s升镜）；移除旧 `FILM_FINALE_CAMERA_PULLBACK`，改为 `FILM_FINALE_PULLBACK_NEAR=1.23`、`FILM_FINALE_PULLBACK_FAR=1.25` 与 `finaleCameraPullbackForCount(photoCount=0)`（经 `normalizePhotoCount`：≤14张→1.23，≥15张→1.25；纯函数、不改入参、NaN/负数安全→1.23）。`MAX_FILM_PHOTOS=16`；`normalizePhotoCount`/`photoSlotForCount`/`durationForPhotoCount`/`createFilmSchedule` 对 >16/Infinity 全部钳制到16；0/1/3/10/12/14/15/16 张无愿望总时长 = 20.1/22.047/25.737/37.07/39.996/42.822/44.22/45.588s；有愿望 = 21.45/23.397/27.087/38.42/41.346/44.172/45.57/46.938s。其余 8.4/3.6/3.6/1.7/2.35/1.0、slot 公式、.20/.58/.22 比例、phase/items/绘制都不变（仅终章段变5.4）。
- **相机动作实现（`js/app.js` `applyFilmTimeline`）**：仅 `beat==="finale"||beat==="ended"` 分支。第一次进入终章时记录 `finalePhiStart`（起始极角约86°）与 `finaleRadiusStart`（导出起点距离约26.455）；每帧 `tiltT = smoothstep(clamp((elapsed - schedule.finaleStart)/FILM_FINALE_TILT_DURATION,0,1))`；以 `controls.target` 为球心取 `camera.position - target` 的 `THREE.Spherical`，`phi=lerp(f.finalePhiStart, controls.minPolarAngle+0.004, tiltT)`（`controls.minPolarAngle=0.42` rad，目标0.424rad=**24.293°**）；`radius=lerp(f.finaleRadiusStart, f.finaleRadiusStart*finaleCameraPullbackForCount(f.photos.length), tiltT)`；写回 `camera.position=target+off`。随后 `renderFrame` 的 `controls.update(dt)` 只让 azimuth 按 autoRotateSpeed .30 缓慢转动，极角/半径在2.1s后停在平台；终章播放完整的5.4s，最后0.7s仍是原淡出。**第一次散开（galaxy阶段）完全不调用这段代码**，相机仍低处平视横铺，autoRotateSpeed .28不变；照片段/入场/回树/愿望星/叠字绘制（终章只画 `drawFilmFinaleTitle` 大标题）全部未改。横版/竖版共用此分支，各自保持原 `withExportView` 纵横比例与竖版 zoom .82/轨道半径×.56；导出结束仍以保存的 `prevCameraPos/prevTarget/prevZoom` 等完整恢复现场，不把俯视姿态带回 live 页面。
- **为什么按拉远而非角度适配**：离线投影（ignored `artifacts/preview-v181/check-visibility.mjs`，对10–24张×多个时间/方位角/宽高比）显示 24.3°+1.23× 下照片卡本体放得下但15–16张余量很薄；若把金色光环也完整纳入，10–14约需1.34×、15–16约1.36×、17–24约1.32×，而靠降低俯视角度需要放到~41°才包住光环，会失去“平铺”感；用户最终选择上限16 + 预览确认的温和拉远1.23/1.25（保证照片卡完整，实际这组视频里连光环也都在框内）。这是较紧的实测余量，不是声称任何极端超宽比都无限安全；本机/公网实际成片及16张探针均有正余量记录（见下）。
- **预览（用户确认依据）**：在 ignored `artifacts/preview-v181/` 做过独立预览副本（基于7a8f4b9；preview-only改动不改正式代码），在原10张示例上追加6张不同宽高比/裁色的预览变体，录制10/12/14/16张无用户愿望整片并裁剪最后约7.1秒：四档实测极角均到 **24.29°**，半径比分别为 **1.230 / 1.230 / 1.230 / 1.250**，停留期（rel≈4.2–4.55s）照片卡/光环0个出框：cardOver 最大 −0.149/−0.171/−0.200/−0.199，haloOver −0.117/−0.117/−0.148/−0.169（负值=在内）。预览片在 artifacts ignored，未作为正式QA产物；对照图另存 `docs/media/v181-preview-counts-10-12-14-16.jpg`，文字已注明12/14/16含预览变体。

- **16张上限与旧相册兼容**：`js/app.js` `MAX_PHOTOS=16`、`LEGACY_PHOTOS_LIMIT=24`。新建/上传：`addFiles` 达到16后继续忽略并提示“最多保留16张/回忆已经挂满16张”；回忆管理计数正常显示 `n / 16`，溢出旧相册显示 `20 / 16 · 请取下 4 张`。`restorePhotos` 从本机 IndexedDB 读入最多24条旧记录（不删除、不截成16），`restoreGiftPhotos` 对旧只读HTML礼物也最多载入24张内嵌快照，确保旧回忆可见；正常上传补到16为限。`collectGiftPayload` 与 `exportFilm` 开头在 `photos.length>16` 时抛出清晰错误（“现在有 N 张回忆，超过16张上限；请先在「回忆」里取下 N-16 张，再导出…”）；`openPostcardDialog` 在溢出时**提前**将两版短片与 HTML 礼物按钮置灰并写 title 说明原因，短片 meta/footer 改为明确的“现有20张·超过16张上限，请先取下4张再导出…高清明信片仍可正常导出”，不再预告假数量/假时长；明信片导出仍可用。`js/gift-export.js` `GIFT_LIMITS.photos=24→16` 与注释同步（新礼物写入最多16张；旧HTML礼物的读取走 app 的 legacy 24路径，不依赖写入限额）。`index.html`/`js/i18n.js`（中/英）上传提示改为“建议10张，最多16张，全部都会展示…”。
- **版本/构建**：`package.json`/`package-lock.json`（2处）、`js/app.js` `appVersion`、`js/gift-export.js` `GIFT_APP_VERSION`、`scripts/build-gift-runtime.mjs` stub、`tests/gift-export.test.mjs` 版本/上限断言全部 **1.8.1/16**；`npm run check` 25模块通过；`npm run build:gift` → **37模块、1,630,877 B、SHA256 `342c6af8fa0118be319618c1e0c554be212a99efcef89975ae60eb62f5b91fd5`**，`check:gift` 一致；bundle 未手改。
- **单测**：全量 `npm test` **341/341**（v1.8.0 的338项+3项相关扩增）。`tests/film-showcase.test.mjs` **40项**：原时间线/绘制/坏参保留，改 v1.8.1 finale5.4/tilt2.1/拉远分档/最多16张钳制（17/24/30/100/Infinity）、schedule时长、边界/旧 ended 回归；`tests/film-finale.test.mjs` 21项不变；`tests/gift-export.test.mjs` 更新限额16及版本并保留旧格式安全/只读相关测试；其余全部通过。
- **真实 Chrome QA 本机/公网各120/120**：在 v1.8.0 117项基础新增3项：①`landscape starfilm finale tilts to the 24.3° top-down plateau, pulls back 1.23× and keeps orbiting slowly before the fade`（本机10张有愿望：rel0.107极角85.856°/半径比1.002、rel1.002极角57.447°/半径比1.105、rel2.152极角 **24.293°**/半径 **32.539（1.228×）**/mix1、rel4.202仍24.293°/半径32.539；azimuth从-66.0→-73.4持续慢转）；②`portrait starfilm finale uses the same 5.4s 24.3° plateau, 1.23× pullback and slow orbit hold`（竖版同样到24.293°/32.539，rel2.154→4.21保持）；③`the memory album shows the new 16-photo capacity`（面板1/16）；上传提示检查更新为“最多16张”。原有入场8.4s/照片1.697s·58%·25.37s/wish2.35s、无愿望元信息37.1s、两版短片下载状态 **38.4秒**（本机实测约38.378/38.397s、公网38.417/38.396s）、明信片三张、galaxy状态导出无闪光、礼物/题字/手势/移动390px等117项全部保持；错误六类均0、无第三方请求。本机 `generatedAt=2026-12-23T18:46:36.234Z`/fps216.1，公网 `generatedAt=2026-12-23T18:51:13.558Z`/fps220.2；报告 SHA256 `f492c8ab8f40a0c3b8bf863efeb52eb6c97da320408cec23b2970a7bc45f6fe6`。
- **独立只读复核发现并修复的中风险**：初版在旧>16张相册时导出面板仍用 `Math.min(photos.length,16)` 显示假的“16张/45.6s”且按钮可点；已改为提前置灰+真实提示并加相册计数验证。低风险同步 `GIFT_LIMITS.photos` 16；复核还怀疑手机启动 `maxDistance=38` 会钳制终章拉远，主控用真实390×844 `isMobile/hasTouch` 上下文实测：app启动半径31.032，进短片导出后起点复位半径26.55，rel2.2/2.8极角24.29°、半径32.54（比值1.23）、errors=0，**未被钳制**（导出固定机位/reset target使起点不是手机live半径）。
- **额外生产构建浏览器探针**（都在 ignored `artifacts/`，不计入 QA 120 项）：①`probe-v181-limits.mjs`：新环境一次选17张上传→`photos=16`、`countText="16 / 16"`、0 errors；预置旧 IndexedDB 20张重载→保留20张全部为用户照片、计数“20 / 16 · 请取下 4 张”；再传1张被阻止（仍20，提示“挂满16张”）；导出弹窗两版短片 meta 均为“现有20张回忆·超过16张上限，请先取下4张再导出”、两版 film 按钮 disabled=true、gift disabled=true、footer明确明信片仍可用；强制解除按钮disabled后点击仍被函数守卫拦截为“没有成功：…超过16张上限…取下4张”（预期的console.error）、`state.exporting=false`；经确认弹窗取下4张（每次确认）→16张，计数“16/16”；随后真实导出16张无用户愿望短片：schedule 45.588s/finaleStart40.188/finale5.4；rel2.15与4.2极角 **24.29°**、半径比 **1.25**、mix1/filmWish0；rel3.0对全部照片/光环相机投影：photos16、cardsVisible16、halosVisible16、**cardsOutside0/halosOutside0**、cardOver−0.193/haloOver−0.139；成片 `legacy-trimmed-16-film.mp4` FFprobe **45.554633s / 57,830,688 B**，1920×1080 H.264+AAC，状态“MP4·45.6秒·已保存可预览”。②`probe-v181-mobile.mjs`：390×844 coarse/isMobile 结果见上，0 errors。③预览四档数据见前。
- **成片目检**：最终本机与公网真实成片抽帧核对：终章升镜中段可见星河从横铺转成俯视；平铺定格横/竖版都只留星河+环绕照片+Merry Christmas大标题（无品牌/副标题/章节/工具栏/提示），10张照片与光环全在画面内。素材 `docs/media/v181-film-tilt.jpg`、`v181-film-flat.jpg`、`v181-film-portrait-flat.jpg`、`v181-film-portrait-tilt.jpg`（取自最终本机QA），以及上述预览对照图。
- **诚实边界**：正式本机/公网QA的成片仍为10张示例+有愿望；无愿望37.07s仅由时间线单测+面板元信息验证（与v1.8一致，未额外录无愿望正式长片）。10/12/14/16四档真实画面视频来自**预览副本**（无用户愿望；12/14/16含6张预览变体），不是正式QA交付；正式构建的16张真片探针用的是16张同一测试图的副本（宽高比1.082，非16张不同真实照片），且只测了横版（竖版结构共用，已有10张竖版QA与四档横版预览另有不同宽高比）；边界投影抽检在停留期一个时间点，离线数学扫描覆盖更广时间/角度/宽高比至1.333，但不是对任意极端图幅的绝对保证。旧HTML礼物>16张的离线实开未逐项真机执行（只读恢复路径静态保留24；本地20张短片路径真实跑通并验证导出弹窗提前置灰）；手机仅验证成片相机数值，未导出手机短片文件。Firefox/Safari/iOS/低端集显未实测终章俯视与16张成片；不宣称“粒子放大”——粒子观感仍略小是已告知的设计取舍（如用户要可另做粒子增强预览）。

## 2. v1.4.0 新增功能与实现核对

### 2.1 HTML 回忆礼物页（自包含、只读）

- **入口与打包**：正常站「寄出这一晚」原按钮文案增加 `/ HTML`，导出弹窗新增全宽金色卡「HTML · 回忆礼物页」。点击后在当前浏览器本地 `collectGiftPayload`：全部当前照片（示例或用户上传；v1.8.1 起新礼物最多16张，旧礼物仍可只读载入最多24张）→ JPEG data URL、标题/副标题/收件人、愿望、星色 `{id,y}`、画质/自动环绕/音量/当前树或星河；音乐若正在使用用户本地曲，则读取 `music.fileBlob` 并转 base64，否则内置原创合成乐。随后 `packGiftHtml` 同源读取干净 `index.html`、三份CSS+fonts.css、4个woff2字体、预构建 runtime、MediaPipe SIMD wasm loader/wasm/model，全部内联。生成纯静态单文件，默认名 **星愿来信-回忆礼物.html**。
- **实测体积/速度**：10张示例+原创音乐 **26,647,225 B**（≈25.4 MiB），Chrome导出约1秒；12张+3.2秒自定义 WAV **约26.0 MB**，739ms（两次操作机器状态不同，只作量级）。体积随照片/自定义音乐增加，**发送 HTML 等于发送其中全部照片、文字、愿望与音乐**；页面及打包过程均未上传第三方。
- **数据完整性/安全**：payload schema `starlit-gift/1`，`sanitizeGiftPayload` 限额/白名单仅 jpeg/png/webp dataURL、名字/字数限制；JSON 内嵌转义 `< > & U+2028/2029` 和 `</script`，标题/愿望含恶意脚本字符串只作为文本。runtime/HTML 内无外部 `<script src>`、无 importmap、无第三方链接；模型/WASM 存 `starlit-gift-assets`，以 blob URL/Uint8Array 供本地 MediaPipe；不携带原站 IndexedDB 或其它本机数据。**Node 21项**覆盖 XSS、大音乐/图片base64线性校验、截断 wasm/model、缺字段、文件过大、模板内联、自包含断言等。
- **收礼只读边界**：真 Chrome `file://` 读实际 DOM 验证：`.upload-zone / #inputPhotos / #btnClear / #btnWish / #btnPostcard / label[for=inputMusic] / [data-section=export]` 均不存在，`#exportModal/#wishModal` 不可见，`[contenteditable]` 数0，铅笔提示隐藏；保留「抽一张回忆／放回去」、回忆入口、聚散、声音、设置、场景画质/自动环绕/手势/重播等。编辑/新增愿望/清空/导出/音乐选择均有 action guard，非仅CSS隐藏。已有愿望点击仍以只读弹窗展示；照片点击/捏合、翻上一张/下一张与「收好」保留；无照片新增/删除、改手写说明。
- **离线音乐**：内置原创曲与 SFX 仍走 WebAudio；实测默认内嵌原创在礼物中点击声音后 `music.playing=true, mode=synth, ctx=running, DOM=冬夜来信·原创八音盒`。另用真实3.2秒本地 WAV 上传为自定义曲，再导出并断开服务器概念从 `file://` 打开：初始 `mode=file, trackName=custom-memory-tune, playing=false, blobBytes=282318, mime=audio/wav`，没有音乐上传入口；点击声音后 `playing=true, ctx=running, audioEl.currentTime≈0.30s, duration3.2, currentSrc=blob:`；暂停后 `mode=file` 且仍持有 blob 可继续播。未提前创建 AudioContext、不自动响。
- **离线手势**：`gift-entry.js` 先解 payload/资源，再动态启动同一 app；`hands.js` 从内嵌 `{vision, wasmFileset:{wasmLoaderPath,wasmBinaryPath}, modelBytes}` 加载，主站路径保持原样。Chrome fake-camera 实测从 `file://?debug=1&skipintro=1` 打开：`__STARLIT_GIFT_BOOT__.phase=ready, appLoaded=true, visionReady=true, error=null`、10张照片恢复；默认摄像头关闭，主动点 `#btnCam` 后 tracker.running、videoW=640、状态「把掌心交给镜头…」、嵌入路径为 `blob:`；再次点击释放返回null，0错。手势注入 open 正常更新 cursor。**不自动打开摄像头**，也确认只读页上 `#btnCam` 等控制存在。未支持无SIMD旧浏览器、Firefox/Safari逐一手测。

### 2.2 星动短片：全部当前照片逐张放大—停留—放回

- **模块**：新增纯数据 `js/film-showcase.js`（无 import/THREE/DOM，确定性）；`app.js` `exportFilm` 取 `photos.slice(0,24)` 建 `createFilmSchedule(N)`，旧10秒时钟经 `filmClock` 顺延：开场树2.35s → 照片段 → 原星河→归树→愿望→末尾淡出。照片段仅切换停在树状态，照片结束后 `filmClock` 恢复原星河起点，原配乐/Mood/SFX/导出mux不变。
- **节奏**：`slot = round3(0.815 + 0.62*exp(-N/16))` 秒，`total=10+N*slot`。0→10s（原片，无showcase）；1→11.397；3→13.987；**10→21.47s**；**12→23.296s**；**24→32.872s**。进入占23%、停留51%、退出26%，逐张首尾无缝，每张从当前枝头/金鹿侧的真实投影锚点小卡亮起→缓动放大到前景→停留读字→对称缩回归位。8组轻微倾角/旋向/弧线变体，避免同一动画粘贴。
- **画面**：照片段暗幕压暗背景但保留品牌顶部；暖象牙纸卡、纸纤维、细边、阴影、八角星图钉；按原图长宽比完整 contain，不裁切、不套色、不加水印；正文/日期以实际字体测量，自适应字号/最多2行、超长省略号防溢出，验证旋转后卡在安全区。模块内部负责「II. 把此刻，翻到眼前」标题与 `01 / 10` 计数，竖屏在底部居中、横屏左右底栏；原非照片段章节的横屏位置下移，避免与右上日期叠字（v1.3旧版已有叠字，本轮实拍一并修好）。纸卡靠真实 `photo.source` 原图：上传照片1600px、示例canvas640×480/480×640两种比例都实测。
- **真录验证**：本机最终 Chrome 实际导出两版：**10张示例，21.4235s/21.4179s，1080p H.264+AAC，29,425,229 / 29,896,316 B**（录制起止比计划21.47短几十毫秒，正常）。真实花絮另：**12张+上传WAV** 的横版实际 **23.3s 档，MP4 31,344,965 B**，进度依次到 `第12/12张`，没有截断到10张。抽帧审阅确认第一张从枝头小卡到近景、停住时照片大而清晰、手写说明/日期可读，末尾照片归位回到树，随后星河、归树和愿星继续（见 docs/media/starfilm-*-sheet.jpg）。
- **单测**：`tests/film-showcase.test.mjs` 32项覆盖0/1/3/10/24时长与素材数、每张连续无缝、边界/冻结/有限值/零分配、纸卡不裁切、旋转安全区、长短中英文字/非法输入。原本地实拍亦验证10张全部依次显示`01/10…10/10`，12张到`12/12`。

### 2.3 上传区提示

- `index.html` 的回忆区按钮下新增小字：**「建议选 10 张：短片节奏最舒服；最多 16 张，全部都会展示，照片越多导出越久、文件越大。」**（v1.8.1 更新；旧截图文字为当时的 24 张上限） `js/i18n.js` 有英文对应；`css/style.css .upload-advice` 12px、低对比暖灰蓝，已验证手机/桌面不溢出。真实 Chrome QA 读取 DOM 确认文案。只读 HTML 礼物中该上传建议随上传区一起移除，避免误导收礼人（收礼页显示只读说明）。

### 2.4 v1.3 历史保留记录（不再改动）

#### v1.3.1 灯饰移除（只做减法）

用户对 v1.3.0 的反馈：右上挂灯/左下提灯像贴上去的 2D 贴图，和场景不融合；其余改动认可。确认“直接去掉，剩下的不动”，因此 v1.3.1 **只移除两盏灯**：

- 删除 `js/winter-lanterns.js`（约183 KB CanvasTexture→Sprite 灯饰模块及全部 overlay/glow）与 `tests/winter-lanterns.test.mjs`（14项）；不在运行时、Git树或打包资源里留占位/隐藏灯。
- `js/app.js` 删除导入、`createWinterLanterns`/camera挂载、update及渐亮门控、`setQuality`、debug `__starlit.winterLanterns`；不再创建任何灯笼纹理/Sprite。
- `scripts/qa.mjs` 把“两盏灯在场”的断言替换为“独立灯饰层已从实时场景彻底不存在”；其余星坛/枝羽/金鹿/灯谷/手势/照片/导出回归只删除 lantern 字段，不断言或调整任何保留画面的行为。
- `package*.json` 版本升到 **1.3.1**，`check` 由 19 改18模块；README、设计、交接、归属与媒体更新；旧 v1.3.0 的最终实拍、导出含灯，已全部被 v1.3.1 无灯实拍替换，旧 `lantern-village.png` 展板已删除。
- `js/star-altar.js`、`js/fir-boughs.js`、`js/valley-sky.js`、`js/winter-fauna.js` 等**视觉与逻辑均未改**；`index.html/css/i18n/music/store/gesture` 也未改。星坛、松林灯谷、金鹿、金色串灯、窗灯与雪面暖光仍按 v1.3.0 保留，仅两盏独立前景/悬枝灯消失。

#### v1.3.2 流星拖尾方向修复（v1.3.2 唯一产品改动）

- **用户反馈**：天空背景流星的拖尾方向反了，像亮核在追着自己的尾巴跑。只读检查确认是真实渲染 bug，非视觉错觉。
- **根因**：[meteor-field.js](../js/meteor-field.js) 的 `aDir=(tx,ty)` 是真实运动方向（屏幕向下 `aDir.y<0`）；顶点着色器却以 `aHead.xy + aDir * along` 放置拖尾，而片元着色器在 `along>0` 绘制渐细渐淡的尾迹。结果尾尖伸到运动方向前方、亮头落在后方，左右两种下斜方向都受影响。旧单测只验证 `aDir` 朝下并用“头 − 方向×尾长”推尾尖，没有核对 shader 实际符号，故此前误绿。
- **修复**：保持 `aDir` 代表实际运动方向；顶点着色器改为 `aHead.xy - aDir * along + side * across`，让亮头在前、尾迹落后并保持原衰减/宽度/星芒/生命周期/轨迹。只改 `js/meteor-field.js` 的顶点轴向与注释；app、星坛、枝羽、金鹿、灯谷、烟花、入场彗星、照片/手势/音乐全部未动。
- **新增回归**：`tests/meteor-field.test.mjs` +1项（26→27），既锁定 shader 真实位移符号为 `-aDir`/旧加号不存在，也验证相机空间下降轨迹中尾尖在亮头后上方；真实 Chrome QA 的原流星断言加强为读取实际 `ShaderMaterial`，确认 `vertexTailBehind=true, oldForwardTailAbsent=true, positiveAlongIsTail=true, usesAdditiveHDR=true, active=3`。另以最终 QA 实拍 `docs/media/meteor-tail-fixed.png` 确认真实画面亮头在前、尾巴拖后。全量 Node 177→**178/178**，Chrome仍**72/72**。

## 3. v1.3 保留功能验收

### 3.1 更饱满、可随树散开的枝羽

- **实现**：`js/fir-boughs.js` 纯数据、确定性、无 THREE/DOM/import；9 层 × 14 主枝，先微抬后沿 `s^1.72` 下弯，带羽状侧小枝（每主枝约9–22根、5.5%主动断口/6%短枝）、三叉末梢与6根顶梢。`app.js` 的 `buildParticleGeometry(count,tier)` 把数组追加进**同一个**主粒子 BufferGeometry，新枝羽共用原 `particleMaterial` 顶点着色器。
- **高画质实测**：主粒子 **82,000** = 原52,000 + 枝羽30,000；枝羽 spine3841/pinna18317/fork5614/fill1778/crown450；颜色族 pine27896/frost1586/gold518；`y∈[-4.913,6.194]` 严格树高内、包络比最大 **.975**、9层均有粒子；底层14方位DFT的14次谐波17.7（邻近最大4.4）；内芯/外梢亮度比2.58×；构建约21ms仅在初始化/换档。集成 `aSize×2.55`、`aColorA×1.18`。
- **质量档**：high 52,000+30,000=82,000；balanced 27,000+16,000=43,000；low 12,500+7,200=19,700。
- **散开/回聚**：真实点击→中途→mix=1全星海→折返→回聚走通，`scattering erases the altar and gilded deer cleanly with the valley` 与 `returning regathers the altar and deer; all 30k new boughs still ride the single 82k tree buffer` 通过；星海截图无残留枝，回聚恢复同一缓冲。此前 v1.2.1 的折返/星雪/金环/挂饰回归保持通过。
- **设计取舍**：这是发光粒子针叶的羽状结构，不是不透明写实木枝；已显著增强冷杉层叠轮廓与松绿体量，饰品、照片、缎带仍是主视觉。若要更深实体绿枝是另一项独立方向。

### 3.2 星尘涟漪坛 · 入场底座

- **实现**：`js/star-altar.js` 独立 factory、无 import。`app.js` 创建 scene.add，每帧composer前更新 `introLive?ie:8.4` 与 `{steady:!introLive,mix,dim,reduced,exporting}`；`applyQuality` 同步换档，`replayIntro` reset。
- **层**：`StarAltarVeil`(1)柔光霜池/线稿外晕/开场银丝/涟漪；`StarAltarBands`(2) 6.05霜银外环、4.10冰蓝三股主带、3.40淡紫断弧、2.56/2.24内环、八瓣罗盘花窗、六道拱尘、悬浮尘；`StarAltarFiligree`(3)银丝、罗盘节点、刻度/花脉/亮闪；`StarAltarSparks`(3)入场金尘/浮金/冰蓝续尘。全部加法透明不写深度、toneMapped:false、4 draw calls、0贴图、3材质、10 geometry。
- **颗粒**：high12,800=bands10,496+filigree1,920+sparks384；balanced8,200=6,720+1,240+240；low4,600=3,792+688+120；预建，update零构造/随机/重传；10,000次update工厂冒烟约4ms。
- **时间线/状态**：0.25–1.20s银丝前缘潜行、1.55s落点冲击/涟漪、1.55–3.46s沿各自环带同向旋入保留断槽、2.2–5.75s金尘接螺旋、5.8–8.1s收束。真实Chrome QA采样：`.98s live=1 ripple0 wake0 settle0`→`1.62s ripple1`→`2.35s wake.107`→`3.56s wake1`→`5.0s gather.449`→`6.17s ripple.918 wake0 gather.872 settle.069`→`7.36s ripple.164 gather.008 settle.757`→steady；重播 `liveU=1 settleU=.0…`，跳过下一帧 `settle=1 live=0`。`reduced/exporting`完成态/静帧；galaxy `mix≥.48`隐藏；回聚恢复；`dim`衰减。`getState().presence`不是进度，请用uniform值。
- **实拍**：[星坛细节四幕](media/altar-film-sheet.jpg) · [完整入场六幕](media/intro-film-sheet.jpg)（来自v1.3.1最终本地QA真实截图，无灯饰）。

### 3.3 鎏金星鹿（保留）与已移除灯饰（v1.3.1）

- **鹿**：`js/winter-fauna.js` 重画，保留相机空间CanvasTexture→Sprite、投影/viewOffset、质量/Fade/reduced/dispose、木屋烟窗。主鹿深琥珀玻璃底(上.88→.7)+四层金线（柔和暖光边→深青铜衬底→香槟金渐变主线→浅金内芯）花丝、灯珠、莓红缎带；雄鹿/小鹿主位，doe/far缩小减淡。wide stag .792/.756/.184、fawn .942/.825/.09、doe .872/.742/.062 α.56、far .729/.735/.046 α.46；portrait mini stag .916/.676/.058、fawn .076/.623/.041。`FAUNA_SUMMARY.version=1.3.0`、wide deer[4,3,2]/cabins[3,2,1]。实拍 [金鹿/灯村近景](media/gilded-deer.png)。
- **灯饰移除**：v1.3.0的 `js/winter-lanterns.js`、对应测试、import/实例/update/quality/debug引用全部删除；`__starlit` 中不存在 `winterLanterns`，camera children无名为lantern的对象（QA专门断言并通过）。WebGL运行时纹理数44→38。页面、桌面/手机截屏、两版明信片和两版短片均无提灯/挂灯；背景串灯山路仅是 `valley-sky` 静态画布的一部分，没有另建灯饰节点或额外贴图。

### 3.4 极光松林灯谷背景

- `js/valley-sky.js` 重写，公开 `paintValleyBackdrop(canvas,{quality,seed})` / `createAuroraOverlay({THREE,camera,quality,seed})->{mesh,update,setQuality,dispose}` 保持。删除尖峭冰峰；新画布5条集中极光薄绸、纸雕圆润远山/雪丘、多雾冷杉林、右侧暖窗灯村（横屏4静态木屋+侧殿教堂+远灯屋，竖屏独立布局5屋+钟塔）、横屏串灯路径三段（village x≤.752 / approach x≥.832极暗 / ridge x≥.968极右）、暗角纸纹与标题/树湾/倒计时压暗。
- **鹿区净空**：`zones.deer`宽区+stag/doe/fawn子区；`deerFade` stag盒内硬0；雪面暖调/暖雪纹/雪晶/波光/暖池按区衰减；串灯逐采样点不进入stag(.758–.82,.58–.77)/doe/fawn盒。主径halo/tint再降近半避免金色烟雾，近景实拍鹿角/莓红结/灯珠在冷暗雪上清楚。
- **竖屏**：独立雪丘/极光/屋舍/灯路构图；390×844无横向溢出、HUD与星屑0相交；截图 [手机主视觉](media/hero-mobile.png)。
- **性能/确定性**：同seed离线录制逐字节一致，宽/高/低及1920×1200、2400×1500、1440×900、1350×1688、390×844、887×1920、1920×1080绘制参数合法；静态只在resize/换档/导出重绘。真实浏览器整机性能见§1。

## 4. 真实 Chrome 自动化验收范围（120项）

最终 `scripts/qa.mjs` 实际走完同一Chrome的桌面/手机/首访/减弱动效/假摄像头上下文：

- 启动/装载：10原创示例、六键工具栏、高画质82k单缓冲树、1,700星芒、28球/12心/8结、星坛高画质12.8k steady且父级为scene、7 camera-space fauna actor、aurora/fauna/ribbon/fireworks/starSnow/starAltar挂载及无`winterLanterns`/无灯饰camera子节点；无runtime错误；初始高画质实测帧率见 §1。
- 原有回归：手放烟花、星屑点按入shader/localStorage、拖拽到精确高度、两层持久、恢复原色、点击照片/翻页/Esc、捏合放大2.68×/释放回位/按住不重开3条、空愿望/提交/重读/刷新、上传/改说明/持久化/单张删除/IndexedDB清行/示例恢复、声音手势启动/暂停、自动环绕偏好、三档切换。
- v1.5手势：真实渲染器里先按住OK捏住打开一张（原focus逻辑）；等140ms armed后±.01抖动、纵向.20都保持同张不翻；保持捏住手腕向左移.20→下一张，继续左移不连翻；释放把新照片归位；重来左切→停稳再右移.18→回上一张再释放；翻页后pinchFocus owned始终等于当前显示照片；张手横向.20不切；实际DOM读取guide的三path/闭O环/18px/1.55px/方向文案，全部通过。
- v1.6手势诊断：真实页面中默认折叠；前面真实模拟手势帧后累计捏住帧，记录翻页3次；`toggle` 展开后文本5行，包含采样/原始稳定捏住帧/滑动阶段/已翻次数，随后关上不影响其它回归。手机390×844额外实测details/widget无横向溢出（见§1.3）。新OK感知/时序/轨迹由288项Node测试与真实渲染器结合验证；Chrome测试的模拟流只给稳定gesture标签，不冒充真人MediaPipe轨迹。
- v1.7题字与日期（+26项，详见§1.4）：新上传默认空标题/文件日期/默认日期及 IndexedDB 首写字段；管理区标题与日期分别编辑、刷新独立保留；放大信息条编辑按钮与预填信纸弹窗、不收起照片；非法五位年份内联报错不保存；取消/Esc 不改且焦点回到编辑；恢复默认/清空日期/28 码点 emoji 上限；自定义标题日期保存后拍立得 CanvasTexture 重绘、信息条与管理区即时同步；捏住手势拥有照片在弹窗期间不被手离开抢关；390×844 信息条、弹窗、管理区不溢出；旧 IDB 三类记录迁移及二次刷新幂等；删除用户照片前真实导出带自定义题字的单照片 HTML 并从 `file://` 打开核对只读与无编辑入口；原离线礼物恢复独立标题/日期并隐藏/拒绝编辑。
- v1.8.1 终章俯视与上限（+3项，详见§1.6）：横版10张+有愿望短片 phase 探针在 finale 0.1/1.0/2.15/4.2s采样：极角约85.9°→57.5°→24.293°→24.293°，半径比1.002→1.105→1.228→1.228，flat后mix1/filmWish0，azimuth继续缓转约-3.7°；竖版同套探针得24.293°/1.228且保持；相册计数显示1 / 16。导出面板提示文字期望更新为“最多16张”。这3项与v1.8.0的117项合计120项。
- v1.8短片与明信片（10项重写/新增，详见§1.5）：导出面板六卡（两张横版、竖版、两版短片、HTML）；横版·圣诞树与横版·星河 2400×1500 PNG、竖版仍 1350×1688 PNG；从 galaxy 模式导出三张后 live 仍 galaxy 且无 scatter pulse/uFlash；横版短片全相位探针（星坛 live+树生长中 → 8.4s 照片段 slot 1.697/hold .58/25.37s → 愿望 2.35s → 终章 5.4s/total 38.42s，含俯视转平详见上条）与 38.4 秒下载；竖版短片同套探针与下载；无愿望时导出面板 37.1 秒；其余 107 项 v1.7 回归全部保持。
- v1.3 散开：mix≈.2/.5/.94/1检查星坛/鹿/挂饰退出；星海截图/强制流星；折返回星海；回树halos0/ornaments true/mix0/星坛steady/鹿可见/同一缓冲82k+30k。
- 质量同切：high→balanced后points43,000、boughs16,000、altar8,200、fauna actors5，errors=[]。
- 三类新规格真实下载：横版·圣诞树 / 横版·星河 / 竖版三张 PNG、横竖两版 38.4 秒档 MP4、自包含 HTML 与编辑后单照片礼物落盘；两版短片状态与完成提示均为 38.4 秒/10 张回忆，成片实测约 38.38–38.42s；HTML结果卡显示图片/音乐/大小并可预览；Esc后renderer live。（v1.7 的 21.5 秒档历史数据见§5。）
- 手机390×844：无横向溢出；工具栏在视口内；43k/16k/星坛steady；8星屑全屏内0压HUD；底部sheet/wish/export在视口；0错误。
- 手机入场：约3.2s星坛live、points43000；跳过按钮可达无溢出；Esc后完整hero；0错误。
- 首访入场：0.95s隐藏UI/照片0/树未起/altar live无ripple/wake/settle；随后1.62/2.35/3.55/4.25/5.0/6.15/7.35s采样并保存截图；7.0s后标题/工具栏可见；intro1星坛steady；重播后live且UI等待；跳过下一帧steady；同会话重访自动跳过；0错误。
- 减弱动效：`reducedMotion:"reduce"`下intro1、altar steady/reduced/time0/settleU1/liveU0、鹿/枝羽在场且自动选balanced（43,000/16,000/8,200）；0错误；截图 `artifacts/screenshots/17-reduced-motion-1440.png`。
- 假摄像头：本地MediaPipe加载、640×480预览、按钮/隐藏、关闭释放轨道/销毁tracker、0错误（未采真人轨迹）。
- 离线HTML礼物：通过`file://`打开刚从正常站真实导出的文件（Chrome fake-camera同实例新页），确认boot ready/visionReady/photos10、无外网请求；只读DOM边界；真实照片focus→next→close、随机抽出→放回；已有愿望只读不改；内嵌原曲点击播放；`#btnCam`主动开启后嵌入模型运行videoW640并再关闭；全流程giftErrors0/giftExternal0。另由ignored探针真实重测12照片+自定义WAV的整个导出/离线播放链路（见§2.1）。
- 额外手机视口实测（ignored探针）：同一最终HTML在390×844 `isMobile`打开，scrollWidth=390无横向溢出，收礼底部sheet占x6..384/y207..764，抽一张/放回去两键各166px在屏内且可见，upload/advice均不存在，0错误；截图 `docs/media/v14-gift-mobile.png`。

原始报告原件最终存 `docs/qa-report.json`；本机最终日志 `artifacts/qa-local-v181.log`，公网日志 `artifacts/qa-public-v181.log`；实拍 `artifacts/screenshots/01…18`（ignored），导出 `artifacts/deliverables/`（ignored）；v1.5手势指南在 `docs/media/v15-gesture-guide.png`，v1.6手势诊断在 `docs/media/v16-gesture-diagnostics*.png`，v1.7题字实拍在 `docs/media/v17-photo-meta-*.png`，v1.8成片实拍在 `docs/media/v18-postcard-tree.jpg`、`v18-postcard-galaxy.jpg`、`v18-export-panel.png`、`v18-film-entrance.jpg`、`v18-film-wish.jpg`、`v18-film-finale.jpg`，v1.8.1成片实拍在 `docs/media/v181-film-tilt.jpg`、`v181-film-flat.jpg`、`v181-film-portrait-tilt.jpg`、`v181-film-portrait-flat.jpg`、`v181-preview-counts-10-12-14-16.jpg`。自定义音乐/12张与24张边界验证报告在 ignored `artifacts/gift/custom-12-report.json`、`artifacts/gift/` 的录屏（v1.4/v1.5 历史探针，v1.8.1已限16张未重跑）；正式 QA 报告包括最终本机/公网 120 项。

## 5. 导出实测（v1.4.0 基线；v1.5.0 回归导出沿用相同管线）

| 产物 | 尺寸 / 时长 / 帧率 | 编解码 / 大小 |
| --- | --- | --- |
| 明信片·横版 | **2400 × 1500 PNG** | 5,081,461 B（约5.08MB）；标题/愿望/边线/品牌 |
| 明信片·竖版 | **1350 × 1688 PNG** | 3,223,787 B（约3.22MB）；独立竖构图，左侧金鹿/右侧村落/星坛前弧 |
| 星动短片·横版 | **1920 × 1080，21.423500 s，30000/1 fps** | H.264+AAC，29,425,229 B（约29.43MB）；10张逐张展示，完成提示21.5秒 |
| 星动短片·竖版 | **1080 × 1920，21.417938 s，60000/1001≈59.94fps** | H.264+AAC，29,896,316 B（约29.90MB）；10张逐张展示，完成提示21.5秒 |
| HTML 回忆礼物·单文件 | **schema starlit-gift/1，内嵌10张示例、原创音乐、Three/MediaPipe/模型** | 26,647,225 B（约25.4MiB）；用`file://`打开正常、无外链 |

- [新明信片横版](media/postcard-landscape.jpg)/[竖版](media/postcard-portrait.jpg) 由本次实际下载PNG转JPG展示；[短片横版抽帧](media/starfilm-landscape-sheet.jpg)/[竖版](media/starfilm-portrait-sheet.jpg) 取本次最终MP4约0.9/2.95/9.3/13.0/15.5/20.2s六幕：树→逐张照片放大/停留/飞回→星河→归树→愿望。额外实测12张与上传WAV时HTML约26.0MB、短片23.3s档31.3MB且离线声音正常；24张时长32.872s由单测锁定。录制帧率/大小随机器与随机星点/烟花瞬间略有差异，时长/编解码/尺寸稳定；连续导出第二段有音轨回归通过。
- v1.5.0本机最终回归仍实际导出全部五件：两版明信片、两版约21.5秒档短片（29,313,543 / 29,820,922 B）与带新OK图标/翻页逻辑的HTML **26,652,433 B**；同一Chrome通过84/84。以上v1.4.0基线表用于说明导出规格，v1.5未改导出管线。
- v1.6.0本机最终回归仍实际导出全部五件：两部短片29,599,923 / 29,877,184 B，带新识别/轨迹/诊断的HTML **26,660,547 B**；同机85/85。导出管线未改，阈值/滑动/诊断仅在浏览器内运行。
- v1.7.0本机最终回归未改导出管线/规格：两版明信片 **5,109,843 / 3,195,810 B**；两版约21.5秒档短片 **29,582,114 / 29,870,319 B**（FFprobe 21.418021 / 21.417938 s，H.264+AAC，1920×1080 / 1080×1920）；HTML 回忆礼物 **26,670,887 B**；另真实导出单张自有照片＋自定义题字/日期的离线 HTML **25,223,858 B**，`file://` 打开核对只读；同机 111/111。
- v1.7.0 公网最终实测（FFprobe）：明信片横版 **5,136,384 B**、竖版 **3,333,024 B**；短片横版 **1920×1080，H.264+AAC，21.429500 s，29,709,514 B**、竖版 **1080×1920，21.418063 s，29,819,570 B**；HTML 回忆礼物 **26,670,177 B**；编辑后单照片礼物 **25,223,156 B**。体积/录制起止随随机星点、烟花与压缩略变，规格稳定。
- **v1.8.0 本机最终实测**：[横版·圣诞树明信片](media/v18-postcard-tree.jpg) **2400×1500 PNG，5,313,605 B**；[横版·星河明信片](media/v18-postcard-galaxy.jpg) **2400×1500 PNG，6,636,592 B**；竖版明信片 **1350×1688 PNG，3,142,852 B**（原设计不变）；[短片横版](media/v18-film-finale.jpg) 1920×1080 H.264+AAC，FFprobe **36.616733 s / 49,958,762 B**；短片竖版 1080×1920 H.264+AAC，**36.628667 s / 50,310,332 B**；HTML 回忆礼物 **26,679,821 B**；编辑后单照片礼物 **25,232,805 B**。另抽帧目检 [入场](media/v18-film-entrance.jpg)/[愿望星](media/v18-film-wish.jpg)/[星河终章](media/v18-film-finale.jpg)。10 张示例、有愿望；无愿望 35.27s 由单测+面板元信息验证。
- **v1.8.0 公网最终实测**（FFprobe）：明信片横版·圣诞树 **5,315,669 B**、横版·星河 **6,614,544 B**、竖版 **3,142,871 B**；短片横版 **1920×1080，H.264+AAC，36.619333 s，49,927,382 B**；竖版 **1080×1920，H.264+AAC，36.629900 s，50,265,624 B**；HTML 回忆礼物 **26,679,135 B**；编辑后单照片礼物 **25,232,103 B**。体积/时长随随机星点、烟花与录制起止略变，规格稳定。

- **v1.8.1 本机最终实测**：[横版转平定格](media/v181-film-flat.jpg)等见§1.6；明信片横版·圣诞树 **5,317,695 B**、横版·星河 **6,638,019 B**、竖版 **3,144,705 B**（均为 PNG，尺寸未变）；短片横版 **1920×1080，H.264+AAC，38.378208 s，52,204,278 B**；竖版 **1080×1920，H.264+AAC，38.397433 s，52,684,697 B**；HTML 回忆礼物 **26,681,347 B**；编辑后单照片礼物 **25,234,347 B**。额外16张真片探针横版 **45.554633 s / 57,830,688 B**（无用户愿望；见§1.6）。
- **v1.8.1 公网最终实测**（FFprobe）：明信片横版·圣诞树 **5,318,487 B**、横版·星河 **6,672,221 B**、竖版 **3,139,514 B**；短片横版 **1920×1080，H.264+AAC，38.417200 s，52,274,111 B**；竖版 **1080×1920，H.264+AAC，38.396300 s，52,818,368 B**；HTML 回忆礼物 **26,680,645 B**；编辑后单照片礼物 **25,233,645 B**。体积/录制起止随随机星点、烟花与压缩略变；时序/构图稳定。

## 6. 视觉反馈、处理与局限

- **v1.4 礼物页取舍**：这是自包含 `file://` 单页，为离线手势嵌入SIMD版 MediaPipe wasm与模型（合计约17.2MB原始/编码后更大），因此空壳也约25MB；照片多/自定义音乐大时还会增加。收礼页只读是用户明确要求：上传入口、新愿望/删除、文字/手写说明编辑、再次导出都关闭；已有愿望阅读、照片翻看/放回、手势、音乐、场景/体验偏好保留。普通站送礼者端仍可编辑上传；只读礼物不能恢复编辑（需回原站），这是有意的边界。
- **v1.4 内嵌自定义音乐**：只带导出时 `music.mode==='file'` 的当前本地曲；若此前调用过内置配乐/导出短片/刷新而回到内置模式，则只带内置原创曲。原站自定义音乐仍不持久，刷新不保留；只有写进HTML的那一份随文件走。未支持选择多首/在线曲库；无音频自动播放（浏览器要求用户手势）。礼物页保留原创SFX；自定义曲播放时部分交互声效沿用现有Music规则。
- **v1.4 短片边界**：最多24张全部展示；不截断>10。总时长随张数增加，24张约32.9秒且录制实时等待更久（低端设备可能更慢，需保持前台）；若希望10秒旧节奏可在选择前少放照片，页面已给建议10张。纸卡可能因照片长宽比而宽度不同（横图宽、竖图窄而高），都contain不裁切。胶片非动画电影/转场仍受30fps浏览器录制与VFR起止几十毫秒抖动影响。手机录制按钮仍为旧支持，v1.4仅本机Chrome1440实拍横竖；未逐一在低端手机实测约33秒录制。
- **灯饰判断**：v1.3.0 的独立灯由 `winter-lanterns.js` 用Canvas2D画在贴图上，再作为相机空间Sprite叠加；即使有雪帽/窗框/玻璃渐变与呼吸光，也缺真实受光面、透视变化、地面反射，用户实测观感“像贴图、很丑”。这不是靠继续调色或加细节能解决的方向；v1.3.1 直接删除，不加替代灯。保留的暖意是背景木屋暖窗、静态串灯点光、雪面暖色反光、金鹿暖白灯珠与莓红丝带。
- **独立审片**（v1.3.0时期只读审片）：确认星坛与极光灯谷方向成立、世界层次/材质/光提升；早期指出星坛糊白、鹿区串灯抢轮廓、灯饰/枝羽造型等，其中星坛聚形、串灯净空、鹿v2已调整；v1.3.1采用用户最终审美裁定移除灯饰。对“发光粒子针叶不是真实深绿实体枝、鹿偏镂空线框珠宝感”的取舍已在§3.1/3.3说明，不宣称写实/AAA。
- **未测范围**：真实手部轨迹未实采（手势识别核心未改，v1.2.1捏合回归仍通过）；普通站Chrome/Edge桌面扩展已验，但Firefox/Safari/iOS及无SIMD浏览器的HTML礼物手势未逐一验；390×844普通站移动实测，最终v1.4礼物离线页功能实测在Chrome1440；未逐个在手机真实录制24张。性能为RTX4060 Laptop无锁帧headless rAF实测，前台刷新率/低端集显/4K/后台标签可能更低，自动档先降DPR。
- **2.5D/插画取舍**：背景与暖窗为固定屏幕构图/相机对齐的绘制层，不随环绕产生世界视差；金鹿为原创Camera-space Sprite（7–9fps重绘），不是3D骨骼，不在雪地行走；星坛外环r6.05手机两侧只留前弧；极端超宽/折叠屏未逐一调校；旧 `docs/media/demo.mp4` 仍为v1.0未重录。
- **v1.7 题字边界**：旧记录只有 `{id,blob,caption,added}`，原日期若已被自定义标题覆盖无法找回，只能以 `added` 上传日兜底；迁移惰性在内存中完成，编辑后才回写新字段，结果幂等（显式空 `date:""` 不会被再次迁移）。输入先更新内存与界面再等待 IndexedDB 写入（首个 `await` 前快照已固定），写入失败只 toast 提示；立即关页存在写入未完成可能。按码点 28 截断不拆分 UTF-16 代理对，但 ZWJ 组合 emoji 序列仍可能被码点边界切开。未在 Firefox/Safari/iOS 上逐一实测原生日期控件/信纸弹窗的布局；无真实用户数据采集。
- **v1.8 成片边界**：短片为浏览器实时录制，片长增加意味着导出等待增加：10 张有愿望约 36.6s，无愿望 35.3s；24 张约 55.7/54.4s；仍需页面在前台。无愿望短片路径未额外真实录制（仅纯时间线 + 面板 35.3s 元信息检查），有愿望路径本机/公网各录制两版；未逐一真机录制 1/3/12/24 张。开场 8.4s 复用了主站入口的全部真实模块，带 `prefers-reduced-motion` 时普通页面仍跳过入场，但**录制成片仍包含完整入场**（电影是用户主动导出的成品）。横版明信片是专门摆拍的确定帧（固定机位、固定烟花/流星年龄），不是用户当时页面的原样截图；若用户刚改过标题/愿望/照片，导出卡片读取的是保存时的最新内存内容。已抽帧目检本机/公网横版成片及竖版终章/入场，未在 Firefox/Safari/iOS 真实录制/导出；竖版明信片不改视觉，仅共享状态重置/恢复。
- **v1.8.1 终章边界**：见§1.6末“诚实边界”。要点：上限16后不再声称24张全展示；旧本地>16张保留但阻止新增/短片/HTML导出直到取下至16；旧HTML礼物仍可只读读取至24；10/12/14/16四档视频是预览副本（无愿望、12+含6张预览变体），正式QA仍只录10张有愿望横竖两版；16张正式探针用16张同一测试图副本且仅横版；终章俯视粒子未单独增强，照片和光环全部在框内但比横铺时小一圈是已知取舍。旧v1.4/v1.8关于“最多24/24张时长”的句子为历史版本描述，以本§与§1.6为当前行为。
- **历史**：v1.8.1本机/公网120/120、Node341/341；v1.8.0本机/公网117/117、Node338/338；v1.7.0本机/公网111/111、Node314/314；v1.6.0本机/公网85/85、Node288/288；v1.5.0本机/公网84/84、Node264/264；v1.4.0本机/公网80/80、Node233/233；v1.3.2 Node178/178、Chrome本机/公网72/72；v1.3.1 Node177/177、Chrome72/72；v1.3.0本机/公网72/72、Node191/191（含已移除灯饰）；v1.2.1 63/63、Node101/101；v1.2 60/60、84/84；v1.1 51/51。旧回归均保留并纳入本轮120与341。

## 7. 复现命令与公网部署复验

```powershell
npm install            # 开发/QA需要 playwright-core + esbuild；日常页面运行不需要
npm run check          # 25模块
npm test               # 341项
npm run check:gift     # 确认 js/gift-runtime.bundle.js 与当前源一致
npm run build:gift     # 改 gift 运行时/app 后重新生成（不要手改 bundle）
npm start              # 只开一个本地服务，http://127.0.0.1:4173；测完关闭
node scripts/qa.mjs    # 单个主Chrome；含两版38.4s短片真实录制、三张明信片、离线礼物等，约5–6分钟
```

公网复验不需本地服务：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`，完成后把最终公网 `artifacts/qa-report.json` 复制到 `docs/qa-report.json`。截图/下载均写 `artifacts/`（ignored）。设计说明：[DESIGN.md](DESIGN.md)。交接：[HANDOFF.md](../HANDOFF.md)。

### 7.1 v1.4.0 公网历史复验（归档）

- **部署**：v1.4.0 发布提交 `a50d54119c9371ce89032150545182cf496f64dd`（`feat(v1.4.0): add self-contained HTML memory gift and photo-by-photo starfilm`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51103683240** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51103683240>）。
- **线上资源核对**：无本地服务读取公网 `package.json` 为 **1.4.0**；`js/film-showcase.js`、`js/gift-export.js`、`scripts/build-gift-runtime.mjs` HTTP200；重新下载公网 `js/gift-runtime.bundle.js` 为完整 **1,601,627 B**，SHA256 `8a582e4f7fd2dd03cc141e3ea04b52dc05cfb1365846a8516505dd9869a5f10a` 与本机commit产物一致（首次 curl max-time25只读了1.24MB被截断，加长后完整并哈希相等；浏览器公网导出也自行校验runtime特征/实际成功）；本机4173端口空闲。
- **公网自动验收**：**80 / 80通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors`全空（长度0）；公网headless rAF **224.8 fps**（RTX4060 Laptop ANGLE D3D11）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-22T16:08:27.058Z`。公网正常站成功导出两版10张21.5秒档短片/明信片/HTML，并把该公网导出的真实HTML从`file://`打开：boot ready、10张照片、只读边界、抽翻放、已有愿望只读、内嵌原创音乐、主动开启嵌入模型摄像头、零外部请求与零错全部通过。
- **公网最终导出实测**（FFprobe）：明信片横版 **2400×1500 PNG，5,079,719 B（约5.08MB）**；竖版 **1350×1688 PNG，3,222,651 B（约3.22MB）**；短片横版 **1920×1080，H.264+AAC，21.418125 s，29,512,532 B（约29.51MB）**；竖版 **1080×1920，H.264+AAC，21.417938 s，29,847,581 B（约29.85MB）**；HTML回忆礼物 **26,646,615 B（约25.4MiB）**。体积随随机烟花/星点瞬间、压缩与编码波动略变；尺寸/时长档/编解码稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md` 并提交推送；此后不改产品代码。本轮新增HTML礼物与逐张照片短片，未改其他场景视觉。

### 7.2 v1.5.0 公网历史复验（归档）

- **部署**：v1.5.0 功能提交 `e520799a291141db87b54066fa92c74579c53fbb`（`feat(v1.5.0): add OK pinch wrist-slide photo browsing and redraw gesture icon`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51114920534** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51114920534>）。
- **线上资源核对**：公网 `package.json` 为 **1.5.0**；`js/gesture-swipe.js` HTTP200（23,491 B，SHA256 `5d9e7c24…83c30`，与冻结模块一致）；重新完整下载 `js/gift-runtime.bundle.js` 为 1,606,060 B，与本机提交产物逐字节相等，SHA256 `6ef2941386884ddb7a52381cf02f930e2416a3a65de1a2efe4b71d89a583349b`；含35模块/新图标/新翻页代码。本机4173端口空闲。
- **公网自动验收**：**84 / 84通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors`全空（长度0）；公网headless rAF **214.9 fps**（RTX4060 Laptop ANGLE D3D11）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-22T16:55:34.139Z` UTC。公网实际DOM/渲染器读到新图标3path闭O环/18×18/1.55与完整方向指南，以及向左下一张/向右上一张/单次滑动/rearm/释放归位/张手不误触全通过；两版短片、明信片、HTML礼物和离线file://全链路继续通过。
- **公网最终导出实测**（FFprobe）：明信片横版 **2400×1500 PNG，5,079,070 B（约5.08MB）**；竖版 **1350×1688 PNG，3,212,151 B（约3.21MB）**；短片横版 **1920×1080，H.264+AAC，21.441100 s，29,587,746 B（约29.59MB）**；竖版 **1080×1920，H.264+AAC，21.417938 s，29,872,978 B（约29.87MB）**；HTML回忆礼物 **26,651,683 B（约25.4MiB）**。体积随随机烟花/星点瞬间与压缩略变；尺寸/时长档/编解码稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md` 并提交推送；此后不改产品代码。本轮仅改手势图标/指南与捏住期间横滑翻照片，未改原捏合阈值、张手/握拳和场景视觉。

### 7.3 v1.6.0 公网历史复验（归档）

- **部署**：v1.6.0 功能提交 `dfa4d16a06012688c89279baaa06ed811da6b544`（`feat(v1.6.0): make OK pinch and wrist-slide photo browsing more responsive`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51127620819** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51127620819>）。
- **线上资源核对**：公网 `package.json` 为 **1.6.0**；`js/gesture-core.js` HTTP200 29,421 B，`js/gesture-swipe.js` HTTP200 43,808 B；重新完整下载 `js/gift-runtime.bundle.js` 为 **1,613,182 B**，与本机提交产物逐字节相等，SHA256 `ab46e3439d24f7ac36eab813f1848e989786f056f7a8d46d5c83945ed20328b9`；含35模块/新 OK识别/手腕轨迹/诊断；本机4173端口空闲。
- **公网自动验收**：**85 / 85通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors`全空（长度0）；公网headless rAF **218.4 fps**（RTX4060 Laptop ANGLE D3D11）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-22T17:52:17.234Z` UTC。公网实际DOM/渲染器上原 OK图标、指南、模拟捏住向左/右翻、防抖/防反翻/张手不误触全部通过；诊断默认折叠、累计捏住帧并记录3次翻页；两版短片、明信片、HTML礼物和离线file://全链路继续通过。
- **公网最终导出实测**（FFprobe）：明信片横版 **2400×1500 PNG，5,080,127 B**；竖版 **1350×1688 PNG，3,235,243 B**；短片横版 **1920×1080，H.264+AAC，21.417292 s，29,514,138 B**；竖版 **1080×1920，H.264+AAC，21.396792 s，29,810,693 B**；HTML回忆礼物 **26,659,833 B（约25.4MiB）**。体积/时长随随机烟花与录制起止略变，规格稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md` 并提交推送；此后不改产品代码。本轮只升级手势识别特征/时序/手腕轨迹/诊断，未改场景视觉、张手散星河/旋转、握拳聚树与导出管线；没有采集用户真人视频，真机手感可用设置里的本地诊断继续校准。

### 7.4 v1.7.0 公网历史复验（归档）

- **部署**：v1.7.0 功能提交 `b3969730a747c35b7899c3d5d8b85e5db73d4135`（`feat(v1.7.0): make photo titles and dates editable and persist them separately`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51352552466** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51352552466>）；公网 `package.json` 确认 **1.7.0** 后才运行公网 QA，本机 4173 端口已空闲。
- **线上资源核对**：公网 `js/photo-meta.js` HTTP200 **7,036 B**；重新完整下载公网 `js/gift-runtime.bundle.js` 为 **1,620,388 B**，与本机提交产物逐字节相等，SHA256 `e4690279ae2abe3e8e3e32273740417e676fc7bba04ec59dc8f3f3fe41b3dde1`；含 36 模块与标题日期逻辑。
- **公网自动验收**：**111 / 111 通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors` 全空（长度 0）；公网 headless rAF **220.8 fps**（RTX4060 Laptop ANGLE D3D11，仅供参考）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-23T14:15:25.162Z` UTC，与 `artifacts/qa-report.json` SHA256 均为 `c5ade439a7e9cdc5e466d50833a5d174d374e41444125188b5282ae7343a0eaf` 一致。公网真实走通默认/编辑/重置/清空日期/取消/刷新持久化、旧 IDB 记录迁移、390px 手机、手势弹窗并发，以及带自定义题字的单照片离线 HTML 在 `file://` 打开只读。
- **公网最终导出实测**（FFprobe）：明信片横版 **2400×1500 PNG，5,136,384 B**；竖版 **1350×1688 PNG，3,333,024 B**；短片横版 **1920×1080，H.264+AAC，21.429500 s，29,709,514 B**；竖版 **1080×1920，H.264+AAC，21.418063 s，29,819,570 B**；HTML 回忆礼物 **26,670,177 B**；编辑后单照片礼物 **25,223,156 B**。体积/时长随随机烟花与录制起止略变，规格稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md`、`docs/DESIGN.md` 并提交推送；此后不改产品代码。本轮只改照片标题/日期编辑、独立持久化、旧记录迁移与只读门控 + 版本号/测试/文档；未改 3D 场景视觉、手势阈值/滤波、声音、本地存储键与导出规格。旧 HTML 礼物不自动获得编辑能力，仍保持只读快照；重新导出的新礼物带最新题字/日期且只读。

### 7.5 v1.8.0 公网历史复验（归档）

- **部署**：v1.8.0 功能提交 `2b37ad1dccdbcf39d93105c6ca8f89947c53d9a3`（`feat(v1.8.0): make starfilm entrance and ending cinematic and redesign landscape postcards`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51392586706** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51392586706>）；公网 `package.json` 确认 **1.8.0** 后才运行公网 QA，本机 4173 端口已空闲。
- **线上资源核对**：公网 `js/film-finale.js` HTTP200 **11,368 B**、`js/film-showcase.js` HTTP200 **68,012 B**、`js/photo-meta.js` HTTP200 **7,036 B**、`js/meteor-field.js` HTTP200 **32,133 B**、`js/sky-fireworks.js` HTTP200 **70,934 B**；重新完整下载公网 `js/gift-runtime.bundle.js` 为 **1,629,335 B**，与本机提交产物逐字节相等，SHA256 `9813e47ec2ef25cb4c28c15c1106b5b875b3be81b07641fc598b2e4b2afa9222`；含 37 模块与 film-showcase / film-finale 新逻辑。
- **公网自动验收**：**117 / 117 通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors` 全空（长度 0）；公网 headless rAF **217.8 fps**（RTX4060 Laptop ANGLE D3D11，仅供参考）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-23T17:23:29.311Z` UTC，与 `artifacts/qa-report.json` SHA256 均为 `8a971c04577b6929033b7d08a3b9c264340c588497412d71bb76712735085e57`。公网真实走通短片全相位探针（入场星坛 live/树生长 → 照片段 8.4s 起/slot 1.697/hold .58 → 愿望 2.35s → 终章 3.6s/total 36.62s）、无愿望面板 35.3s、三张明信片（含从星河状态导出无闪光/状态保持）、两版 36.6 秒 MP4 下载与其它全部回归。
- **公网最终导出实测**（FFprobe）：明信片横版·圣诞树 **2400×1500 PNG，5,315,669 B**；横版·星河 **2400×1500 PNG，6,614,544 B**；竖版 **1350×1688 PNG，3,142,871 B**；短片横版 **1920×1080，H.264+AAC，36.619333 s，49,927,382 B**；竖版 **1080×1920，H.264+AAC，36.629900 s，50,265,624 B**；HTML 回忆礼物 **26,679,135 B**；编辑后单照片礼物 **25,232,103 B**。体积/时长随随机烟花与录制起止略变，规格稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md`、`docs/DESIGN.md` 与 `docs/media/v18-*` 实拍并提交推送；此后不改产品代码。本轮只改星动短片时间线/入场/终章、横版明信片构图与导出、竖版短片同步、`film-finale`/`sky-fireworks.launchPreview`/`meteor-field.spawnPreview`、版本/测试/文档；未改主站视觉、手势阈值/滤波、声音、本地存储键与只读礼物语义。交付前已关闭 `threejs` 技能组（见 HANDOFF）。

### 7.6 v1.8.1 公网最终复验

- **部署**：v1.8.1 功能提交 `f14d4c9b714534e07efdef000bab8b09e96dba70`（`feat(v1.8.1): tilt the final scatter into a top-down galaxy and cap photos at 16`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51410684499** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51410684499>）；公网 `package.json` 确认 **1.8.1** 后才运行公网 QA，本机 4173 端口已空闲。
- **线上资源核对**：公网 `js/film-showcase.js` HTTP200 **69,596 B**、`js/film-finale.js` HTTP200 **11,368 B**、`js/app.js` HTTP200 **227,093 B**、`js/i18n.js` HTTP200 **6,647 B**；重新完整下载公网 `js/gift-runtime.bundle.js` 为 **1,630,877 B**，与本机提交产物逐字节相等，SHA256 `342c6af8fa0118be319618c1e0c554be212a99efcef89975ae60eb62f5b91fd5`；含 37 模块与 v1.8.1 终章俯视/16张逻辑。
- **公网自动验收**：**120 / 120 通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors` 全空（长度 0）；公网 headless rAF **220.2 fps**（RTX4060 Laptop ANGLE D3D11，仅供参考）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-23T18:51:13.558Z` UTC，与 `artifacts/qa-report.json` SHA256 均为 `f492c8ab8f40a0c3b8bf863efeb52eb6c97da320408cec23b2970a7bc45f6fe6`。公网真实走通横版/竖版10张有愿望短片的终章相机采样（约85.9°→57.5°→24.293°并保持；半径比约1.228；azimuth继续缓转）、两版38.4秒MP4下载、三张明信片（含从星河状态导出无闪光/状态保持）、37.1秒无愿望面板、相册16张容量与所有其它回归。
- **公网最终导出实测**（FFprobe）：明信片横版·圣诞树 **2400×1500 PNG，5,318,487 B**；横版·星河 **2400×1500 PNG，6,672,221 B**；竖版 **1350×1688 PNG，3,139,514 B**；短片横版 **1920×1080，H.264+AAC，38.417200 s，52,274,111 B**；竖版 **1080×1920，H.264+AAC，38.396300 s，52,818,368 B**；HTML 回忆礼物 **26,680,645 B**；编辑后单照片礼物 **25,233,645 B**。体积/时长随随机烟花与录制起止略变，规格稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md`、`docs/DESIGN.md` 与 `docs/media/v181-*` 实拍并提交推送；此后不改产品代码。本轮只改星动短片的终章镜头/时长/拉远、16张上限与旧相册兼容、HTML礼物写入上限/导出弹窗提示、版本/测试/文档；未改第一次散开、入场、照片段、愿望星、明信片/竖版明信片、主站视觉、手势阈值/滤波、声音、本地存储键与只读礼物语义。交付前已关闭 `threejs` 技能组（见 HANDOFF）。
