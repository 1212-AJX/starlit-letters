# 星愿来信 · 新对话交接（当前 v1.6.0「手势更懂你」）

> 最后更新：2026-12-23 晚间（Asia/Shanghai）。这是**当前有效的精简交接**；详细历史与逐项证据在 [docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[README.md](README.md)，旧版 HANDOFF 全文可从 git 历史查看。新对话先读本文件即可开工，不必重新调研整个项目。

## 0. 给新对话的开场提示

> 先读项目根目录 `HANDOFF.md`，按里面的现状、约束和发布流程继续。当前 v1.6.0 已上线，用户刚反馈“我感觉你修改的很好”。目前没有待办，等我的新问题；先诊断并说明方案，得到我明确同意再修改，不要自动重做或大改。

## 1. 一眼现状（事实，不是计划）

| 项目 | 当前值 |
| --- | --- |
| 本地仓库 | `E:\圣诞树 3D 可交互版本`（Windows 11 / PowerShell） |
| 远端 | `origin` = `git@github.com:1212-AJX/starlit-letters.git`，分支 `main` |
| 线上 | <https://1212-ajx.github.io/starlit-letters/>（GitHub Pages） |
| 版本 | **1.6.0**，`package.json` / `package-lock.json`；功能入口 `appVersion`、`GIFT_APP_VERSION` 都为 1.6.0 |
| 最终产品代码提交 | **`dfa4d16`** `feat(v1.6.0): make OK pinch and wrist-slide photo browsing more responsive` |
| 公网验收文档提交 | **`cb48c9d`** `docs(v1.6.0): record public gesture sensitivity and diagnostics QA`；其后只有交接文档更新 |
| 最新用户反馈 | v1.6 上线并真机体验后，用户说“**我感觉你修改的很好**”；没有提供新的诊断数值，也没有提出待修问题 |
| 最终测试 | `npm run check` 23 模块通过；`npm run check:gift` 通过；**Node 288 / 288**；真实 Chrome **本机 85 / 85、公网 85 / 85**；六类 error 全空、第三方请求 0 |
| 性能 | v1.6 最终完整 QA 高画质 headless rAF：本机 214.9 fps、公网 218.4 fps（参考值，不保证前台） |
| 当前工作树 | 本次交接写入前 `git status --short` 为空；无本地服务、无运行中协作者；threejs 技能组已关闭 |
| 最终报告 | [docs/qa-report.json](docs/qa-report.json)，公网原件生成 `2026-12-22T17:52:17.234Z` UTC，85/85，0 errors |

## 2. 用户偏好与不可忘的约束

- 用户要**做得稳、认真、不着急**，重视真实完成和证据，不喜欢只说计划或夸大“修好了”。回答用中文。
- 用户常要求：**先找问题、给方案，他同意后才修改**。新问题是新的任务，不要因为上一轮授权过就默认可以改；复杂任务要用智能体团队时，每次在当前任务获得明确同意后再开。
- 用户对卡顿敏感：浏览器自动化、本地服务器、多个实例不要乱并发。一个本地 Server、QA 串行、及时清理后台任务；报告可用 `job_output`/`job_list` 查看。
- 常驻技能 `frontend-design`、`impeccable`；3D 相关按需启用 `threejs` 组：`node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs on threejs`，交付前 `off threejs` 并确认关闭。本轮团队 `gesture-core-dev`、`gesture-swipe-v2-dev` 均已完成/冻结；新任务如需团队要重新征得同意。
- 不要为了“优化”重新引入会被用户否决的灯：`winter-lanterns.js`/`winterLanterns`/`lanternIntro` 已在 v1.3.1 彻底删除，用户认为像贴图、很丑。保留现有星坛、粒子枝羽、鎏金鹿、极光松林等视觉与质感，除非新任务明确要求改。
- 不复制参考视频的素材/代码；项目无后端、无账号、无遥测，手部视频只在浏览器内存处理，不上传不保存。
- 用户使用 `E:\圣诞树 3D 可交互版本` 现有源码继续；日常页面运行无需安装依赖，只有 QA/构建需要 `playwright-core`、`esbuild`（devDependencies 已安装）。

## 3. 当前产品是什么

静态单页《星愿来信》：冬夜圣诞树、鎏金鹿、极光松林、星坛、照片、愿望星、音乐、手势与导出。核心既有功能全部保留：

- **照片/回忆**：示例照片与用户上传、标题/说明、拖拽挂树、放大、翻页、释回、导出。
- **愿望星**：写下/取下，愿星与树顶的细线连接，散入星河；桌面与手机可用。
- **手势**（设置里主动开启，默认不自动开摄像头）：握拳聚树；张手散星河、移动手掌旋转视角；**OK 圈捏住放大照片，保持捏住时手腕左移下一张、右移上一张，松开把当前这张放回树**。
- **声音/偏好**：原创音乐/音效、自定义本地上传音乐（仅当前会话）；三档质量、减弱动效、自动环绕。
- **导出**：真实下载横/竖明信片 PNG、逐张照片的星动短片 MP4、自包含离线只读 HTML 礼物。短片时长随张数增加（10张约21.5秒；公式见README）。12张+自定义WAV已实测；24张只测排程（32.872s），不要宣称24张真实录制过。
- **v1.1→v1.5 历史**：v1.3 精修星坛/枝羽/鹿/极光；v1.3.1 删灯；v1.3.2 修流星拖尾方向；v1.4 离线HTML礼物+逐张星动短片；v1.5 重画 OK 手势线稿图标+手腕横滑翻照片。细节看 docs/QA 与 git history。

## 4. v1.6 手势实现（最可能继续改的部分）

### 4.1 数据流与关键文件

```
MediaPipe HandLandmarker (VIDEO, 1 hand)
  → js/hands.js  HandTracker.processFrame()
  → js/gesture-core.js  describeHandLandmarks() / classifyHandShape() / GestureGate
  → js/app.js onHands(hands)
  → handlePinchFocus(g,cx,cy) 打开/保持/释放照片
  → js/gesture-swipe.js stepPhotoSwipe() 仅在仍捏住放大时读手腕轨迹
  → 状态行/诊断层/已有 focusPhoto + playSfx("paper")
```

- `js/gesture-core.js`：纯函数/单手状态机。
  - `describeHandLandmarks` 旧字段保留：`x,y`（镜像掌心平均）、`pinchX/Y`（拇指食指中点）、`openness`（四指腕→尖平均/掌宽）、`pinch`（拇指尖4↔食指尖8 2D距离/掌宽）、`palmWidth`、`gesture`。
  - v1.6 追加：`wristX/wristY`（landmark 0 镜像）、`supportReach`（中/环/小指腕→尖平均/掌宽）、`extendedSupport`（0..3，满足腕→尖/腕→MCP≥1.35 且 PIP 内角≥160°）、`supportExtended[3]`。
  - **旧通用 pinch** 仍为 `pinchEnter .32 / pinchExit .42`、`pinchMinOpennessEnter 1.52 / exit 1.38`；旧调用没有新字段时完全走旧路径。
  - **新 OK-aware 分支**：`pinch ≤ okPinchEnter .38`（已捏住≤`.56`）且 `extendedSupport≥2` 且 `supportReach≥1.50`（保持≥1.42）→ `pinch`；不要求包含弯曲食指的 openness。握拳支援指不伸不会命中；张手拇指食指距离大不命中。阈值在 `DEFAULT_THRESHOLDS`，切勿无证据继续放宽。
  - **时序**：`pinchEnterHoldMs=100`、`pinchExitHoldMs=200`、`pinchCooldownMs=120` 只用于 pinch 相关；旧 `enterHoldMs160/exitHoldMs140/cooldownMs260/lostResetMs240` 继续给 open/fist/generic。pinch 候选也可在专用冷却后提前提交，不受通用260拖住。
  - OneEuro：原7通道不变；新增 wristX/wristY `{minCutoff:1.6,beta:3.0,dCutoff:1.2}`；没有 wrist 的旧 features 回退滤 x/y。
  - `GestureGate` 保留 `reset()/lost(t)/update(features,t)`；`FEATURE_KEYS` 仍是原7个，新增可选 `wristX/wristY`，不要破坏旧测试手工 features。
- `js/hands.js`：`HandTracker` 输出 hands 包含旧字段以及 `wristX/wristY/rawOpenness/rawPinch/supportReach/extendedSupport`；丢失 coast 帧保留最后检测支撑值。模型配置（原站 embedded gift 两条路径都要一致）：`numHands:1`、`minHandDetectionConfidence:.55`、`minHandPresenceConfidence:.5`、`minTrackingConfidence:.5`，VIDEO + GPU失败回CPU。单测 `tests/gift-export.test.mjs` 锁定了这些值。
- `js/gesture-swipe.js`：v2 纯状态机，API 不变：
  - `PHOTO_SWIPE_DEFAULTS = {armMs:70, distance:.085, stillTolerance:.03, rearmMs:100, cooldownMs:150, axisRatio:1.5, windowMs:360, minVelocity:.12, minConsistency:.6, stillSpeed:.08}`。
  - `createPhotoSwipeState()`；`stepPhotoSwipe(state,{active,x,y,wristX?,wristY?,t},options?) -> {state,turn}`。
  - `active` 必须严格 `true`；左移→`turn=+1` 下一张；右移→`turn=-1` 上一张。真实 tracker 有 wrist 时优先 `wristX/wristY`，否则 fallback x/y。
  - armed 保留≤12样本/360ms历史；3点中值须离锚点≥.085屏宽且横向≥1.5纵向；近期带符号水平速度同向且≥.12；窗口净横向/总路径≥.6。明显竖移/45°斜向不翻，纯竖移可重锚。
  - turn→rearm：近期速度≤.08才算稳定；连续稳定≥100ms且距turn≥150ms后以当前姿态重锚。强制 `stillSpeed<minVelocity`，故能触发翻页的连续速度绝不可能被视为静止：一滑只翻一张、快速返程不反翻；极端慢漂<.12不翻。自定义 options 只改 velocity 时若不改 stillSpeed 可能抛 RangeError，这是有意迟滞约束。
  - 状态含 `phase,anchorX,anchorY,since,stillSince,lastTurn,lastTurnAt,lastT,dx,dy,velocity,direction,history`；history≤36 numbers；不改输入/每帧新鲜对象/坏输入 reset idle。旧 x/y fallback 兼容保留。
- `js/app.js` 接入（grep `stepPhotoSwipe`、`gestureSwipe`、`canPinchFocusNow`、`swipeNotice`）：
  - 先 `handlePinchFocus`，再 `stepPhotoSwipe`；`active = g==="pinch" && !!state.focused && photos.length>1 && canPinchFocusNow()`。张手/握拳/none/手丢失/松开/摄像头关闭/导出/影片/弹窗/未聚焦都不 active，绝不要把 open 传入。
  - 输入 `x:clamp(h.x)`, `y:clamp(h.y)`，有腕时传 `wristX:clamp(h.wristX)`, `wristY:clamp(h.wristY)`；`t=performance.now()`。
  - turn 时取当前 focused 的 index 循环选 next，调用原 `focusPhoto(next)` + `playSfx("paper")`；如果 `hs.pinchFocus.owned===old`，重指向 next（松开释放的是翻到的这一张）；手动打开 yielded `owned=null` 不要改成 own。`swipeNotice` 状态提示；`hs.gestureSwipe` reset 等保持原语义。
- **UI**：`index.html#i-hand-pinch` 三path原创 OK 线稿（闭O环+三指上伸+左下腕），`.legend__ico--pinch svg` 18px/1.55；指南最后一项全宽两行。`gPinch`/`gPinchSwipe` 中英同步。不要退回旧四括号圆点符号。
- **诊断**：`index.html#gestureDiag` details 默认折叠（中英 summary「手势诊断 · 仅本机显示」）；`#gestureDiagText` 由 `js/app.js` 的 `recordGestureDiag/noteGestureDiagLost/renderGestureDiag` 更新，最多140ms一次；`hs.diag` 累计 frames/hand/lost/rawPinch/pinch/transitions/pinchDrops/turns；显示捏距、四指平均、supportReach、extendedSupport、滑相/dx/dy。`__starlit.gestureDiag` 是debug getter。**仅本地内存，无 fetch/上传/持久化；gift-mode隐藏**。`toggleCamera` 开始前 `resetGestureDiag`。用户说新版手感好；若以后仍不适，先请他展开诊断截图读数，按实值调，不要盲改。
- 截图：`docs/media/v15-gesture-guide.png`、`v15-gesture-closeup.png`、`v15-gesture-mobile.png`（图标指南）；`v16-gesture-diagnostics.png`（1440×900 展开模拟OK示例值）、`v16-gesture-diagnostics-mobile.png`（390×844 默认折叠无溢出）。诊断截图数值是模拟手帧，不是用户真实摄像头记录。

## 5. 验证与不能夸大的边界

- `npm test` → **288/288**。明细：原 v1.4/v1.5 全保留；新增 `tests/gesture-pinch.test.mjs` **11** 项（21点合成OK/拳/张手/V/伪OK、旋转镜像不变性、阈值/时序/腕滤波/诊断字段）；`tests/gesture-swipe.test.mjs` 从31重写为 **44**（腕优先/fallback、距离/轴比边界、慢滑.15/s、极慢.1不翻、单帧尖峰、一致性、单次/不反翻/停稳连翻、坏输入/时钟/自定义options、JSON/克隆/确定性、4000帧、fuzz/5000帧定长）。
- `node scripts/qa.mjs` → **85/85** 本机与公网。原84项（新OK图标/指南、模拟手帧左移翻next、继续不连翻、停稳右移返prev、释放归零、张手不误触；真实导出的两版21.5s短片/明信片/HTML离线file://全链路/假摄像头启动与释放/手机/减弱动效/首访等）＋新增1项：诊断默认折叠、累计捏住帧、记录3次翻页、展开≥5行。部分Chrome手势测试仅注入稳定 gesture 标签，不是完整MediaPipe真实轨迹；新几何与时序的细验证在 Node 合成21点测试。
- **未采集用户真人手部视频做逐帧调参**；v1.6默认值来自合成21点、几何/速度约束和真实Chrome合成手势流。用户后来真机体验说改得很好，但没有数字记录；这比之前好，但不是“对所有手型/光照保证”。HTML礼物需重新用1.6导出才带新识别/轨迹/诊断；旧导出仍冻结。
- Bundle：`js/gift-runtime.bundle.js` **1,613,182 B**，35模块，external/dynamic imports 0，SHA256 `ab46e3439d24f7ac36eab813f1848e989786f056f7a8d46d5c83945ed20328b9`。**由 `scripts/build-gift-runtime.mjs` 生成，不要手改**；app/gesture/i18n/runtime相关改动后必须 `npm run build:gift`，之后 `npm run check:gift`。原站不走bundle；离线HTML内嵌bundle，旧HTML不自动更新。
- 本机最终记录：`artifacts/qa-local-v160.log`（generatedAt `2026-12-22T17:46:33.517Z`, fps214.9, 85/85）；公网 `artifacts/qa-public-v160.log`（generatedAt `2026-12-22T17:52:17.234Z`, fps218.4, 85/85），最终已`Copy-Item artifacts/qa-report.json docs/qa-report.json`，公网下载与仓内JSON深比较相等。
- 公网导出（FFprobe）：明信片横 2400×1500 PNG 5,080,127 B，竖 1350×1688 PNG 3,235,243 B；短片横1920×1080 H.264+AAC 21.417292s 29,514,138B，竖1080×1920 21.396792s 29,810,693B；HTML 26,659,833 B。体积随随机粒子/录制起止略变。
- 历史基线（不是当前）：v1.5 Node264/Chrome84，v1.4 Node233/Chrome80，v1.3.x 更低；详见QA。`docs/media/demo.mp4` 还是 v1.0，不是当前视觉。诊断/性能是 RTX4060 Laptop headless 参考；Firefox/Safari/低端手机手势未逐一测。
- 其他旧坑：星坛 `getState().presence` 不能当动画进度，用 uniforms；别为了视觉把星坛环/灯径穿过鹿区，`tests/valley-sky.test.mjs` 会拦；不要重新加灯。gift HTML只读，礼物页隐藏上传/新愿望/编辑/再导出/诊断，照片/已有愿望只读、音乐/偏好/手势保留；内嵌自定义音乐仅导出时当前 file 模式；video24张只排程验证，别虚报实测。
- 关于愿望持久化：主站愿望存 `localStorage` key **`xw-wishes-v1`**，刷新保留是旧设计，不是bug；“加油”这类是用户自己保存的；普通刷新/强刷不会清，主站路径是「许愿」列表→该项右侧「取下」→约3秒内「再点确认」，全站清除数据会连照片/标题/偏好一起清。只读HTML礼物读内嵌payload，不会看这个localStorage；它永远保持导出时快照。以后若用户想改这种持久化/清空行为，先确认他要的是“保留文字只换星星外观”还是“每次清空”，不要擅自改成不保存。

## 6. 发布/继续工作流程（保持单实例、串行）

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
# 更新 docs/QA 的公网 §7（当前是§7.3 v1.6，下一版可加§7.4）、README/HANDOFF 数据；
# docs commit+push 后等该 SHA 的 Pages workflow success，再 curl 公网 docs/qa-report.json 与 docs/qa-report.json 深比较；git status为空
# 收尾：关本地server、关浏览器、node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs off threejs
```

- 等 Pages 可查 Actions API（本项目实际用过：`curl.exe -s -x http://127.0.0.1:17890 https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8`，筛选 `head_sha` 与 `name` 含 pages；代理不可用就换正常网络/浏览器）。v1.6 功能 run `51127620819`，文档 run `51128532355` 均 success；线上 `package.json` 1.6.0，runtime 下载1,613,182 B与本地逐字节相等。
- 每次发版更新版本号需查全：`package.json`、`package-lock.json`、`js/app.js` `collectGiftPayload.appVersion`、`js/gift-export.js` `GIFT_APP_VERSION`、`scripts/build-gift-runtime.mjs` 的stub常量、`tests/gift-export.test.mjs` 多处字面量/断言；重建bundle并复跑。改hand config也要同步gift-export测试。
- QA 的 public metric 不能填本地数据；`docs/qa-report.json` 必须是最终公网原件。临时 `artifacts/` 已 ignored，不提交；文档图在 docs/media 可追踪。
- 版本更新后建议本机/公网各完整跑一次，不并发跑浏览器+服务多个实例；如果 QA 失败先读具体 check（它会把 detail 打出来），区分真实回归还是旧测试期望（如v1.5保真测试需随新逻辑更新）。

## 7. 交接结论

v1.6.0 已完成并上线，用户明确反馈改得好；没有未完成的修复/待部署。后续若是新问题，从**当前干净 main + `dfa4d16` 产品代码 + 本文件**开始即可；先读相关代码与测试、定位原因、保留上述门控与安全边界，再向用户报告方案并等同意。不要重置仓库、不要重做已完成的手势升级、不要重新加已删灯饰，也不要未经同意扩大改动范围。
