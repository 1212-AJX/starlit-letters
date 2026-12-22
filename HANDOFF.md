# 星愿来信 · 新对话交接摘要（v1.6.0「手势更懂你」）

> 新对话先读本文件，再按需读 [README.md](README.md)、[docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。最后更新：2026-12-23（Asia/Shanghai）。数字来自最终实跑，不把计划当完成。

## 1. 一眼现状

| 项目 | 现状 |
| --- | --- |
| 工作区 | `E:\圣诞树 3D 可交互版本`（Windows 11，PowerShell；本会话最终策略 danger-full-access） |
| 远端/分支 | `origin` = `git@github.com:1212-AJX/starlit-letters.git` · `main` |
| 当前版本 | **1.6.0**（`package.json`/`package-lock.json`） |
| 当前提交 | v1.6.0 功能提交及公网验收文档提交见 `git log -5 --oneline`/HEAD；v1.5.0 为 `e520799`/`50f4dbd`，v1.4.0 为 `a50d541`/`94c4c8c` |
| 线上地址 | **https://1212-ajx.github.io/starlit-letters/**（GitHub Pages） |
| 最新验收 | **Node 288/288（23模块check + runtime bundle check）；真实 Chrome QA 85/85本机＋85/85公网**；六类 error 全0；第三方请求0；[公网原件](docs/qa-report.json)生成于 `2026-12-22T17:52:17.234Z` UTC |
| 性能 | v1.6最终完整QA高画质 headless rAF 本机 **214.9 fps**、公网 **218.4 fps**；v1.5最终本机208.5、公网214.9；场景/绘图预算未改，纹理38。旧 perf 保留：1440×900 高219.6/均237.1/低238.0，390×844 均240.2/低240.1 |
| 本地测试服务 | 本机与公网复验均完成；4173端口空闲、无运行中的本地服务/后台浏览器。 |
| 技能 | 常驻 frontend-design + impeccable；本轮重新启用 threejs 组（10项）配合 gameplay/诊断/h5排版/发布验证；交付前已再次关闭 threejs 组并确认。 |
| 旧录屏 | `docs/media/demo.mp4` 仍是 v1.0，不是当前视觉；v1.6手势诊断、v1.5图标/v1.4礼物导出实拍见 docs/media 与 `artifacts/` |

### 1.0 v1.6 手势灵敏度与稳定性（本轮当前版本）

- **用户反馈**：v1.5真机体验“最后的捏住和移动还是不太灵敏”；要求先调研成熟方案再修改、然后明确授权“开始修改，开启应该开的skill和团队协作”。调研参考：MediaPipe官方Hand Landmarker(21点、图像+世界坐标、VIDEO模式)、官方Gesture Recognizer（约7种固定手势无OK，不可直接替代）、Kazuhito00手部关键点分类/点历史项目、MediaPipe抖动issue。结论：保留手势识别模型和既有语义，不引黑盒/上传；改特征、时序、轨迹和诊断。
- **核心 `gesture-core.js`**：原7个特征及旧阈值全部保留；`describeHandLandmarks`追加 wristX/wristY（镜像landmark0）、supportReach（中/环/小指腕→尖均值÷掌宽）、extendedSupport（0..3，腕→尖/腕→MCP≥1.35且PIP≥160°）、supportExtended[3]。新OK分支：pinch≤.38（已捏住≤.56）且extendedSupport≥2且supportReach≥1.50（保持≥1.42）→pinch，不要求含弯曲食指的openness；握拳支援指不伸不通过。原generic pinch/open/fist分支仍在。
- **Gate时序**：`pinchEnterHoldMs=100`、`pinchExitHoldMs=200`、`pinchCooldownMs=120`仅用于pinch相关；普通enter160/exit140/cooldown260/lostReset240保持不变。`HandTracker`输出 hands: wristX/wristY/rawOpenness/rawPinch/supportReach/extendedSupport + 原字段，App诊断使用；OneEuro wrist filter(minCutoff1.6,beta3,dCutoff1.2)。Model配置numHands1、minHandDetectionConfidence.55、minHandPresenceConfidence.5，tracking.5保留；gift-export对应断言已更新。
- **v2 `gesture-swipe.js`**：默认 `{armMs:70,distance:.085,stillTolerance:.03,rearmMs:100,cooldownMs:150,axisRatio:1.5,windowMs:360,minVelocity:.12,minConsistency:.6,stillSpeed:.08}`。app优先传`h.wristX/wristY` clamp；无wrist才fallback x/y。输入轨迹最多12点/360ms，中值3点确认、腕位移≥屏宽8.5%且横≥1.5纵、近期同向速度≥.12、净位移/总路程≥.6；竖移/45°斜向不翻。turn后仅当近期速度≤.08才计静稳，持续≥100ms且距turn≥150ms重arm；持续滑/快速返程不会重新armed所以一滑一张、不反翻。状态含 phase,anchorX,anchorY,since,stillSince,lastTurn,lastTurnAt,lastT,dx,dy,velocity,direction,history(≤36数字)；旧x/y/lastTurn等兼容。
- **本地诊断UI**：`index.html#gestureDiag` details 默认折叠；summary双语“手势诊断·仅本机显示”，`#gestureDiagText`最多每140ms刷新，读数含frame/hand/lost、raw/stable pinch frames、gesture/raw/gate/transitions/drops、raw pinch/openness/supportReach/extendedSupport、swipe phase/dx/dy/turns/status。数据只在内存，无fetch/上传/持久；gift-mode隐藏；`__starlit.gestureDiag`只读。app `hs.diag`计数：camera start reset；onHands no-hand updated lost; turn increments。截图 docs/media/v16-gesture-diagnostics.png（1440×900示例值）、v16-gesture-diagnostics-mobile.png（390×844默认折叠态、无溢出）。
- **测试**：新增 tests/gesture-pinch.test.mjs 11项；tests/gesture-swipe.test.mjs重写44项；现Node288/288。Chrome85/85（新增诊断1项，原84全部通过）。bundle 35模块 1,613,182B SHA256 ab46e3439d24f7ac36eab813f1848e989786f056f7a8d46d5c83945ed20328b9，appVersion/GIFT_APP_VERSION 1.6.0。**没有采用户真人视频，新默认是合成21点＋数学约束＋Chrome合成手势流验证**；用户真机若仍偏紧，可看诊断的supportReach/extendedSupport/pinchDrops/velocity再调。旧离线HTML需重导才更新。
- **上线**：功能提交`dfa4d16a06012688c89279baaa06ed811da6b544`，Pages run **51127620819** completed/success；公网85/85、218.4fps、六类错0；generatedAt`2026-12-22T17:52:17.234Z`；remote runtime1,613,182B与本地逐字节相等；公网导出短片横29,514,138B/21.417292s、竖29,810,693B/21.396792s，明信片5,080,127/3,235,243B，HTML26,659,833B。报告回填`docs/QA §7.3`并随最终文档提交。

## 2. v1.3 做了什么（含 v1.3.1 减法）

用户给4段抖音参考，批准“底座精致化、鹿/灯重设计、背景更美、枝干更饱满且散开不出bug”，并要求开启智能体与技能全力完成。

1. **极光松林灯谷（重写 `js/valley-sky.js`）**：删除尖峭冰峰；墨夜蓝+淡雅集中极光、圆润纸雕远山/雪丘/多雾冷杉、右侧山腰教堂/4静态木屋+远景灯屋、暖窗暖池、柔和串灯小径。宽/高独立布局；鹿安全区硬净空；动态overlay API不变；绘制一次/quality/seed可复现。`tests/valley-sky.test.mjs` 15项。
2. **星尘涟漪坛（新增 `js/star-altar.js`）**：4层 GPU广告牌粒子+细丝，冷银/冰蓝/淡紫+少量烛金。0.25–1.2s银丝潜行→1.55落地三圈涟漪→同向旋入成6.05霜银外环/4.1冰蓝三股主带/3.4淡紫断弧/2.56&2.24内环/八瓣罗盘花窗/六道拱尘→2.2–5.75金尘沿入场螺旋上升相接→5.8–8.1收成常驻余辉。入场总长仍8.4s。高/中/低 12.8k/8.2k/4.6k，4 draw calls、无贴图、update零分配。steady跳过/再访/导出，reduced静帧，galaxy mix .04–.48淡净，回聚恢复，dim衰减。`tests/star-altar.test.mjs` 22项。
3. **枝羽（新增 `js/fir-boughs.js`，根集成 `app.js`）**：纯数据确定性；9层×14主枝+羽状小枝/三叉/顶梢；high30k/balanced16k/low7.2k；主粒子高/中/低 82k/43k/19.7k = 原52k/27k/12.5k + 枝羽。根 `buildParticleGeometry(count,tier)` 把新数组追加到**同一个主粒子 BufferGeometry** 并共享原 shader/morph；不是独立实体枝条，所以散开全走，回聚同生。集成把 `aSize*2.55`、`aColorA*1.18`让羽状形态可读；`boughField` debug含原始数组、stats、tier,totalCount,baseCount。`tests/fir-boughs.test.mjs` 25项。
4. **鎏金星鹿（重写 `js/winter-fauna.js` Deer部分）**：保留相机空间低帧率Sprite/投影/viewOffset/木屋动画/质量/fade/reduced/dispose。主鹿深琥珀底+四层香槟/玫瑰金骨架、花丝、灯珠与鹿角、莓红蝴蝶结；wide stag .792/.756/.184、fawn .942/.825/.09、doe .872/.742/.062 α.56、far .729/.735/.046 α.46；portrait mini stag .916/.676/.058、fawn .076/.623/.041。`FAUNA_SUMMARY.wide.cabins` 实际[3,2,1]。`tests/winter-fauna.test.mjs` 14项。
5. **v1.3.1：两盏灯已全部移除（用户明确指示“直接去掉，剩下的不动”）**：v1.3.0曾加过 `js/winter-lanterns.js` 的雪地铜提灯与松枝挂灯；用户实拍觉得像2D贴图、很丑。v1.3.1删除整个模块及其单测、app导入/实例/update/quality/debug引用、QA灯饰在场断言改为“独立灯层完全不存在”。其余星坛/金鹿/灯谷/枝羽/原有功能视觉与代码均未改。不要重新引入 `winterLanterns`、`winter-lanterns.js`、`lanternIntro`，也不要改背景保留的窗灯/串灯来加替代灯。
6. **v1.3.2：背景流星拖尾方向修复**：`js/meteor-field.js` 的 `aDir` 是真实运动方向（向下），顶点着色器误写 `aHead.xy + aDir * along`，使正 `along` 的渐隐尾尖伸到运动前方、亮核落在后头；只把轴向改 `aHead.xy - aDir * along + side * across`。速度/生命周期/安全范围/颜色/星芒/烟花/入场彗星/所有其他模块不动。新单测+1锁定shader符号和相机空间尾尖在头后上方；真实Chrome QA原流星断言加强为读取实际material验证 `vertexTailBehind=true` 等。实拍见`docs/media/meteor-tail-fixed.png`。
7. **v1.4 HTML 回忆礼物**：正常站导出面板/主按钮加 HTML；`collectGiftPayload` 在浏览器读当前全部照片、文字、愿望、星色、偏好、当前音乐（内置或已上传的 `music.fileBlob`），`gift-export.js` 把干净 index模板+CSS/字体+runtime+SIMD MediaPipe wasm/model+payload全封进**单文件离线HTML**。`gift-runtime.bundle.js` 由 esbuild 预构建（34模块，~1.53MiB，bundle内嵌当前app/three/vision绑定）；`gift-entry.js` 先读数据/资源再加载同app，新增 `GIFT`/`giftMode` 分支。真实Chrome file://无网络验证只读、照片抽出/翻页/放回、愿望阅读、原创音乐播放、主动开摄像头后嵌入模型手势正常；另用12张+上传WAV实测音频嵌入并从离线页播放。**完整契约/实测见 QA §2.1；改 app/gift运行时源后必须 `npm run build:gift` 并让报告新HTML再导出，否则bundle陈旧。**
8. **v1.4 星动短片逐张照片**：新增纯模块 `js/film-showcase.js`（冻结，SHA256 `C8B93D60FA1DF6D5434721B2D5C4DB20A7A07B78152185168834E13483807898`；32测试）。`exportFilm` 用 `createFilmSchedule(N<=24)` 的 `totalDuration/slot`，存 `filmSequence.schedule/photos`；`applyFilmTimeline` 用 `filmClock` 在照片段保持tree2.349，再恢复原星河/归树/愿望与时序SFX；`drawFilmFrame` showcase时用 `drawPhotoShowcase(ctx,{photos,...anchor})` 绘制暗幕/暖纸卡/真实原图/caption/II标题/01 / 10计数，else保留原cover/章节（旧横屏章节下移避免压右上日期）。时长0=10、1=11.397、3=13.987、10=21.47、12=23.296、24=32.872秒；槽公式 `round3(.815+.62*exp(-N/16))`。实际导出的两版10张约21.42s；12张真导出到第12/12并23.3s档；真实截图审阅通过。
9. **v1.4 上传提示**：index回忆按钮下 `.upload-advice` + i18n中英文：建议10张，最多24全部展示，越多导出越久文件越大；gift-mode一并移除该上传提示和所有编辑笔图标，只留只读说明。
10. **v1.5 OK 捏住图标＋捏住时手腕横滑翻照片**：用户从参考视频发现末尾“切换照片手势”，并实拍OK圈手势作为捏住参考；考虑现有张手=散星河/旋转，经确认选保守方案：不改捏合识别与张手，只在仍捏住一张放大照片时用已过滤手位横移翻下一/上一张。新增 `js/gesture-swipe.js`（纯函数）+31测试，接入 `app.js onHands`；`index.html #i-hand-pinch` 重画成闭合拇指食指O环+三指伸开+左下腕（18px/1.55）；指南整行全宽两行：捏住成圈放大→手腕左/右移切上一/下一张→松开回树。QA+4总84，Node+31总264，版本1.5.0。**本轮没有改原捏合阈值、手势分类、张手行为；没有用真人手部视频调参，真机握感待用户试。**

根代理改了 `app.js`（导入/实例化/update/quality/debug及枝羽归并）、`scripts/qa.mjs`（63→72断言；v1.3.1只去灯饰字段/改断言）、`package*.json`（版本+check18模块）、README/docs、媒体。`index.html/css/i18n/store/gesture/music` 等没有改动。`js/star-altar.js`、`js/fir-boughs.js`、`js/valley-sky.js`、`js/winter-fauna.js` 在v1.3.1没改。

## 3. 新模块 API/集成注意

### 3.1 fir-boughs.js（纯数据，不import Three/DOM）
```js
buildBoughField({count?,tree?,seed?,quality?}) -> {count,aTree(F32*n3),aColorA(F32*n3 线性RGB),aSize(F32*n),aRand(F32*n 唯一相位),aHeight(F32*n),stats}
boughCountForTier(q) // high30000 balanced16000 low7200
BOUGH_SPEC / normalizeBoughQuality / boughEnvelopeRadius / srgbHexToLinear
```
- `aColorA`已经是线性RGB且已含亮度，不要再sRGB解码；`aTree`直接树局部坐标；`aSize`原0.30–0.965，app乘2.55。
- 高画质stats：spine3841/pinna18317/fork5614/fill1778/crown450；包络比≤.975；y在树高内；不是随机云，底层14次方位谐波显著。
- `aGalaxy/aColorB/aRand`：app只为枝羽新增galaxy目的与颜色；`aRand`来自模块。散开属于同一shader。
- debug `__starlit.boughField`；`particles.geometry.attributes.position.count`高=82000（旧QA期待52000已更新）。

### 3.2 star-altar.js
```js
const starAltar=createStarAltar({THREE,tree:TREE,quality:activeTierName,seed:20261225});
scene.add(starAltar.group);
// renderFrame composer前：
starAltar.update(introLive ? ie : 8.4, time, {steady:!introLive,mix:state.mix,dim:sceneDim,reduced:reducedNow,exporting:state.exporting});
// replayIntro：starAltar.reset(); applyQuality：starAltar.setQuality(activeTierName);
```
- 返回 `{group,update,reset,setQuality,dispose,quality,counts,getState,uniforms,layers,timeline,palette}`。`getState`只宜debug，不含有效动画进度（其presence测试时总1）；进度用 `uniforms.uLive/uRipple/uWake/uGather/uSettle/uFade/uDim/uGain.value`（uSettle steady=1；uFade galaxy降；uGain默认.92可微调）。
- group位于 `(0,base-.18,0)` name StarAltar；4层order1/2/3/3；高counts `{bands:10496,filigree:1920,sparks:384,total:12800}`。
- 该模块内部有 `getState/reduced` 等只读；不要每帧调用getState或分配对象。不要按 `presence` 判断入场阶段。
- `?skipintro`/再访/导出steady；replay后reset再live；`reduced/exporting`强制完成态；galaxy隐藏/回聚恢复。

### 3.3 winter-fauna.js
- 公共API同前；现在 `FAUNA_SUMMARY.version=1.3.0`, wide deer [4,3,2]/cabins[3,2,1], portrait deer[2,2,2]/cabins1；纯helper新增 `GILT_DEER_PALETTE/STYLES,giltDetailPlan,giltDeerTwinkle,giltDeerPose,faunaSlotRect`。新canvas比旧大（主鹿620×835高质），若再调α先看实拍。不要动gesture相关。
- 实拍观感已确认为暖金线框珠宝鹿，不是冷白实心；鹿区背景由valley清冷留空（见下）。

### 3.4 valley-sky.js
- `paintValleyBackdrop(canvas,{quality='high',seed=20261225})`、`createAuroraOverlay({THREE,camera,quality,seed})->{mesh,update(time,{galaxy,dim,reduced}),setQuality,dispose}`不变。
- 宽/高布局独立；high1920长边/均衡1536/低1280（模块内部常量）；静态绘制一次。`zones.deer/stag/doe/fawn`净空、`deerFade()`硬0在stag。串灯横屏仅村径x≤.752、approach x≥.832极暗、ridge x≥.968极右；主径 halo/tint后调 .045/.045,width .0072→.005，避免像金色烟雾。不要为了让背景更亮把路径/暖池穿过鹿区，tests/valley-sky.test.mjs会拦。
- 新极光5薄绸顶部渐隐/树湾/标题/倒计时遮罩；纸雕雪丘/林山；main等窗外色不要与HUD或标题抢。

### 3.5 v1.4 gift / film API 与文件
- **`js/gift-export.js`**：导出 `packGiftHtml(payload,{onProgress?,filename?,fetchImpl?,assets?,...}) -> {html,blob,filename,bytes,photoCount,wishCount,musicMode,musicBytes,report}`；`downloadGiftHtml/exportGiftHtml`、`sanitizeGiftPayload`、`composeGiftHtml`、`GIFT_*`、`GiftExportError` 等。payload schema `starlit-gift/1`：`lang,copy,wishes,photos[{dataUrl,demo,caption,date,alt,id}],stardustDrops,prefs{quality,autoRotate,volume,mode},music{mode:'synth'|'file',name,mime,dataBase64?}`；`appVersion:'1.4.0'`，`createdAt`。无照片时也可用但会空相册；正常站总有示例/上传。
- **`js/gift-entry.js`**：读取 `#starlit-gift-data`、`#starlit-gift-assets`（内嵌wasmLoader源码、wasm base64、model base64）→ `__STARLIT_GIFT__`, `__STARLIT_GIFT_VISION__`, `__STARLIT_GIFT_RUNTIME__={vision,wasmFileset:{blobURLs},modelBytes}` → 动态import app；`__STARLIT_GIFT_BOOT__` phase/error/sizes是debug/QA钩子。`scripts/build-gift-runtime.mjs [--check] [--json]`用esbuild alias `three` vendor并生成 `js/gift-runtime.bundle.js`，还会把 app 的 gift-export import 替换为readonly stub，不携带导出器进礼物。**不要手改生成bundle**。正常运行站仍直接import ES模块，不走bundle。
- **app gift gating**：`GIFT`, `giftMode`, `giftPrefs` 顶部全局；`restoreGiftPhotos`只解码payload不碰IndexedDB；`setupInlineText`只读；`loadWishes`读payload；`applyGiftModeUi`移除上传区、建议、清空、音乐文件label、btnWish、btnPostcard、export section、章节rule；CSS `.gift-mode`备份隐藏并隐藏铅笔/编辑提示。guard位于addFiles/inputMusic/drop/submitWish/removeWish/saveWishes/openWishDialog(→读最后愿望)/handleExportChoice/openPostcardDialog。保留随机/放回/音乐播放/音量/手势/设置；`btnStudio`仍定位回忆区。gift入口 boot若payload music.mode file→`music.prepareGiftFile(blob,name)`不自动播、不先建AudioContext；`btnPlay→music.toggle()`用户手势内`playFile`。`Music._rememberFile/_detachFileSource/fileBlob/fileName/fileMime`保留上传文件，切回synth/release/dispose清；主站导出HTML时用当前 `music.fileBlob`（暂停仍保留）。`HandTracker.start`优先嵌入runtime，原站动态import路径在gift构建被裁掉。
- **`js/film-showcase.js`**：`createFilmSchedule(n)`现场返回最终时长；`filmClock/filmBeatAt/isShowcaseTime/showcasePhotoIndex`；`drawPhotoShowcase(ctx,{elapsed,schedule,photos,photo?,index?,w,h,portrait?,anchor?,reduced?})`内部画暗幕纸卡caption章节；`FILM_BASE_DURATION=10`, **不要写死10或用旧20.72/31.648**，请调用helper。`getShowcaseLayout`有ctx则用真实measureText；传 `photos`时只按elapsed选唯一主照片，不需手动index。根录制抽帧证据在 artifacts/gift/final-land-timeline-sheet.jpg。film模块已冻结，不随意重新调数值。
- **package scripts**：`build:gift`、`check:gift`；`check`现在22模块。devDependencies新增esbuild `^0.28.2`（仅构建用，MIT，devDependency）。

### 3.6 v1.5 手势翻页 API 与维护要点
- **`js/gesture-swipe.js`（已冻结）**：`PHOTO_SWIPE_DEFAULTS=Object.freeze({armMs:140,distance:0.14,stillTolerance:0.03,rearmMs:220,cooldownMs:260,axisRatio:1.5})`；`createPhotoSwipeState()`；`stepPhotoSwipe(state,{active,x,y,t},options?)->{state,turn}`。`turn=+1`=下一张（手向左dx≤-.14），`-1`=上一张（向右）；`x,y`必须是镜像后归一化view（0..1）同一个人的掌心；`t=performance.now()`毫秒。`idle→arming(140ms anchor跟随手)→armed(位移+轴比门)→turn→rearm(必须连续静止≥.22s且距turn≥.26s，移动≥.03就重置；之后以当前手位重锚)`. 明显纵向只重设基线不翻，模糊斜向不翻不重锚；无速度门槛；只用`active===true`，坏输入安全idle，每次返回全新10字段state，不改输入。模块SHA256 `5d9e7c24848b3b9f821cd5c53cf290e8b25b8391b828c66eacf50261e3b83c30`；tests 31项同冻结。
- **app门控（约onHands L3003-3081）**：在 `handlePinchFocus` 之后调用，`active = g==='pinch' && !!state.focused && photos.length>1 && canPinchFocusNow()`；位置 `x:clamp(h.x,0,1),y:clamp(h.y,0,1),t:performance.now()`。**张手/握拳/none、手丢失、松开、摄像头关、export/film/modal、照片未聚焦全不active**；`!hands.length` 与 `toggleCamera`关闭分支重置 `hs.gestureSwipe=createPhotoSwipeState();hs.swipeNotice=null`。不要改成常驻active或把open传进去。拍照翻页在`turn`时取当前`state.focused`的index，循环选择next，用原`focusPhoto(next)`（自动聚焦动画/说明条）；`playSfx('paper')`；若`hs.pinchFocus.owned===old`则复制state把owned改next，**松开会放刚翻到那张**；owned=null的手动会话不要改成own。`swipeNotice`仅状态反馈/tests，900ms，debug `__starlit.gestureSwipe/swipeNotice`。原始阈值不要调宽为普通握拳；若用户手感需调，仅调距离/时间，并同步单测/QA/文档。
- **图标**：index defs `#i-hand-pinch` 3条original path：右下闭合椭圆O、上方三指圆头拱、左下腕；`.legend li:last-child{grid-column:1/-1}`整行；`.legend__ico--pinch svg{width:18px;height:18px;stroke-width:1.55}`仅本图标；`.legend__pinch-copy`两行栈，`.legend__pinch-hint`暖金。`gPinch="捏住成圈（拇指＋食指）：放大照片"`，新`gPinchSwipe="手腕左移：下一张 · 右移：上一张 · 松开回树"`；英文对应。index两处静态回退文案也更新；i18n unused `gesturePinch`改捏住/OK pinch。不要回退旧四括号+圆点symbol。用户实拍仅参考姿势，不入仓库。
- **验证与限制**：`tests/gesture-swipe.test.mjs` 31/31 覆盖方向、浮点边界、慢滑、抖动、纵向/斜向、单次持续、快速回程、rearm/cooldown、坏帧/回退时钟、纯度/fuzz/4000帧；Chrome84项用真实渲染器+simulateHands走onHands，验证向左.20翻next、继续不连翻、停稳右移.18回prev、释放关新片、张手open不翻、DOM图标18px路径/文字。真实手部视频未采集，默认阈值/节奏待用户真机反馈；HTML礼物需重新导出才带新图标/文案/翻页。模拟手势值建议留≥.005余量：.5↔.36/.64精确±.14；`.46`因浮点可不到阈值。

## 4. 文件地图（在旧版基础上新增/改动）
- 新：`js/fir-boughs.js`、`js/star-altar.js`；新tests：`fir-boughs.test.mjs`、`star-altar.test.mjs`、`winter-fauna.test.mjs`、`valley-sky.test.mjs`。`js/winter-lanterns.js`及其单测在v1.3.0短暂存在过，v1.3.1已删除不在仓库。
- v1.3.2只改 `js/meteor-field.js`顶点轴向与注释、`tests/meteor-field.test.mjs`新增1条方向回归、`scripts/qa.mjs`原流星检查加强读取实际material（断言数仍72），加 `package*.json` 版本、文档/实拍；无其他产品文件改动。
- 改：`js/app.js`（关键行可grep `buildBoughField`/`starAltar`/`boughField`；不再有`winterLanterns`/`lanternIntro`）；`js/valley-sky.js`、`js/winter-fauna.js`重写；`scripts/qa.mjs`；`package*.json`；README/DESIGN/QA/THIRD_PARTY/HANDOFF；`docs/media/`全部换为v1.3.1无灯实拍，旧`lantern-village.png`已删。
- debug `__starlit`新增 `starAltar,boughField`；原有 state/photos/wishes/gesture/focus等保留；`winterLanterns`与灯饰场/贴图/Sprite已不存在。
- `js/app.js`中枝羽集成：原52k loop数组seeding保持不动；追加后循环生成aGalaxy与颜色；边界包络sphere44仍覆盖。`boughField`用`{...boughField,tier,totalCount:total,baseCount:count}`保留typed arrays+stats，可debug。
- **v1.4新增**：`js/film-showcase.js`、`tests/film-showcase.test.mjs`；`js/gift-export.js`、`js/gift-entry.js`、`scripts/build-gift-runtime.mjs`、`js/gift-runtime.bundle.js`、`tests/gift-export.test.mjs`；`artifacts/tune/*`全ignored仅本地调试不得提交。`js/app.js`大幅加 gift collector/UI/html导出预览/handling/film接入；`css/extras.css` gift只读与导出结果卡；`css/style.css` upload advice；`index.html` html CTA/meta/入口文案；`js/i18n.js` 2键；`js/music.js` gift file hooks；`js/hands.js` embedded runtime；`package*.json`、QA脚本、文档与v1.4媒体。**未改**场景/星坛/枝羽/灯谷/鹿/流星/烟花等视觉模块。

## 5. 测试/性能/导出结果
- **v1.5最终本机**：`npm run check` **23模块**、`npm run check:gift`通过（**35模块**，bundle1,606,060B，external/dynamic0，sha `6ef29413…`）；`npm test` **264/264**；`node scripts/qa.mjs` **84/84**，`artifacts/qa-local-v150.log`，报告generatedAt `2026-12-22T16:50:00.689Z` UTC，fps **208.5**，六类错数组全空，无第三方请求。新增4项：DOM图标/指南（3path闭O环/18px/1.55px/方向文案）+ 3项手势集成（左移下一张/owned重指向/继续不连翻/释放归零；停稳重锚后右移回上一张；张手不翻/不激活pinch）。真实项目截图 docs/media/v15-gesture-guide.png、v15-gesture-closeup.png。
- **v1.5本机导出**：两版约21.5秒档短片29,313,543 / 29,820,922B；新版HTML26,652,433B；两版PNG同v1.4管线并再次生成。手势模块tests31/31冻结，app改后已重建bundle；真实手部视频未逐帧调参（诚实边界写QA1.2），默认阈值.14屏宽/140ms arm/220ms静稳后重锚，待用户试用。
- **v1.5.0公网最终**：功能提交`e520799a291141db87b54066fa92c74579c53fbb`，Pages run **51114920534** completed/success，公网84/84、214.9fps、六类错0；公网导出短片横29,587,746B/21.4411s、竖29,872,978B/21.417938s，明信片5,079,070/3,212,151B，HTML26,651,683B；新图标/翻页断言与旧file://礼物全链路通过，remote runtime与本地字节相等。docs/qa-report.json为16:55:34.139Z原件。
- **v1.4最终本机**：`npm run check` 22模块；`npm run check:gift`通过（bundle ~1.53MiB/34模块，external=0,dynamic=0）；`npm test` **233/233**；`node scripts/qa.mjs` **80/80**，日志`artifacts/qa-local-v140-final.log`，generatedAt `2026-12-22T15:58:01.993Z` UTC，fps **220.8**，六类错误数组全空，零第三方请求。新增: 建议文案、两版短片奖励时长/10张提示、self-contained HTML下载、file:// boot、只读DOM边界、照片抽出/下一页/放回/随机/关回、愿望只读、内嵌原创音乐播放、嵌入摄像头模型主动开启与关闭、file://全链路零外部请求0错。
- **独立真实验证（ignored artifacts/gift/）**：`gift-offline-test.mjs`最先从file://实开；`gift-custom-test.mjs`用12张真实JPEG + 上传3.2s WAV，导出gift-custom-12.html 26,015,698 B / 739ms，含`12 张回忆 · 内置你选的音乐`；再从磁盘打开，`photos=12`, `mode=file`, `trackName=custom-memory-tune`, `blobBytes=282318`, `audioEl` duration3.2s/currentTime≈0.30/currentSrc blob:，暂停后still file blob；横版film实际23.3s档31,344,965 B进度第12/12张；报告 `artifacts/gift/custom-12-report.json`（该报告filmExpected字段是早先占位22.716，**以filmInfo.duration=23.296为准**）。
- **正式导出本机**：10张示例：明信片5,081,461 / 3,223,787 B；film横21.423500s 29,425,229 B、竖21.417938s 29,896,316 B，H264+AAC 1920×1080/1080×1920；HTML 26,647,225 B，4风格/字体已内联/wasm+model嵌入。媒体由ignored `artifacts/tune/update-v14-media.py`生成文档图/最终片抽帧；`docs/media/v14-html-export.png`,`v14-gift-recipient.png`,`v14-export-mobile.png`是新实拍，`starfilm-*-sheet.jpg`是v1.4新片六幕。
- **v1.4.0公网最终**：提交`a50d54119c9371ce89032150545182cf496f64dd`，Pages run **51103683240** completed/success，公网80/80、224.8fps、六类错0；公网导出成片横21.418125s/29,512,532B、竖21.417938s/29,847,581B；明信片5,079,719/3,222,651B；公开下载HTML 26,646,615B并从file://离线复开全部通过；docs/qa-report.json为16:08:27.058Z原件。v1.3.2历史：Node178/178、Chrome本机202.6/公网212.3fps各72/72；原10s片13.51/13.78MB、明信片5.08/3.22MB。
- **性能/设备**：RTX4060 Laptop headless无锁帧rAF受刷新限，仅作相对回归；实际前台/低端可能更低。v1.4场景视觉没改，纹理数仍38、高/中/低粒子82k/43k/19.7k、枝羽30k/16k/7.2k、星坛12.8k/8.2k/4.6k。FFmpeg/FFprobe在 `E:\ffmpeg\bin`；旧v1.3.2详细结果见git历史与docs/QA旧版。
- `docs/qa-report.json`最终由v1.4.0公网原始运行写入；本地原件在 `artifacts/qa-report.json` 和日志。文档截图/导出媒体由真实v1.4本机运行与 `artifacts/tune/update-v14-media.py`生成；v13旧脚本不要整跑（可能复活已删的lantern-village板）。

## 6. 发布流程（GitHub Pages；与v1.2.1相同）
1. `npm run check && npm test`；`git status`检查仅本任务文件/媒体；本地服务只开一个，QA串行，结束关服务和浏览器。
2. `git add -A; git commit -m "..."; git push origin main`（历史用终端git且push成功；本机网络GitHub/代理API可用；不要强推）。
3. 等Pages workflow latest HEAD success：可 `curl.exe -s -x http://127.0.0.1:17890 https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8`；若代理不可用改浏览器/正常网络查。Pages约30–60秒。
4. 不启本地服务跑公网：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`（约3分钟，单个Chrome；公网同样会导出大HTML并从本地file://打开验证，预计耗磁盘/内存，但只一个浏览器）。公网应84/84，六类错误全0，第三方0；记录真实fps、导出大小/时长、giftErrors。需要先确保当前提交的bundle与源码一致。
5. `Copy-Item artifacts/qa-report.json docs/qa-report.json`，更新docs/QA §7、HANDOFF状态/commit、必要时README perf/public；commit/push docs，等Pages再success；curl检查package.json版本、新模块URL等200。最终 `git status --short`为空。
6. 清理：关闭本地server job；`node 'C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs' off threejs`并确认disabled；若用goal标complete；停止/收集所有agent。不要把含绝对临时路径/调试脚本的artifacts纳入git（已ignore）。

## 7. 已知边界/设计取舍
- 星坛外环r6.05在390手机上两侧裁切，只留前弧；桌面礼物外可读。星坛早期各阶段请以docs/media/altar-film-sheet.jpg及实际重播为准。
- 枝羽是发光粒子针叶，不是真实深绿实心木枝；添加后树更饱满，但饰品/照片/金缎带/灯尘仍占视觉。独立审片可能仍建议更暗的实体枝；需权衡粒子可逆与美术方向，不要偷偷添加不会散开的实体而不处理隐藏/散开。
- 小鹿是原创线框珠宝风格，仍比写实造型更装饰；用Canvas2D 7–9fps重绘而非真3D骨骼，不响应树散开成星尘，只随mix淡出/回聚淡入。此前两盏2.5D前灯已因贴图感被用户否决并彻底移除，不要重加同类灯饰。
- 暖灯径为鹿安全区让位多次调整；valley测试会阻止回到穿鹿区/比主径亮。未来若移动鹿槽位或改变视口，要同步检查背景净空。
- 星坛 `getState().presence`不可作为动画进度（实测常1）；用uniforms。别对getState的循环对象/大对象全局JSON外部返回。
- 性能依赖独显测试；低端集显/后台标签/4K可能掉帧，自动档先降DPR；没有新增服务端/账号/云/遥测。真实手部未实采、Firefox/Safari未逐一验、旧demo.mp4仍v1.0。
- **v1.4需记住**：HTML礼物单文件~25MB起，内嵌照片/文字/音乐即私密内容，别误发/别承诺匿名；只读边界由UI移除+action guards双重，上传/新愿望/改字/再次导出在礼物里不可用；保留场景/设置/音乐/手势/照片抽放/已有愿望读。只读HTML不持久化新愿望/照片；内嵌自定义音乐只取导出当时mode=file的曲，刷新/切内置/导出短片后回原曲。改app/gift-helper后必须重建bundle否则check:gift失败或旧runtime。file://已用Chrome159真实测通；未对其它浏览器做手势兼容承诺。v1.4实际24张仅排程单测32.872s，12张已真实全展示到12/12；没有假称实拍24张。
- 用户偏好：中文回答；先盘点资源；复杂任务经同意可团队（本轮已授权5 teammate并行+独立审片）；对卡顿敏感，浏览器/服务器串行低并发、用完关；frontend-design/impeccable常驻，threejs组交付关。不复制参考视频素材/代码；新增归属说明已在THIRD_PARTY_NOTICES §5。

**交接一句话**：v1.6.0「手势更懂你」针对用户真机反馈“捏住和移动不太灵敏”，在新OK-aware几何/保持滞回/更快pinch时序、手腕OneEuro短轨迹与速度门控滑动上完成升级，并加入默认折叠本地诊断；原张手散星河/旋转、握拳聚树与场景视觉不变。本机Node288/288、Chrome85/85；最终文档/媒体/公网报告提交、threejs关闭、服务关闭、工作树干净。下一轮先读HANDOFF/README/QA/DESIGN，先说明方案等用户同意再动；如用户真机仍觉不够灵敏，优先让其打开设置里的手势诊断按真实读数继续定向微调。
