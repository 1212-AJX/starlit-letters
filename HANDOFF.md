# 星愿来信 · 新对话交接（当前 v1.8.1「星河成片 · 俯视终章」）

> 最后更新：2026-12-24 凌晨（Asia/Shanghai）。这是**当前有效的精简交接**；详细历史与逐项证据在 [docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[README.md](README.md)，旧版全文可从 git 历史查看。新对话先读本文件即可开工，不必重新调研整个项目。

## 0. 给新对话的开场提示

> 先读项目根目录 `HANDOFF.md`，按里面的现状、约束和发布流程继续。当前 **v1.8.1「星河成片 · 俯视终章」** 已上线并公网验收：星动短片第一次散开仍是低处平视的横铺星河；最后一次散开改为镜头从约86°极角升到24.3°高处俯视、同步轻拉远（≤14张1.23×、15–16张1.25×），把星河转成平铺漩涡，终章5.4s，只留大标题；照片上限16张，旧>16张本地相册保留但提示取下后再导出。目前没有待办；新问题先诊断给方案，得到我明确同意再修改。

## 1. 一眼现状（事实）

| 项目 | 当前值 |
| --- | --- |
| 仓库 | `E:\圣诞树 3D 可交互版本`，Windows 11 / PowerShell；`origin` = `git@github.com:1212-AJX/starlit-letters.git`，分支 `main` |
| 线上 | <https://1212-ajx.github.io/starlit-letters/>（GitHub Pages） |
| 版本 | **1.8.1**：`package.json`/`package-lock.json`、`js/app.js` `appVersion`、`js/gift-export.js` `GIFT_APP_VERSION`、`scripts/build-gift-runtime.mjs` stub、`tests/gift-export.test.mjs` 断言 |
| 最终产品提交 | **`f14d4c9`** `feat(v1.8.1): tilt the final scatter into a top-down galaxy and cap photos at 16`（`f14d4c9b714534e07efdef000bab8b09e96dba70`） |
| 验收文档提交 | **`7192700`** `docs(v1.8.1): record top-down finale, 16-photo cap and QA`（含 DESIGN/QA/HANDOFF/qa-report/v181-* 媒体）；随后收尾 docs 提交 **`557ebf9`** `docs(v1.8.1): reorder README history and add new promo film`（README 版本升序重排 + 新宣传片 demo.mp4/demo-poster.jpg + QA/HANDOFF 更新）；其后仅一次交接小提交（记录部署证据，只改 HANDOFF） |
| 收尾文档/宣传片 | README 功能历史与演示区按 **v1.0–v1.2→v1.3→v1.3.2→v1.4→v1.5→v1.6→v1.7→v1.8→v1.8.1** 升序；旧 v1.0 录屏已由新宣传片替换：`docs/media/demo.mp4` **35.133333s、1920×1080、30fps CFR、H.264 High yuv420p/AAC stereo48k、33,174,112 B**，SHA256 `88a4d4427acf631b6e4aaff2b70a4c9f02c228aa030d0392c92ed9beda36f29a`；封面 `docs/media/demo-poster.jpg` 340,221 B，SHA256 `f77a2b5b3f199b3a6ae53a7a247326083b018e51194b7bb922616136c270a8c6`。原曲《冬夜来信》从当前站recordDest录得+原创字卡+7条烧录中英短字幕+真实v1.8.1公共QA成片/当前站1920×1080实拍/三张最终明信片；ffmpeg技能check youtube 12 PASS/1 WARN(仅无独立软字幕轨)/0 FAIL，-14.1 LUFS、-0.9 dBTP；不改站点源码/单测/QA。详见 docs/QA §8 |
| 最终测试 | `npm run check` 25模块通过；`npm run check:gift` 通过；**Node 341/341**；真实 Chrome 本机 **120/120**、公网 **120/120**；六类 error 全空、第三方请求0 |
| 性能 | 最终完整 QA headless rAF：本机 **216.1 fps**、公网 **220.2 fps**（RTX4060 Laptop ANGLE D3D11；参考值，不保证前台）。未重跑独立分档 perf |
| Bundle | `js/gift-runtime.bundle.js` **1,630,877 B**，**37模块**，external/dynamic import 0，SHA256 `342c6af8fa0118be319618c1e0c554be212a99efcef89975ae60eb62f5b91fd5`；公网下载等字节相等；由 `scripts/build-gift-runtime.mjs` 生成，不要手改 |
| 最终报告 | [docs/qa-report.json](docs/qa-report.json) 为公网原件：generatedAt `2026-12-23T18:51:13.558Z` UTC，120/120，0 errors，SHA256 `f492c8ab8f40a0c3b8bf863efeb52eb6c97da320408cec23b2970a7bc45f6fe6`（与 artifacts 同） |
| 发布证据 | Pages workflow run **51410684499** 对 `f14d4c9…` `completed/success`；文档提交 `7192700` 的 run **51412204274** 也 `completed/success`；公网 `docs/qa-report.json` 与仓内深比较一致（SHA `f492c8ab…`）、公网 HANDOFF 字节一致；公网 `package.json` 确认1.8.1后再跑公网QA；公网 bundle 同上；公网 `js/film-showcase.js` 69,596 B、`js/film-finale.js` 11,368 B、`js/app.js` 227,093 B、`js/i18n.js` 6,647 B HTTP200；本机4173空闲 |
| 收尾发布证据 | 收尾提交 **`557ebf9`** 的 Pages workflow run **51533255450** `completed/success`；公网 `README.md`（33,342 B）与 `docs/media/demo-poster.jpg`（340,221 B）与本地SHA256等字节；公网 `docs/media/demo.mp4`（33,174,112 B，SHA256 `88a4d442…`）与本地等字节；公网 `docs/qa-report.json` 仍为原件（f492c8ab…），站点运行时与QA未变。随后 handoff 小提交只改 HANDOFF。 |
| 工作树/协作者 | 收尾 docs 提交后干净；无本地服务/浏览器残留；所有旧子智能体与本轮协作者（`film-finish-v181`、`qa-finish-v181`、`film-counts-v181`、`review-v181`、`readme-order-v181`）均 inactive，未再联系；无关闭 API，不调用即不耗 token。`threejs` 与本次收尾热启用的 `ffmpeg-skill` 组均交付前 off，enabled=[] |

## 2. 用户偏好与不能忘的约束

- 中文回复，稳、认真、真实完成和证据，偏前端/界面成果，不喜欢只列测试数字或夸大；做新任务先诊断给方案，**得到当前任务明确同意才改**。复杂任务需要智能体时先说明分工征得同意；**用完的子智能体不要复用/追加消息**；旧 `photo-meta-dev`、`impact-scout`、`reviewer`、`film-timeline-dev`、`film-finale-dev`、`film-finish-v181`、`qa-finish-v181`、`film-counts-v181`、`review-v181` 都 inactive，不再联系。
- 用户对卡顿敏感：**一个本地 server、QA 串行、只开一个 Chrome**；结束清理、公网QA前停本地并确认4173空闲；不要同时跑多个浏览器/下载任务。
- 常驻技能 `frontend-design`+`impeccable`；3D 任务按需热启 `threejs` 组：`node C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs on threejs`，交付前 `off threejs` 并确认；不启用 remotion，短片仍现有 Canvas2D+MediaRecorder；ffmpeg/ffprobe 仅验收。本轮已 on→off。
- 不要重新引入灯饰（v1.3.1 已删，用户认为像贴图很丑）；不改主站视觉、手势阈值/滤波、声音与只读边界，除非新任务明确要求。不要复制参考视频素材/代码；无后端、无遥测；照片/标题/日期/愿望仅本机。测试只用内置示例/`tests/fixtures/upload-snow.jpg` 或自行生成的测试图，绝不碰用户私人照片（用户桌面导出的 `星愿来信-星动短片-横版-20261224-0139.mp4` 是 12 张无愿望 v1.8.0 成片，仅只读检查过）。
- **已确认的成片规格（不要擅自改回去）**：
  - 横竖两版短片同一节奏：8.4s 星坛→圣诞树入场 → N 张照片（slot=`round3(1.365+0.62·exp(-N/16))`，比例 20% enter/58% hold/22% exit；N≤**16**）→ 3.6s 第一次散成星河（**低处平视、横铺**，品牌/标题/章节等旧叠字保留）→ 1.7s 回树 → 愿望星段（有用户最新非示例愿望 **2.35s** 并显示愿望；无愿望 **1.0s** 只亮星、不显示愿望/章题、不拿示例凑数）→ **5.4s 终章**：树/愿望星再散回星河，前 **2.1s** 镜头极角 86°→**24.3°**（`controls.minPolarAngle`+.004），同步拉远 **≤14张1.23× / 15–16张1.25×**，之后停在平台继续缓慢自转约2.6s，最后0.7s淡出；**终章只留星河+环绕照片+Merry Christmas 大标题，不画工具栏、顶部提示、倒计时、章节字、品牌、称呼、副标题、愿望语**。
  - **第一次散开不 tilt**，仍是横铺；只有最后一次（finale/ended）升镜转平。终章大标题用 `drawFilmFinaleTitle`（`js/film-finale.js`，只画一条标题），不要因为有人误以为“要像明信片”就给终章加品牌/副标题/框——用户明确说过最后一个散开不必像明信片，要的是视角从横铺变平铺。
  - **照片上限 16 张**（用户最终定夺：照片太多平铺太挤、粒子显小）。`MAX_PHOTOS=16`、`MAX_FILM_PHOTOS=16`、`GIFT_LIMITS.photos=16`。旧本地相册可存过17–24张：**不能偷偷删**——读入时最多保留旧24条（`LEGACY_PHOTOS_LIMIT=24`）、提示“20 / 16 · 请取下 4 张”，停止新增；未取下到16以内前，导出面板把两版短片与 HTML 礼物**提前置灰**并显示真实原因，`exportFilm`/`collectGiftPayload` 还有函数守卫；明信片与取下照片仍可用。旧 HTML 礼物只读恢复仍最多24张，不依赖新的写入限额。
  - 明信片：三张（横版·圣诞树、横版·星河、竖版）；竖版1350×1688保持原设计不动；横版2400×1500两张专用机位摆拍；本轮未改明信片视觉。
  - **已知取舍**：10张以上俯视时星河整体比横铺小一圈，用户觉得粒子有点小；最终选择先做“上限16 + 1.23/1.25温和拉远”，没有擅自增强粒子；如继续优化只能另做粒子/光晕增强预览，不要为了放大粒子牺牲“所有照片与光环在框内”。1.23/1.25是较紧但实测有余量的档位，改前先用 `artifacts/preview-v181/check-visibility.mjs` 类投影核算或真实录四档验证。
- 用户可能对当前会话里的预览文件感兴趣：`artifacts/preview-v181/counts/clips/` 有10/12/14/16单条加四宫格对比；`artifacts/preview-v181/` 预览副本仅 artifacts ignored，不是正式源码。

## 3. 当前产品是什么

纯静态单页《星愿来信》：冬夜圣诞树、鎏金鹿、极光松林、星坛、照片、愿望星、原创音乐、可选手势与导出。保留 v1.8 的星坛入场、慢照片、愿望星、三款明信片；v1.8.1 只加成片终章镜头与16张上限（及旧相册/导出/HTML礼物限额兼容）。其余历史见 git/docs：

- **v1.7 回忆题字**：空标题默认+日期；放大信息条「编辑」/设置回忆管理区均可改标题（≤28码点）与日期（`YYYY.MM.DD`严格校验/defaultDate恢复/空日期保留）；`js/photo-meta.js` 纯逻辑；IndexedDB版本1/旧记录惰性迁移；只读礼物隐藏/拒绝编辑；详细在 docs/QA §1.4/§5 与旧 HANDOFF(git)。
- **v1.6 手势**：MediaPipe HandLandmarker VIDEO 1手；OK-aware捏住（`pinch≤.38/.56`、support≥2指、reach≥1.50/1.42；enter100/exit200ms）；手腕 OneEuro 轨迹横滑翻页（`armMs70,distance.085,stillTolerance.03,rearmMs100,cooldown150,axisRatio1.5,window360,minVelocity.12,minConsistency.6,stillSpeed.08`）；设置里本地手势诊断默认折叠；v1.7增加了弹窗打开时手势不抢关照片保护。v1.8.1未改。
- **照片/相册**：示例10张（Canvas2D原创）；上传JPG/PNG/WebP最长边1600，存IndexedDB `starlit-letters/photos` `{id,blob,caption,date,defaultDate,added}`；单张取下需确认弹窗（`#confirmYes`）；清空/还原示例。**现在新上传最多16张；旧库最多可读24。**
- **愿望星**：默认含1条 `demo:true` 示例愿望；`latestUserWish()` 只取非demo最新；愿望存 localStorage `xw-wishes-v1`，普通刷新不清；全站清数据才一起清；旧HTML礼物只读。
- **音乐**：原创50秒五声部+SFX由WebAudio合成；自定义本地曲只当前会话；短片始终原创配乐规则；gift可内嵌当前曲；无自动播放。
- **导出**：三张明信片PNG；两版星动短片真实录制（H.264+AAC MP4，Chrome/Edge优先，WebM回退）；离线只读HTML礼物（约25MB起，照片/音乐/手势模型/WASM内嵌）；导出弹窗 `#exportModal [data-export]` 顺序 A `postcard-landscape-tree` / B `postcard-landscape-galaxy` / C `postcard-portrait` / D `film-landscape` / E `film-portrait` / ✦ `gift-html`。
- **旧版本历史**：v1.8.0 星河成片（入场、慢照片、终章、两张横版明信片）→ commit `2b37ad1`（docs `a87c677`,`7a8f4b9`）；v1.7 → `b396973`/docs`d434414`；更早详情 docs/QA 与 git。

## 4. v1.8.1 实现与文件（最常继续改）

### 4.1 纯时间线 `js/film-showcase.js`（40项测试）

- 常量：`FILM_ENTRANCE_DURATION=8.4`、`FILM_GALAXY_DURATION=3.6`、`FILM_RETURN_DURATION=1.7`、`FILM_WISH_DURATION=2.35`、`FILM_NO_WISH_DURATION=1.0`、**`FILM_FINALE_DURATION=5.4`**、**`FILM_FINALE_TILT_DURATION=2.1`**、**`FILM_FINALE_PULLBACK_NEAR=1.23`**、**`FILM_FINALE_PULLBACK_FAR=1.25`**、**`MAX_FILM_PHOTOS=16`**、`SHOWCASE_ENTER_RATIO=.20`、`SHOWCASE_HOLD_RATIO=.58`、`SHOWCASE_EXIT_RATIO=.22`、`MAX_FILM_PHOTOS`（旧24移除）、`SHOWCASE_CHAPTER="II. 把此刻，翻到眼前"`。旧 `filmClock`/`FILM_BASE_DURATION`/`FILM_OPENING_DURATION`/`LEGACY_*`/`FILM_FINALE_CAMERA_PULLBACK` 都不存在，不要恢复。
- `normalizePhotoCount(n)`：非有限/negative→0（Infinity→16），小数向下取整，`Math.min(16, …)`；`photoSlotForCount(n)=round3(1.365+0.62*Math.exp(-normalizePhotoCount(n)/16))`（0→0；1/3/10/12/14/15/16 =1.947/1.879/1.697/1.658/1.623/1.608/1.593）；`durationForPhotoCount(n,{hasWish=true})=round6(8.4+n*slot+3.6+1.7+(hasWish?2.35:1.0)+5.4)`；总时长表（有/无愿望 s）：0 21.45/20.1；1 23.397/22.047；3 27.087/25.737；10 38.42/37.07；12 41.346/39.996；14 44.172/42.822；15 45.57/44.22；16 46.938/45.588。>16/Infinity 全部按16。
- **`finaleCameraPullbackForCount(photoCount=0)`**：经normalize，`count>=15 ? 1.25 : 1.23`；0–14→1.23，15–16/17/24/Infinity→1.25；负数/NaN/undefined→1.23，不改入参。app只在终章用它。
- `createFilmSchedule(n,options)` 字段（与v1.8相同，新增常量生效）：`photoCount,count,slot,hasWish, entranceStart/End/Duration, showcaseStart/End/Duration, galaxyStart/End/Duration, returnStart/End/Duration, wishStart/End/Duration, finaleStart/End/Duration, totalDuration, tailDuration, enterRatio,holdRatio,exitRatio, phases, items`；phases `entrance`、可选 `showcase`、`galaxy`、`return`、`wish`、`finale`，每项 `{id,start,end,duration,sceneMode}`（tree/tree/galaxy/tree/tree/galaxy），0张无showcase/items。items首尾接最后end=showcaseEnd。`filmBeatAt` `[start,end)`、≥total→`"ended"`、负数/NaN/坏→`"entrance"`。`isShowcaseTime/showcasePhotoIndex/showcaseVeilAlpha/photoShowcaseState/drawPhotoShowcase/...`语义保留。

### 4.2 片尾标题 `js/film-finale.js`（21项测试）

仅导出 `drawFilmFinaleTitle(ctx,{w,h,portrait=false,title="Merry Christmas",progress=1})`，返回 `{drawn,text,fontSize,font,x,y,width,align,truncated}`。只对 `title` 一次 `fillText`；不画品牌/副标题/愿望/章节/工具栏。横版左下左对齐（x≈min(w,h)*.058，nominal h*.135），竖版居中（nominal w*.185，超宽按h*.26收顶），Great Vibes 400/暖白`#f8f2e7`/暖色阴影，measureText二分缩小（下限nominal*28%，至少16），再超宽按字素簇截断加`…`；可选底部38%压暗≤.20（一次fillRect，不支持跳过）；progress0不画、1完整、NaN→1；save/restore还原、坏ctx/尺寸/空/非字符串安全。**v1.8.1未改它。**

### 4.3 `js/app.js` 短片/上限改动

- imports from film-showcase：`FILM_FINALE_TILT_DURATION`, `finaleCameraPullbackForCount`；不再import旧pullback常量。
- `MAX_PHOTOS=16`、`LEGACY_PHOTOS_LIMIT=24`。`restoreGiftPhotos` 用 `GIFT.photos.slice(0, LEGACY_PHOTOS_LIMIT)`；`restorePhotos` 用 `rows.slice(0, LEGACY_PHOTOS_LIMIT)`（旧IndexedDB20+不被截断隐藏）；`addFiles` 的 `photos.filter(!demo).length>=MAX_PHOTOS` 阻止新增（toast曾提示“最多保留16张/回忆已经挂满16张”）；`renderMemoryManager` 计数：`overBy=mine.length-MAX_PHOTOS` 时 `${mine.length} / 16 · 请取下 ${overBy} 张`，否则 `n / 16`。`collectGiftPayload` 与 `exportFilm` 开头 `photos.length>16` 抛出带“取下 N-16 张”的中文错误；`openPostcardDialog` 计算 `overflow`：有溢出时短片按钮 `disabled=true`（还受filmSupported）、gift按钮disabled、title说明；`[data-film-meta]` 两个文本改“现有20张回忆 · 超过16张上限，请先取下4张再导出”；footer改“…取下后再导出星动短片或HTML礼物。高清明信片仍可正常导出。”；正常时文案用 `filmCount=min(photos.length,16)`、`durationForPhotoCount`、`filmSeconds`；无愿望显示37.1s。`js/gift-export.js` `GIFT_LIMITS.photos=16`（新礼物写入；旧礼物只读恢复不校验写入限额）；`index.html`上传提示/i18n zh+en改16。
- `applyFilmTimeline(elapsed)` 的 finale/ended 分支（其余分支不变：entrance/showcase tree、galaxy tree→galaxy speed .28、return tree .46+filmWish ramp+sfx、wish tree .48 filmWish .36+sin*.22、morph/wish SFX 标志不变）：
  ```
  state.mode="galaxy"; controls.autoRotateSpeed=0.30; state.filmWish=0; finale morph SFX
  if (!Number.isFinite(f.finalePhiStart)) { f.finalePhiStart = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)).phi; f.finaleRadiusStart = camera.position.distanceTo(controls.target); }
  tiltT = smoothstep(clamp((elapsed - schedule.finaleStart) / FILM_FINALE_TILT_DURATION, 0, 1));
  orbitOff = camera.position.clone().sub(controls.target); orbitSph = new THREE.Spherical().setFromVector3(orbitOff);
  orbitSph.phi = lerp(f.finalePhiStart, controls.minPolarAngle + 0.004, tiltT); // 0.424rad=24.293°
  orbitSph.radius = lerp(f.finaleRadiusStart, f.finaleRadiusStart * finaleCameraPullbackForCount(f.photos.length), tiltT);
  orbitOff.setFromSpherical(orbitSph); camera.position.copy(controls.target).add(orbitOff);
  ```
  `applyFilmTimeline` 在 `frame()` 中先于 `renderFrame` 调用；`renderFrame` 内 `controls.update(dt)` autoRotate只改azimuth，保持phi/radius平台；2.1s后平台到终章结束；fade最后.7s `drawFilmFrame` 不变：finale只画renderer+大标题。导出开始固定机位 `(0,2.3,26.4)→target(0,0.6,0),zoom1`；`withExportView(w,h,{}, {recenter:portrait})`；竖版 `p.galRad*=0.56`、zoom .82；结束 `view.restore()` 后恢复prev相机/target/zoom、lastMode/scatterPulse/filmWish/wishBurstAt/dim/uFlash、focus并按prevMode/mix渲染live。`controls.maxDistance=38` 对导出目标32.54/33.07不构成钳制：真实手机启动探针确认导出复位起点26.55→32.54（1.23×）。`state.film` 字段同上（beat/elapsed/phaseStart/photoIndex/hasWish/schedule/duration等）。
- 摄像/动态其他：`js/sky-fireworks.js launchPreview` 与 `js/meteor-field.js spawnPreview` 是v1.8明信片用的，v1.8.1未改。

### 4.4 验证/测试/证据落点

- `tests/film-showcase.test.mjs` 40项（v1.8.1时长/分档/MAX16/旧ended回归/绘制）；`tests/film-finale.test.mjs` 21项；`tests/gift-export.test.mjs` 改 `GIFT_LIMITS.photos===16`、版本字面量1.8.1、其余旧礼物安全/只读/格式验证保留；全量 **341/341**。`npm run check` 25模块（含 i18n/app/gift/showcase/finale）。`gift-runtime.bundle.js` 37模块/1,630,877B/SHA342c6af8…；改gift源后必须重建。
- `scripts/qa.mjs` 最终 **120项**：v1.8.0 的117全部对应保留；新增 `landscape starfilm finale tilts to the 24.3° top-down plateau, pulls back 1.23× and keeps orbiting slowly before the fade`、`portrait starfilm finale uses the same 5.4s 24.3° plateau, 1.23× pullback and slow orbit hold`、`the memory album shows the new 16-photo capacity`；改上传提示检查最多16张；现期望10张有愿望总时长38.42/展示38.4s、无愿望37.1s；相机检查 `sampleFinaleTilt(at)` 在 finale rel0.1/1.0/2.15/4.2采样 `polar/azimuth/radius/mode/mix/filmWish` 并用 `finaleTiltPasses` 断言。注意“filmL.entranceGrow.elapsed>=3.5”是入场等待，不要误改；`rel=4.2` 必须在淡出起点4.7s之前采样。
- 最终本机日志 `artifacts/qa-local-v181.log`（generatedAt18:46:36.234Z, fps216.1,120/120）；公网 `artifacts/qa-public-v181.log`（generatedAt18:51:13.558Z, fps220.2,120/120）；`docs/qa-report.json`=公网原件（SHA f492c8ab…）。报告副本 artifacts被 ignored；不要提交 artifacts，只 docs/qa-report.json。
- 额外 ignored 探针（非QA计数）：`artifacts/probe-v181-limits.mjs`（上传17→16、旧IndexedDB20保留/阻止新增/面板提前置灰+守卫报错/取下4→16/16张真片45.588 schedule/极角24.29°/拉远1.25/16卡16环0出界/文件45.554633s 57,830,688B）、`artifacts/probe-v181-mobile.mjs`（390×844 coarse boot半径31.032→导出终章32.54 ratio1.23、极角24.29°、errors0）、`artifacts/preview-v181/`（4档预览+摄影核算；12/14/16用原10张+6张预览变体；无愿望）；`artifacts/probe-v181/frames/` 抽帧。`artifacts/` ignored。
- docs 媒体：`v181-film-tilt.jpg`、`v181-film-flat.jpg`、`v181-film-portrait-tilt.jpg`、`v181-film-portrait-flat.jpg`（最终本机QA成片抽帧）；`v181-preview-counts-10-12-14-16.jpg`（预览四档对照，文档注明预览变体）；旧 `v18-*`/`v17-*` 仍在。

## 5. 验证边界（必须诚实）

- 正式本机/公网QA成片仍是10张示例+有愿望的横竖两版；无愿望37.07s仅由单测+导出面板元信息验证（未额外录无愿望正式长片）。10/12/14/16四档视频是**预览副本**（无愿望；12/14/16含6张不同比例/裁色的预览变体），不是正式QA交付，未提交。正式构建的16张真片探针用的是16张同一测试图副本（宽高比1.082，非真实16张不同照片）且只横版；竖版16张未实际导出（共享逻辑+10张竖版QA+4档横版预览）。预览四档停留期实拍照片卡/光环0出框、正式16张探针0出框；离线投影扫描覆盖更广时间/角度/宽高比到1.333，但不能保证任意极端宽幅/全景图在任何时刻都安全——1.23/1.25是经用户确认的档位。
- 旧HTML礼物17–24张只读实开未真机逐项；静态确认 `restoreGiftPhotos` 用LEGACY24且gift入口不走写入sanitize；本地20张旧IndexedDB路径真机验证保留/阻止/取下/16张导出；旧20张的HTML礼物按钮路径未点击（弹窗置灰同短片共用overflow逻辑）。手机只测相机数值，未导出手机短片文件；手机主UI QA仍390px，桌面QA1440；Firefox/Safari/iOS/低端集显未实测终章俯视与16张。
- 粒子显小：已知并告知，是上限16+拉远后仍略小的设计取舍；没有声称增强粒子。不要为了粒子再做未授权的视觉改动；如下次用户要求，需单独预览。
- 旧docs（v1.8.0及更早）关于“最多24/24张时长/终章3.6s”的句子是历史；当前以 §1.6/§4/§7.6与README v1.8.1为准。`docs/media/demo.mp4` 现已是v1.8.1新版宣传片（旧v1.0仅在git历史；见§1表与docs/QA §8）；旧 `postcard-landscape.jpg`/`starfilm-*-sheet.jpg` 是v1.4历史图，不作v1.8.1视觉证据。预览/宣传片工作稿在 artifacts，可被清理，不是长期托管交付；正式宣传片/封面是 docs/media/demo.mp4 与 demo-poster.jpg。

## 6. 发布/继续流程

```powershell
# E:\圣诞树 3D 可交互版本；先 git status、读当前 HANDOFF/QA/DESIGN/相关代码
# 本轮 threejs 组已 off；新3D任务经声明后 on，交付前 off 并确认 enabled=[]
npm run check
npm test
node scripts/build-gift-runtime.mjs    # 改 app/gift 等源后
npm run check:gift
npm start                              # 唯一本地 server/后台 job；端口4173
node scripts/qa.mjs *> artifacts/qa-local-v1xx.log     # v1.8.1 约5–6分钟，两版38.4s实时录制；串行
# 本机通过→git add 产品文件（勿带docs/README临时稿）→commit→push origin main→stop server→确认4173空
# 查 Pages run 对应SHA success + 公网 package.json 版本 + 下载bundle比hash→跑：
$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs *> artifacts/qa-public-v1xx.log
Copy-Item artifacts\qa-report.json docs\qa-report.json -Force
# 更新 README/HANDOFF/docs QA/DESIGN 与 docs/media；docs commit/push→验证 Pages 与公网 docs/qa-report deepEqual→最终 HANDOFF 小提交
```
- 版本位点：`package.json`、`package-lock.json`(2处)、`js/app.js appVersion`、`js/gift-export.js GIFT_APP_VERSION`、`scripts/build-gift-runtime.mjs` stub、`tests/gift-export.test.mjs` 多处；`npm run check` 链含 `js/film-finale.js`（25条）；README/HANDOFF/docs QA/DESIGN 文案；重建 bundle 并复跑。现 Node341、Chrome120。v1.8.1 产品 commit `f14d4c9`，run51410684499 success；docs 提交见 git log；公网 bundle SHA342c6af8…
- Actions 查询本机用过 `curl.exe -s -x http://127.0.0.1:17890 "https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8"`；匿名限流时等到重置或直接用公网 package/bundle/docs 文件+run网页核对。Pages 要等产品 SHA 的 run success 再公网 QA；docs 提交也要等部署，公网 `docs/qa-report.json` 与仓内深比较（同hash）和公网 HANDOFF 文件验证。
- 收尾：停server/浏览器（`job_list`、`Get-NetTCPConnection -LocalPort 4173`）；确认 `git status --short` 为空、HEAD=origin/main；`threejs` off（enabled=[]）。QA产物/截图/下载都在 `artifacts/` ignored；docs/media 可追踪。不要提交 artifacts 或预览副本。

## 7. 结论

v1.8.1 已上线并公网验收：终章俯视转平（第一次横铺、最后一次24.3°俯视+轻拉远、5.4s）、16张上限、旧相册保护、HTML礼物写入上限/导出弹窗提前提示均完成；Node341/341、本机&公网Chrome120/120、报告回填公网原件，docs 提交并复核。没有待修复。后续新任务从**干净 main + f14d4c9 之后最新 docs**开始，先诊断/方案/等同意；不要重置仓库、不要复用旧子智能体、不要恢复旧节奏/24张上限/竖版明信片旧改动外的画面，不要未经同意扩大范围。
