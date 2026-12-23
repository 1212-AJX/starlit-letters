# 星愿来信 · 新对话交接（当前 v1.8.0「星河成片」）

> 最后更新：2026-12-24 凌晨（Asia/Shanghai）。这是**当前有效的精简交接**；详细历史与逐项证据在 [docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[README.md](README.md)，旧版 HANDOFF 全文可从 git 历史查看。新对话先读本文件即可开工，不必重新调研整个项目。

## 0. 给新对话的开场提示

> 先读项目根目录 `HANDOFF.md`，按里面的现状、约束和发布流程继续。当前 **v1.8.0「星河成片」**已上线并公网验收：星动短片从真实星坛→圣诞树入场开始、照片放慢、结尾在星河+照片+大标题收住；横版明信片重做成「圣诞树」「星河」两张干净成品卡，竖版明信片保持原设计。目前没有待办，等我的新问题；先诊断并说明方案，得到我明确同意再修改，不要自动重做或大改。

## 1. 一眼现状（事实，不是计划）

| 项目 | 当前值 |
| --- | --- |
| 本地仓库 | `E:\圣诞树 3D 可交互版本`（Windows 11 / PowerShell） |
| 远端 | `origin` = `git@github.com:1212-AJX/starlit-letters.git`，分支 `main` |
| 线上 | <https://1212-ajx.github.io/starlit-letters/>（GitHub Pages） |
| 版本 | **1.8.0**，`package.json` / `package-lock.json`；`appVersion`、`GIFT_APP_VERSION`、build stub、gift-export 测试断言均为 1.8.0 |
| 最终产品代码提交 | **`2b37ad1`** `feat(v1.8.0): make starfilm entrance and ending cinematic and redesign landscape postcards` |
| 验收文档提交 | **`a87c677`** `docs(v1.8.0): record cinematic starfilm, landscape postcard redesign and QA`；随后仅一次交接小提交（记录最终部署证据，只改 HANDOFF） |
| 最新用户反馈 | 用户实测短片/明信片后要求：短片要有完整星坛→圣诞树入场、每张照片稍慢、结尾转到“星河+照片+大标题”（明确不要工具栏）；横版明信片重做成两张干净成品卡（圣诞树放大+原创流星烟花；星河如页面那样子），竖版明信片保留；竖版短片同步横版新节奏。几轮沟通后批准“A + 无愿望缩短版”（有愿望回树亮星并显示最新愿望约 2.35s；无愿望只亮星约 1s），并回复“开始改吧”授权启用 skill 与必要子智能体。 |
| 最终测试 | `npm run check` **25 模块**通过；`npm run check:gift` 通过；**Node 338 / 338**；真实 Chrome **本机 117 / 117、公网 117 / 117**；六类 error 全空、第三方请求 0 |
| 性能 | v1.8 最终完整 QA 高画质 headless rAF：本机 **221.8 fps**、公网 **217.8 fps**（RTX4060 Laptop；参考值，不保证前台）。未重跑独立分档 perf。 |
| Bundle | `js/gift-runtime.bundle.js` **1,629,335 B**，**37 模块**，external/dynamic import 0，SHA256 `9813e47ec2ef25cb4c28c15c1106b5b875b3be81b07641fc598b2e4b2afa9222`；公网下载与本机逐字节相等。由 `scripts/build-gift-runtime.mjs` 生成，不要手改 |
| 当前工作树 | 本次交接写入前干净；无本地服务（4173 空闲）；无运行中协作者；`film-timeline-dev`、`film-finale-dev` 已完成冻结，v1.7 旧子智能体均 inactive 未再调用；**threejs 技能组交付前已 off**（见 §7/§8） |
| 最终报告 | [docs/qa-report.json](docs/qa-report.json) 为最终公网原件，generatedAt `2026-12-23T17:23:29.311Z` UTC，117/117，0 errors，SHA256 `8a971c04577b6929033b7d08a3b9c264340c588497412d71bb76712735085e57`（与 `artifacts/qa-report.json` 同） |
| 发布证据 | Pages workflow `pages build and deployment`：产品 run **51392586706** 对应 `2b37ad1dccdbcf39d93105c6ca8f89947c53d9a3`，completed/success；文档提交 `a87c677dcdafaef653bcc1d251fc5297e591e4c0` 已推，公网 `docs/qa-report.json` 与仓内深比较一致（SHA256 `8a971c…`）、公网 HANDOFF HTTP200；文档 run `51394031373` 在轮询时曾是 in_progress，随后 Actions API 触发限流未取到最终 conclusion，部署结果以公网文件已更新为准。公网 `package.json` 已确认 1.8.0 后跑公网 QA；公网 `js/film-finale.js` HTTP200 11,368 B、`js/film-showcase.js` 68,012 B、`js/photo-meta.js` 7,036 B；本机 4173 端口空闲 |

## 2. 用户偏好与不可忘的约束

- 用户要**做得稳、认真、不着急**，重视真实完成和证据，不喜欢只说计划或夸大“修好了”。回答用中文，突出界面优化和功能成果（前端导向），技术讲解可中英结合但当前交流中文。
- 用户常要求：**先找问题、给方案，他同意后才修改**。新问题是新任务，不要因为上一轮授权过就默认可以改；复杂任务要用子智能体/团队时，每次在当前任务获得明确同意后再开。用户还提醒：**用完的子智能体不要再复用/追加消息，只留当前需要的**；v1.7 的旧子智能体都 inactive，后续新任务按需再征得同意后新建。
- 用户对卡顿敏感：浏览器自动化、本地服务器、多个实例不要乱并发。一个本地 Server、QA 串行、及时清理后台任务；本次发布前已停本地 server、确认 4173 空闲后再跑公网 QA。
- 常驻技能 `frontend-design`、`impeccable`；3D 相关按需热启用 `threejs` 组：`node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs on threejs`，交付前 `off threejs` 并确认关闭。**v1.8 已按约定先启用、交付前关闭**；v1.8 涉及的停用组只有 threejs（是否启用 remotion/ffmpeg：未启用；短片仍为现有 Canvas2D + MediaRecorder，ffprobe 只用于验收）。新任务如需其他 skill 组要按当次授权与声明规则执行。
- 不要为了“优化”重新引入会被用户否决的灯：`winter-lanterns.js`/`winterLanterns`/`lanternIntro` 已在 v1.3.1 彻底删除，用户认为像贴图、很丑。保留现有星坛、粒子枝羽、鎏金鹿、极光松林等视觉与质感，除非新任务明确要求改。
- 不复制参考视频的素材/代码；项目无后端、无账号、无遥测，手部视频只在浏览器内存处理，不上传不保存。照片/标题/日期/愿望只在本机 IndexedDB/localStorage，无云端副本。用户在本机浏览器上传自己的照片不影响开发/测试，测试只用内置 10 张示例或 `tests/fixtures/upload-snow.jpg`；绝不读取/使用用户浏览器里的照片。
- **v1.8 成片约束已被用户明确确认，勿擅自改回去**：
  - 短片（横竖同套节奏）：完整 **8.4s 星坛→圣诞树入场** → N 张照片（放慢：`slot = round3(1.365 + 0.62·exp(-N/16))`，比例 `20% enter / 58% hold / 22% exit`）→ 星河 3.6s → 回树 1.7s → 愿望星段（**有用户愿望 2.35s，显示最新一条非示例愿望**；**无愿望 1.0s，只亮星，不显示任何愿望文字、不拿示例愿望凑数**）→ 星河终章 3.6s。
  - **短片结尾（终章）只保留：星河 + 环绕照片 + Merry Christmas 大标题（实际取 `currentCopy().title`，用户可改名标题）**；不要画底部工具栏、顶部提示、右上倒计时、章节小字，也不画品牌、称呼、副标题、愿望语。用户明确说过“只保留星河+照片+大标题、不要工具栏”，给看网页截图只是做对比。
  - 横版明信片做成**两张独立干净成品卡**：`横版·圣诞树`（树放大、原创流星+烟花、金鹿/极光/窗灯/星坛/礼物保留）与 `横版·星河`（满屏星河+环绕照片+大标题）；都沿用品牌/称呼/标题/副标题/愿望语/细线框，但**不带工具栏/提示/倒计时/章节字**；**竖版明信片（1350×1688）完全保留原设计不动**（用户明确说设计不错）。导出面板三张明信片独立选择、各自下载。
  - 无愿望短片路径目前只在纯逻辑/面板元信息验证，未额外真机录制一条无愿望长片；文档不能宣称录过。
- 不要未经同意重置仓库/改历史/强推；不要重做已完成的手势升级、题字功能；不要恢复 `caption=date` 旧默认；不要重新加已删灯饰；不要未经同意扩大改动范围。

## 3. 当前产品是什么

静态单页《星愿来信》：冬夜圣诞树、鎏金鹿、极光松林、星坛、照片、愿望星、音乐、手势与导出。核心既有功能全部保留：

- **照片/回忆（v1.7）**：示例照片与用户上传、标题/日期编辑、拖拽挂树、放大、翻页、释回、导出。上传默认标题为空（拍立得只显示日期、信息条占位「未命名的回忆」），日期默认文件日期/上传日；放大后信息条「编辑」信纸弹窗与设置→回忆管理区均可改标题（≤28 Unicode 码点）与日期；`defaultDate` 保存、旧记录迁移、清空日期保留、只读礼物隐藏/拒绝编辑。细节见 §5 与 docs/QA §1.4。
- **愿望星**：写下/取下，愿星与树顶细线连接，散入星河；桌面与手机可用。主站愿望存 `localStorage` `xw-wishes-v1`（刷新保留），默认含一条 demo 愿望（`demo:true`，`latestUserWish()` 会排除它）；普通刷新/强刷不清；取下该条需在许愿列表点「取下」约3秒内「再点确认」，全站清除数据会连照片/标题/偏好一起清。只读 HTML 礼物读内嵌快照、不改原站 localStorage。
- **手势（v1.6，可选）**：设置里主动开启，默认不自动开摄像头；握拳聚树；张手散星河、移动手掌旋转视角；OK 圈捏住放大照片，保持捏住手腕左移下一张/右移上一张，松开把当前这张放回树。v1.7 在适配器加“弹窗打开时手势不抢关照片”的保护；v1.8 仅复用了同一入场/镜头，未改阈值/滤波。
- **声音/偏好**：原创 50 秒五声部音乐与 14 个 SFX 全由 Web Audio 合成；自定义本地音乐仅当前会话，不保存不上传；三档画质、减弱动效、自动环绕。短片始终用原创配乐；内嵌自定义曲仍按 v1.4 规则。
- **导出（v1.8）**：三张明信片 PNG（横版·圣诞树 / 横版·星河 / 竖版）、两版星动短片（横 1920×1080 / 竖 1080×1920，真实重放录制 MP4 H.264+AAC，失败回退 WebM）、自包含离线只读 HTML 礼物。旧 HTML 导出仍冻结，不自动更新；重新导出才带新版本/题字/日期与新短片逻辑（gift 不含导出功能）。
- **v1.1→v1.7 历史**：v1.3 星坛/枝羽/鹿/极光；v1.3.1 删灯；v1.3.2 修流星拖尾；v1.4 离线HTML礼物+逐张星动短片；v1.5 OK图标/手腕横滑；v1.6 OK-aware 捏住/手腕轨迹 v2/手势诊断；v1.7 照片题字与日期。细节看 docs/QA 与 git history。

## 4. v1.8 成片实现（最可能继续改的部分之一）

### 4.1 关键文件与 API

- **`js/film-showcase.js`（纯时间线 + Canvas2D 照片卡绘制，v1.8 重写时间线，绘制视觉未改）**
  - 导出常量：`FILM_ENTRANCE_DURATION=8.4`、`FILM_GALAXY_DURATION=3.6`、`FILM_RETURN_DURATION=1.7`、`FILM_WISH_DURATION=2.35`、`FILM_NO_WISH_DURATION=1.0`、`FILM_FINALE_DURATION=3.6`、`MAX_FILM_PHOTOS=24`、`SHOWCASE_ENTER_RATIO=.20`、`SHOWCASE_HOLD_RATIO=.58`、`SHOWCASE_EXIT_RATIO=.22`、`SHOWCASE_START_SCALE=.08`、`SHOWCASE_CHAPTER="II. 把此刻，翻到眼前"`。**已删除旧 `filmClock`/`FILM_BASE_DURATION`/`FILM_OPENING_DURATION`/`LEGACY_*`**；不要再把旧 2.35s opening 或 `10+N*slot` 写回来。
  - `photoSlotForCount(n)=round3(1.365 + 0.62*Math.exp(-n/16))`（n=0→0；1/3/10/12/24=1.947/1.879/1.697/1.658/1.503）。
  - `durationForPhotoCount(n,{hasWish=true})` = `round6(8.4 + n*slot + 3.6 + 1.7 + (hasWish?2.35:1.0) + 3.6)`；有/无愿望 10 张 36.62/35.27s，24 张 55.722/54.372s，0 张 19.65/18.3s。
  - `createFilmSchedule(n,{slot,enterRatio,exitRatio,hasWish})` 返回字段：`photoCount,count,slot,hasWish, entranceStart/End/Duration, showcaseStart/End/Duration, galaxyStart/End/Duration, returnStart/End/Duration, wishStart/End/Duration, finaleStart/End/Duration, totalDuration, tailDuration, enterRatio, holdRatio, exitRatio, phases, items`。`phases` 依次 `entrance`、可选 `showcase`（count>0）、`galaxy`、`return`、`wish`、`finale`，每项 `{id,start,end,duration,sceneMode}`（tree/tree/galaxy/tree/tree/galaxy）；0 张无 showcase phase/items。`items` 首尾相接，最后 end=showcaseEnd。
  - `filmBeatAt(schedule,elapsed)` 返回 phase id/`"ended"`/负值或坏 schedule→`"entrance"`；`isShowcaseTime`/`showcasePhotoIndex`/`showcaseVeilAlpha`/`photoShowcaseState`/`drawPhotoShowcase`/`drawShowcaseChrome`/`getShowcaseLayout` 等原语义保持，使用新 schedule 动态边界。`tests/film-showcase.test.mjs` 37 项锁定。
- **`js/film-finale.js`（v1.8 新增，纯 Canvas2D，零 import/DOM/THREE）**
  - 仅导出 `drawFilmFinaleTitle(ctx,{w,h,portrait=false,title="Merry Christmas",progress=1})`，返回 `{drawn,text,fontSize,font,x,y,width,align,truncated}`。
  - 只对 `title` 调一次 `fillText`；不画品牌/副标题/愿望语/章节/工具栏/提示/倒计时。横版左对齐 `x=round(min(w,h)*.058)`、nominal 字号 `round(h*.135)`，底部安全留白；竖版居中 `w/2`、nominal `round(w*.185)`（超宽按 h 收顶），底部约18%留白。Great Vibes 400、暖白 `#f8f2e7`、暖色阴影；`measureText` 二分缩到 nominal×28% 下限（至少16），再超宽按字素簇截断加 `…`；可选底部38%渐变压暗最高 alpha .20，仅一次 fillRect；progress 0 不画、1 完整、NaN→1；save/restore 配对、ctx 状态还原、坏 ctx/尺寸/标题安全返回。`tests/film-finale.test.mjs` 21 项。
- **`js/app.js` 短片接入**
  - `renderFrame` intro：`filmNow = state.film?.active && filmSequence ? (performance.now()-filmSequence.start)/1000 : null`；有 filmNow 时不走 `introBlocked(state.exporting)` 强制跳过：开头 `filmNow<8.4` 直接写 `state.intro=filmNow/8.4`, `state.introElapsed=min(filmNow,8.4)`, `introLive=true`；之后 `state.intro=1, state.introElapsed=8.4, introLive=false`。`ornamentIntro = introLive ? clamp((ie-5.25)/2.1) : 1`；`ribbonIntro = introLive ? clamp((ie-5.75)/2.0) : 1`；`starAltar.update(introLive?ie:8.4,time,{steady:!introLive,mix,dim,reduced:reducedNow,exporting:state.exporting && !introLive})`；`entranceFx.update(introLive?ie:999)`；`meteorField` 在 `!introLive && (!prefersReduced() || state.exporting)` 时启用；`reducedNow = prefersReduced() && !state.film?.active`（录成片时完整入场不受 OS 减弱动效影响）；`syncIntroUi` 在 filming 期间跳过；film 的 controls `autoRotate = !introLive`、enabled=false。live 首访/重播/跳过/reduced 的旧逻辑保持。
  - `exportFilm(orientation)`：`hasWish = !!latestUserWish()` → `createFilmSchedule(filmPhotos.length,{hasWish})`；固定开场机位 `camera(0,2.3,26.4)→target(0,0.6,0),zoom 1`，`withExportView(w,h,{}, {recenter:portrait})`（竖版最近取景逻辑保持：`recenter:true`）；保存/恢复 camera pose/target/zoom、mode/mix/autoRotate、lastModeForPulse、scatterPulse、filmWish、wishBurstAt、uDim、photo focus/hover；开始前清 uFlash、scatterPulse、lastModeForPulse=tree、skyFireworks/meteorField.reset()，防止从 galaxy/聚焦状态导出被闪光洗白；结束后 `filmSequence=null,state.film=null`、关录制 track、view.restore→恢复 pose→resume overlay/exportModal→`renderFrame(0,true)`。`state.film` 记录 `{active,orientation,w,h,photoCount,duration,hasWish,schedule,beat,elapsed,phaseStart,photoIndex}` 供进度条/QA 探针。
  - `applyFilmTimeline(elapsed)` 按 `filmBeatAt`：entrance/showcase → tree；galaxy → galaxy、autoRotateSpeed .28、morph SFX；return → tree、speed .46、`filmWish` 在 wishStart 前 0.55s 内淡入、returnStart+0.4s 触发 wish SFX；wish → tree、speed .48、`filmWish = .36 + sin((elapsed-wishStart)*2.2)*.22`；finale/ended → galaxy、speed .30、filmWish 0、morph SFX。**不再有 filmClock/旧 t 常量**。
  - `drawFilmFrame(elapsed)`：finale/ended 时只 `ctx.drawImage(renderer...)` + `drawFilmFinaleTitle(ctx,{w,h,portrait,title:copy.title||"Merry Christmas",progress:smoothstep((elapsed-finaleStart)/1.15)})`；其余阶段 entrance 前 6.75s 不画 overlay，6.75–7.8s `overlayIn` 淡入品牌+封面排版；照片段 `isShowcaseTime` 时 `drawPhotoShowcase`（并仍从 sourcePhoto mesh projection 取 anchor）；非照片段画 `drawOverlayBrand`、`drawCoverTypography`（`fadeWish = hasWish&&(return||wish) ? smoothstep((elapsed-(wishStart-.35))/.7) : 0`）与章节字（I 雪落成树、有照片时 III/IV，否则 II/III；**无 hasWish 不画愿望章题**；finale 不画任何章节）；末尾 0.7s 淡出。
  - `setupFilmProgressModal/updateFilmProgress`：文案随 beat 改为“星坛亮起，圣诞树正在醒来 / 第 x/N 张回忆 · 翻到眼前 / 把整棵树散成星河 / 让星光慢慢回到枝头 / 有愿望：把愿望挂上星梢；无愿望：树顶的星光亮起 / 星河终章，留住这一夜”；`openPostcardDialog` 的短片 meta 与 footer 用 `durationForPhotoCount(filmCount,{hasWish:!!latestUserWish()})`，显示“含星坛入场 · 约 36.6 秒”（无愿望自动变 35.3 秒）。
  - `state.film.hook` 中 `filmSequence` 字段：`{start, ctx, canvas, w, h, portrait, photos, schedule, sfxMorph, sfxBack, sfxFinaleMorph}`；recorder 仍 `canvasOut.captureStream(30)` + `music.createRecordingStream`，实时录制约 36.6s/10张。
- **`js/app.js` 明信片 v1.8**
  - `exportPostcard(variant)`：variant ∈ `"landscape-tree" | "landscape-galaxy" | "portrait"`；外部由 `handleExportChoice` 从 `data-export="postcard-landscape-tree" | "postcard-landscape-galaxy" | "postcard-portrait"` 映射。返回 `{blob,width,height,filename,variant}`；文件名：`星愿来信-明信片-横版-圣诞树.png` / `星愿来信-明信片-横版-星河.png` / `星愿来信-明信片-竖版.png`（`makeFilename` 加时间戳）。
  - `landscape-tree`：固定 pose `camera(0,2.0,22.1)→target(0,0.95,0),zoom 1`（原默认 z=26.4；树放大且顶部主星、底部礼物/星坛、右侧金鹿/海窗仍入画）。导出前 `state.mode=tree, mix=0, lastModeForPulse=tree, scatterPulse=0,uFlash=0,uDim=1,photo focus/hover=0, filmWish=0,wishBurstAt=0`；`skyFireworks.reset()` + `launchPreview(0.80,0.25,{style:"willow",age:1.62,power:1.0})` + `launchPreview(0.17,0.24,{style:"chrysanthemum",age:1.5,power:0.86})`；`meteorField.reset()` + `spawnPreview({x0:-.72,y0:.72,dx:.86,dy:-.2,tau:.2,life:1.75,age:.92,tier:2,depth:35,sigma:.0068,flareK:8.0,intensity:1.3,color:1,flareGain:.9,roll:.05,phase:.4})` + `spawnPreview({x0:.82,y0:.84,dx:-.6,dy:-.14,tau:.24,life:1.6,age:.72,tier:1,depth:40,sigma:.0048,flareK:7.2,intensity:1.05,color:2,flareGain:.85,roll:-.08,phase:1.2})`；`renderFrame(0,true)` 单帧取景。合成 `drawOverlayBrand`+`drawCoverTypography(fadeWish:1)`+细线框（`w*.026` inset）。**无工具栏/提示/倒计时/章节**。
  - `landscape-galaxy`：固定 pose `camera(0,2.3,25.2)→target(0,0.65,0),zoom 1`；`state.mode=galaxy,mix=1,lastModeForPulse=galaxy,scatterPulse=0,uFlash=0,etc`；重置 fireworks/meteor；render 后同款品牌/封面排版/细线框。**无工具栏/提示/倒计时/章节**。
  - `portrait`：保留用户认可的原构图与相机路径（`withExportView(...,{recenter:true})`，旧 zoom .82 逻辑），只共享 `withExportView` 的 `prevZoom`/pulse 重置与恢复健壮性；不改任何视觉参数、不新增竖版星河卡。
  - 关键修复：在 galaxy 状态下导出此前会因 `state.mode` 从 galaxy→tree 触发 `renderFrame` 的 mode-change `scatterPulse=1/uFlash=1/bloom +0.20/冲击波` 导致拍立得发白；同时旧代码不重置 live 相机轨道/zoom，导致横版构图随用户拖拽而变。现在：固定机位、`lastModeForPulse` 与 `scatterPulse/uFlash/uDim/filmWish/wishBurstAt/photo focus` 重置，finally 里 `view.restore()` 后恢复 camera/target/zoom、原 lastMode/scatterPulse/filmWish/wishBurstAt/uDim/uFlash、清 photo focus/hover 再 `renderFrame(0,true)`。QA 专门在 galaxy 模式连续导出三张后验证 live 仍 galaxy、mix>0.9、scatterPulse/uFlash<0.01、exporting=false。
  - `js/sky-fireworks.js` 新增公共 `launchPreview(xNorm,yNorm,{style,age,power})`：不查 DOM/不吸附手动天区，按归一化屏幕坐标直接 `startFire(...manual=true)`，把 `f.age` 设到给定 age（默认 `burstAt+0.36`），`placeAllFires()` 后可见；clamp power .5–1.35、age ≤totalLife-.08；`reset()` 可清池。自动烟花逻辑未改。
  - `js/meteor-field.js` 新增 `spawnPreview(plan)`：显式归一化屏幕坐标（x 右/y 上，±1 边缘；x0,y0=尾端起点，dx,dy=头总位移，tau=尾长/头行程）写入一个空闲 slot，设置 tier/age/life/depth/sigma/flareK/intensity/color/flareGain/roll/phase；不消耗 RNG、不碰自动 cadence，随后 `update(0,...)`（由 renderFrame 调用）写出可见帧；`reset()` 可清池。自动流星逻辑/默认 seed 未改。
  - 导出面板 6 卡顺序（`#exportModal [data-export]`）：`postcard-landscape-tree` A 明信片·横版·圣诞树 / `postcard-landscape-galaxy` B 明信片·横版·星河 / `postcard-portrait` C 明信片·竖版 / `film-landscape` D / `film-portrait` E / `gift-html` ✦；`openPostcardDialog` 初始焦点 `[data-export="postcard-landscape-tree"]`；手机上 390×844 实测框高 712px 不溢出。
- **验证落点**：`tests/film-showcase.test.mjs` 37 项、`tests/film-finale.test.mjs` 21 项、全量 Node 338；`scripts/qa.mjs` 117 项——导出面板 6 卡、三张明信片尺寸/大小/状态保持、两版短片真实相位探针（见 §1 QA §1.5/§4）、无愿望导出面板 35.3 秒；文档媒体 `docs/media/v18-postcard-tree.jpg`、`v18-postcard-galaxy.jpg`、`v18-export-panel.png`、`v18-film-entrance.jpg`、`v18-film-wish.jpg`、`v18-film-finale.jpg`。

## 5. v1.7 题字实现（保留；v1.8 未改其逻辑）

```text
上传 file -> createUploadPhotoMeta(file.lastModified) -> Photo{caption:"",date,defaultDate} -> IndexedDB starlit-letters/photos 整条 {id,blob,caption,date,defaultDate,added}
载入 -> resolveStoredPhotoMeta(row) -> Photo；旧记录无 date 字段时惰性迁移（日期形状 caption→空标题+该日期；自定义 caption 保留、原日期用 added 上传日兜底；added 无效为空串）
放大照片 #photoDock -> #photoEdit（仅自有照片：!demo && !giftMode && id && blob）-> #photoMetaModal（paper-card；keepPhoto:true）-> submitPhotoMetaDialog -> commitPhotoMeta -> refreshPhotoPresentation(p.refreshCard()/dock/管理区缩略图) + persistPhotoMeta（整条写）
设置→回忆管理区 #memoryManagerGrid：input.xw-memory-caption[data-photo-caption] + input.xw-memory-date[data-photo-date]（type=date,min 0001-01-01,max 9999-12-31）→ commitPhotoMeta
collectGiftPayload/restoreGiftPhotos 对 caption/date 用 normalizePhoto*（按码点，不是 .slice UTF-16）
```

- `js/photo-meta.js`（纯逻辑）：`PHOTO_TITLE_MAX=28`、`PHOTO_DATE_MAX=24`、`formatPhotoDate`、`isPhotoDate`、`normalizePhotoTitle`（连续空白折叠 trim、按码点截28、不拆代理对）、`normalizePhotoDate`（上限24）、`photoDateToInput`/`photoDateFromInput`（严格 `YYYY.MM.DD` ↔ `YYYY-MM-DD`、真实日历）、`createUploadPhotoMeta(whenMs)`（方案A：caption 空、date=defaultDate 本地 YYYY.MM.DD；无效才 Date.now 兜底；上传层直接传 `file.lastModified`，**0 是合法 1970-01-01，不要 `|| Date.now()`**）、`resolveStoredPhotoMeta(row)`（新记录 `typeof row.date === "string"` 含空串：空日期保持空；旧记录规则见上；不改入参、不抛异常）。DB 版本仍 1、store.js 未改。
- `app.js` 关键：`Photo` 增加 `defaultDate`；`commitPhotoMeta` 首个 await 前先改 p.caption/date 并重绘；`persistPhotoMeta` 整条写入（id/blob/caption/date/defaultDate/added）；`refreshPhotoPresentation` 重建 `paperCanvas`/material.map、清 thumbUrl、同步 dock/缩略图；管理区 `change` 分标题/日期，`input` 对标题按码点截断；`collectGiftPayload`/`restoreGiftPhotos` 规范化；`openOverlay(modal,initialFocus,{keepPhoto})`；`hideOverlay` 清 `photoMetaEdit`；弹窗 `#photoMetaModal` 标题无 HTML maxlength、`fitPhotoMetaTitleInput` 28码点实时截、计数看 normalize 后长度、`setPhotoMetaError` 内联报错、`photoMetaReset` 只改草稿、`submitPhotoMetaDialog` 严格校验日期（非法/五位年份不保存并保持弹窗聚焦），取消/Esc/遮罩焦点回 `#photoEdit`；手势 `settlePinchFocus/handlePinchFocus` 在 `state.modalOpen` 时仍更新状态机但跳过 `focusPhoto(open/close)` 副作用（弹窗时手离开不抢关照片）；`updatePhotoDock` 空标题占位「未命名的回忆」+ `.is-placeholder`、`#photoEdit.hidden = giftMode||demo||!id||!blob`；`openPhotoMetaDialog` 同层守卫拒绝 gift/demo/无id无blob；CSS `.photo-dock__edit`（≤620px 31px 圆钮；手机保留 meta 日期 10px）、`.xw-memory-date`、`.xw-photo-meta*`、`.xw-photo-meta .modal__title` 高特异性缩字号。
- 测试：`tests/photo-meta.test.mjs` 26 项；`scripts/qa.mjs` 题字相关约 26 项（详见 docs/QA §1.4）；用户已在 v1.7 验收“很好”，v1.8 这些回归全部保持。旧记录若恰好是合法 `YYYY.MM.DD` 有启发式歧义；迁移惰性内存完成，编辑后固化；用户清空日期 `date:""` 不可被误迁回默认。

## 6. v1.6 手势实现（保留；v1.8 未改参数）

```text
MediaPipe HandLandmarker (VIDEO, 1 hand) → js/hands.js processFrame → js/gesture-core.js 几何/状态机 → app.onHands → handlePinchFocus → js/gesture-swipe.js stepPhotoSwipe（仅捏住放大时读手腕轨迹）→ 状态行/诊断层/已有 focusPhoto+playSfx("paper")
```

- `js/gesture-core.js`：旧字段/旧通用 pinch 保留；新增 `wristX/wristY,supportReach,extendedSupport,supportExtended[3]`。OK-aware：`pinch ≤ okPinchEnter .38`（已捏住 ≤.56）+ `extendedSupport≥2` + `supportReach≥1.50`（保持≥1.42）→ pinch，不要求包含弯曲食指的 openness；旧通用阈值 `.32/.42`、openness 1.52/1.38 仍在。**切勿无证据继续放宽**。
- 时序：pinch 专用 `pinchEnterHoldMs=100`、`pinchExitHoldMs=200`、`pinchCooldownMs=120`；open/fist/generic 旧 `160/140/260`；loss reset `240`。OneEuro 7 通道不变 + wristX/wristY `{minCutoff:1.6,beta:3.0,dCutoff:1.2}`。
- `js/hands.js`：numHands 1、minHandDetectionConfidence .55、minHandPresenceConfidence .5、minTrackingConfidence .5、VIDEO+GPU→CPU 回退；tests/gift-export.test.mjs 锁定嵌入配置。
- `js/gesture-swipe.js`：`{armMs:70,distance:.085,stillTolerance:.03,rearmMs:100,cooldownMs:150,axisRatio:1.5,windowMs:360,minVelocity:.12,minConsistency:.6,stillSpeed:.08}`；active 严格 true；左移+1下一张/右移-1上一张；armed ≤12 样本/360ms，中值/速度/净位移/方向一致性；`stillSpeed<minVelocity` 是刻意迟滞约束（自定义 options 只改 velocity 可能抛 RangeError）；真实 tracker 有 wrist 优先否则 fallback x/y；yielded owned=null 不改为 own；turn 时循环取下一张并调原 focusPhoto/playSfx("paper")。
- v1.7 弹窗并发保护见 §5；不改手势阈值/状态机。诊断 `#gestureDiag` details 默认折叠、`#gestureDiagText` 最多 140ms 更新、`hs.diag` 计帧/丢锁/翻次，只内存、gift-mode 隐藏；真机手感不顺手时让用户展开诊断看读数再定向调。
- 证据/阈值理由在 docs/QA §1.3/§1.4/§1.5；旧证据在 `tests/gesture-*`、`docs/media/v16-gesture-diagnostics*.png`。

## 7. 验证与不能夸大的边界

- `npm test` → **338/338**（`tests/` 15 个文件：v1.7 的 14 个含 `photo-meta.test.mjs` + 新增 `film-finale.test.mjs`；film-showcase 37、film-finale 21、photo-meta 26 等）。`npm run check` → **25 模块**（含 `js/film-finale.js`、`photo-meta.js`、`sky-fireworks.js` 等）。`npm run check:gift` 必须通过；改任何 import 进 gift 的源码后重建 bundle。
- `node scripts/qa.mjs` → **117/117** 本机与公网。本轮改/新增 10 项（见 §1 与 QA §1.5），107 项 v1.7 回归保持。最终报告 `docs/qa-report.json` 是公网原件（generatedAt `2026-12-23T17:23:29.311Z`，fps 217.8，SHA256 `8a971c…`）；本机日志 `artifacts/qa-local-v180.log`（generatedAt `2026-12-23T17:18:02.750Z`，fps 221.8），公网 `artifacts/qa-public-v180.log`；本机与公网 `artifacts/qa-report.json` 均先经本地/公网实际运行产生，公网已复制为 `docs/qa-report.json`。
- Bundle：**37 模块、1,629,335 B、SHA256 `9813e47ec2ef25cb4c28c15c1106b5b875b3be81b07641fc598b2e4b2afa9222`**；公网与本机逐字节相等；`npm run build:gift` 生成，不要手改。
- 导出：10 张示例有愿望，实测 **36.616733s/36.619333s（横 本机/公网）**、**36.628667s/36.629900s（竖 本机/公网）**，H.264+AAC 1920×1080 / 1080×1920；10 张有愿望 36.62s、无愿望 35.27s；24 张 55.722/54.372s；1 张 21.597/20.247s；0 张 19.65/18.3s。短片导出是实时录制：10 张要等约 37 秒，24 张约 56 秒；保持前台。媒体尺寸/体积每轮几十毫秒/几百 KB 随机波动正常。
- 公网导出（FFprobe）：三张卡片 5,315,669 / 6,614,544 / 3,142,871 B；短片 49,927,382 B/36.619333s（横）、50,265,624 B/36.629900s（竖）；HTML 26,679,135 B；编辑后单照片礼物 25,232,103 B。本机对应数据见 docs/QA §5/§7.5。
- **边界**：无愿望短片路径未真机录长片（纯时间线单测 + 导出面板 35.3s 检查）；未逐一真机录 1/3/12/24 张；未在 Firefox/Safari/iOS 实测短片/明信片（Chrome 159 本机+公网）；短片在 OS `prefers-reduced-motion` 下仍会完整播放入场（成片）；横版卡片是确定摆拍不是用户页面实时截图；竖版明信片视觉未动。旧 HTML 礼物仍冻结，不自动更新。`docs/media/demo.mp4` 仍是 v1.0，不是当前视觉证据；旧 `docs/media/postcard-landscape.jpg`/`starfilm-*-sheet.jpg` 是 v1.4 历史图，不要当 v1.8 实拍。
- 历史：v1.7 Node314/Chrome本机&公网111；v1.6 Node288/Chrome85；v1.5 Node264/Chrome84；v1.4 Node233/Chrome80；v1.3.x 更低。旧回归均在当前套件中保留。性能是 RTX4060 Laptop headless rAF 参考，不保证前台或低端设备。

## 8. 发布/继续工作流程（保持单实例、串行）

```powershell
# 在 E:\圣诞树 3D 可交互版本；先 git status 确认干净，再读当前任务涉及代码/测试
# 开始改前如涉及 3D：node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs on threejs
npm run check
npm test
node scripts/build-gift-runtime.mjs
npm run check:gift
npm start                         # 单独一个后台 job，本地 4173；不要同时多开
# 另一次调用 QA，串行（v1.8 约 5 分钟，含两版 36.6s 实时录制）：
node scripts/qa.mjs *> artifacts/qa-local-v1xx.log
# 本机通过后：git add 产品文件（不要把 docs/README 临时文件混进产品提交，除非已定稿）
# git commit -m "..."; git push origin main
# 停止本地 server job，确认 4173 空闲，再做公网（不要本地服务器）：
$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs *> artifacts/qa-public-v1xx.log
Copy-Item artifacts\qa-report.json docs\qa-report.json -Force
# 更新 docs/QA（当前 v1.8 是 §7.5，下一版加 §7.6）、README/HANDOFF/DESIGN 数据与 docs/media；
# docs commit+push 后等该 SHA 的 Pages workflow success，再 curl 公网 docs/qa-report.json 与 docs/qa-report.json deepEqual；git status 为空
# 收尾：关本地 server、关浏览器；如启用过 threejs：node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs off threejs 并确认 status
```

- **等 Pages 再跑公网**：push 后查 Actions API 对应 SHA 的 `pages build and deployment` completed/success，并确认公网 `package.json` 是新版本再跑公网 QA；若改了 docs 还会触发一次 docs run，也要等 success 并 deepEqual 公网 docs/qa-report.json。本版本产品 run **51392586706** 对应 `2b37ad1dccdbcf39d93105c6ca8f89947c53d9a3` success；文档提交 `a87c677` 已推并已用公网 `docs/qa-report.json` deepEqual + 公网 HANDOFF HTTP200 确认部署；文档 run `51394031373` 最后 API 轮询触发未认证限流，未拿到最终 conclusion。Actions 查询本项目用过：`curl.exe -s -x http://127.0.0.1:17890 "https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8"`（代理不可用换正常网络/浏览器；匿名限流时等一等或改用已登录网页）。
- 每次发版版本号需查全：`package.json`、`package-lock.json`（2 处根版本）、`js/app.js` `collectGiftPayload.appVersion`、`js/gift-export.js` `GIFT_APP_VERSION`、`scripts/build-gift-runtime.mjs` stub 常量、`tests/gift-export.test.mjs` 多处字面量/断言；`package.json` `check` 链含 `js/film-finale.js`（现 25 条）；README/HANDOFF/docs/QA/DESIGN 版本文案；重建 bundle 并复跑（当前 Node 338、Chrome 117）。
- QA 的 public metric 不能填本地数据；`docs/qa-report.json` 必须是最终公网原件。`artifacts/` 已 ignored 不提交；文档图在 `docs/media/` 可追踪。本次新增 docs 媒体：`v18-postcard-tree.jpg`、`v18-postcard-galaxy.jpg`、`v18-export-panel.png`、`v18-film-entrance.jpg`、`v18-film-wish.jpg`、`v18-film-finale.jpg`；旧 `v17-*`、`v16-*` 仍在。
- QA 失败先读具体 check（detail 会打出），区分真实回归还是旧测试期望；v1.8 QA 特别注意 `filmL.entranceGrow.elapsed >= 3.5`（不要再用 `>3.6`，toFixed/边界容易卡整点）和 36.62/36.6 秒文案；改文案/逻辑同步 QA 但不得弱化断言。用户仍在会话时不要并发开多个 browser/server；收尾用 `job_list`/`Get-NetTCPConnection -LocalPort 4173` 核对无残留。本次 threejs 组已 off（10 个技能全部停用）；下个任务按需重新启用/关闭。

## 9. 交接结论

v1.8.0 已完成并上线：用户明确确认的“完整星坛入场 + 放慢照片 + 有/无愿望分支 + 星河终章（无工具栏）”与“横版·圣诞树 / 横版·星河两张干净成品卡 + 保留竖版明信片 + 竖版短片同步”均实现；本机 117/117、公网 117/117、Node 338/338，公网报告 `docs/qa-report.json` 已回填，docs 提交并复核。没有未完成的修复/待部署。后续若提新问题，从**当前干净 main + `2b37ad1` 产品代码 + 本文件**开始；先读相关代码/测试、定位原因、保留上述门控与安全边界，再报告方案并等同意。不要重置仓库、不要重做已完成的手势/题字/成片升级、不要恢复旧 `caption=date` 默认或旧短片节奏、不要在短片终章/横版明信片里擅自加工具栏、不要重新加已删灯饰，也不要未经同意扩大改动范围。
