# 验收记录 · QA

- 日期：2026-12-22 深夜至 12-23 凌晨（Asia/Shanghai；v1.4.0「把这一夜寄给你」）
- 机器：Windows 11，NVIDIA RTX 4060 Laptop 8 GB，Chrome 159（系统安装版，Playwright Core 驱动，ANGLE D3D11），Node v26.15.0
- 被测版本：**v1.4.0「HTML 回忆礼物页 · 逐张入镜的星动短片 · 鎏金冬夜」**
- 版本文件：`package.json` / `package-lock.json` 均为 `1.4.0`
- 线上地址：<https://1212-ajx.github.io/starlit-letters/>

## 1. 最终结果总览（本机）

| 检查 | 结果 |
| --- | --- |
| `npm run check`（22 个应用/构建模块语法） | **通过**：原18模块 + `film-showcase.js` / `gift-export.js` / `gift-entry.js` / `build-gift-runtime.mjs`；另 `npm run check:gift` 预构建产物一致 |
| `npm test`（Node 原生单测） | **233 / 233**：保留 v1.3.2 的178项；新增 gift-export 21项、film-showcase 32项、音乐文件保真/准备态 2项 |
| `npm run build:gift` | 通过：esbuild 预打包 **34 模块**，`gift-runtime.bundle.js` 1,601,627 B，external/dynamic import 0，SHA256 `8a582e4f…`；主站运行时不需要构建 |
| `node scripts/qa.mjs`（真实 Chrome 端到端，本机最终版） | **80 / 80**；0 runtime、0 console error、0 WebGL shader error、0 第三方请求、0 gift error；原72项回归保留并新增/加强8项 v1.4断言 |
| 同一套 QA 在 GitHub Pages 公网直接复跑 | **80 / 80**，0 failed；六类 error 全0、0 第三方请求；公网 headless rAF **224.8 fps**；含真实公网导出的 HTML 从磁盘 `file://` 离线全链路；见 §7 与随仓 `docs/qa-report.json` |
| 最终本地 QA（`artifacts/qa-local-v140-final.log`） | `generatedAt=2026-12-22T15:58:01.993Z`，`fps=220.8`，`passed=80 failed=0`；公网跑完后 `artifacts/qa-report.json` 与 `docs/qa-report.json` 保存最终公网原件 |
| 未锁帧 rAF（同一最终场景，独立 perf，1440×900；轴向修正不改变粒子/绘制预算） | 高 **219.6 fps** / 均衡 **237.1 fps** / 低 **238.0 fps**；`gl.getError()` 全 0 |
| 手机 390×844 性能（同一次 perf） | 均衡 **240.2 fps** / 低 **240.1 fps**；gl error 0 |
| 数据单位/时间线 | 入场仍为 **8.4 s**；正常站本地照片/文字/愿望/星色键保持；`file://` 只读礼物读取内嵌 payload、不读写 IndexedDB；零第三方运行时请求 |

### 1.1 错误与声明核对

最终本地 QA 报告：`errors=[]`、`mobileErrors=[]`、`introErrors=[]`、`calmErrors=[]`、`camErrors=[]`、`giftErrors=[]`（均为长度 0）；全部 runtime resource 均来自本站，无外链字体/CDN/遥测。离线礼物页独立的请求监测只有 `file://`/`data:`/`blob:`，无 HTTP(S) 请求。实际浏览器 `hero` 加载后 WebGL 纹理数仍为 **38**（v1.3.1 去灯后无新增独立贴图资源）。

## 2. v1.4.0 新增功能与实现核对

### 2.1 HTML 回忆礼物页（自包含、只读）

- **入口与打包**：正常站「寄出这一晚」原按钮文案增加 `/ HTML`，导出弹窗新增全宽金色卡「HTML · 回忆礼物页」。点击后在当前浏览器本地 `collectGiftPayload`：全部当前照片（示例或用户上传，最多24）→ JPEG data URL、标题/副标题/收件人、愿望、星色 `{id,y}`、画质/自动环绕/音量/当前树或星河；音乐若正在使用用户本地曲，则读取 `music.fileBlob` 并转 base64，否则内置原创合成乐。随后 `packGiftHtml` 同源读取干净 `index.html`、三份CSS+fonts.css、4个woff2字体、预构建 runtime、MediaPipe SIMD wasm loader/wasm/model，全部内联。生成纯静态单文件，默认名 **星愿来信-回忆礼物.html**。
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

- `index.html` 的回忆区按钮下新增小字：**「建议选 10 张：短片节奏最舒服；最多 24 张，全部都会展示，照片越多导出越久、文件越大。」** `js/i18n.js` 有英文对应；`css/style.css .upload-advice` 12px、低对比暖灰蓝，已验证手机/桌面不溢出。真实 Chrome QA 读取 DOM 确认文案。只读 HTML 礼物中该上传建议随上传区一起移除，避免误导收礼人（收礼页显示只读说明）。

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

## 4. 真实 Chrome 自动化验收范围（80项）

最终 `scripts/qa.mjs` 实际走完同一Chrome的桌面/手机/首访/减弱动效/假摄像头上下文：

- 启动/装载：10原创示例、六键工具栏、高画质82k单缓冲树、1,700星芒、28球/12心/8结、星坛高画质12.8k steady且父级为scene、7 camera-space fauna actor、aurora/fauna/ribbon/fireworks/starSnow/starAltar挂载及无`winterLanterns`/无灯饰camera子节点；无runtime错误；初始高画质实际220.8fps。
- 原有回归：手放烟花、星屑点按入shader/localStorage、拖拽到精确高度、两层持久、恢复原色、点击照片/翻页/Esc、捏合放大2.68×/释放回位/按住不重开3条、空愿望/提交/重读/刷新、上传/改说明/持久化/单张删除/IndexedDB清行/示例恢复、声音手势启动/暂停、自动环绕偏好、三档切换。
- v1.3 散开：mix≈.2/.5/.94/1检查星坛/鹿/挂饰退出；星海截图/强制流星；折返回星海；回树halos0/ornaments true/mix0/星坛steady/鹿可见/同一缓冲82k+30k。
- 质量同切：high→balanced后points43,000、boughs16,000、altar8,200、fauna actors5，errors=[]。
- 四类五份真实下载：两版PNG、两版MP4、1份自包含HTML落盘，正确文件名/大小；两版短片状态与完成提示均为21.5秒/10张回忆，成片实测21.42s；HTML结果卡显示图片/音乐/大小并可预览；Esc后renderer live。
- 手机390×844：无横向溢出；工具栏在视口内；43k/16k/星坛steady；8星屑全屏内0压HUD；底部sheet/wish/export在视口；0错误。
- 手机入场：约3.2s星坛live、points43000；跳过按钮可达无溢出；Esc后完整hero；0错误。
- 首访入场：0.95s隐藏UI/照片0/树未起/altar live无ripple/wake/settle；随后1.62/2.35/3.55/4.25/5.0/6.15/7.35s采样并保存截图；7.0s后标题/工具栏可见；intro1星坛steady；重播后live且UI等待；跳过下一帧steady；同会话重访自动跳过；0错误。
- 减弱动效：`reducedMotion:"reduce"`下intro1、altar steady/reduced/time0/settleU1/liveU0、鹿/枝羽在场且自动选balanced（43,000/16,000/8,200）；0错误；截图 `artifacts/screenshots/17-reduced-motion-1440.png`。
- 假摄像头：本地MediaPipe加载、640×480预览、按钮/隐藏、关闭释放轨道/销毁tracker、0错误（未采真人轨迹）。
- 离线HTML礼物：通过`file://`打开刚从正常站真实导出的文件（Chrome fake-camera同实例新页），确认boot ready/visionReady/photos10、无外网请求；只读DOM边界；真实照片focus→next→close、随机抽出→放回；已有愿望只读不改；内嵌原曲点击播放；`#btnCam`主动开启后嵌入模型运行videoW640并再关闭；全流程giftErrors0/giftExternal0。另由ignored探针真实重测12照片+自定义WAV的整个导出/离线播放链路（见§2.1）。
- 额外手机视口实测（ignored探针）：同一最终HTML在390×844 `isMobile`打开，scrollWidth=390无横向溢出，收礼底部sheet占x6..384/y207..764，抽一张/放回去两键各166px在屏内且可见，upload/advice均不存在，0错误；截图 `docs/media/v14-gift-mobile.png`。

原始报告原件最终存 `docs/qa-report.json`；本机日志 `artifacts/qa-local-v140-final.log`；实拍 `artifacts/screenshots/01…18`（ignored），导出 `artifacts/deliverables/`（ignored）。自定义音乐/12张与24张边界验证报告在ignored `artifacts/gift/custom-12-report.json`、`artifacts/gift/` 的录屏；正式QA报告包括最终本机/公网80项。

## 5. 导出实测（v1.4.0 本机最终 QA 下载文件）

| 产物 | 尺寸 / 时长 / 帧率 | 编解码 / 大小 |
| --- | --- | --- |
| 明信片·横版 | **2400 × 1500 PNG** | 5,081,461 B（约5.08MB）；标题/愿望/边线/品牌 |
| 明信片·竖版 | **1350 × 1688 PNG** | 3,223,787 B（约3.22MB）；独立竖构图，左侧金鹿/右侧村落/星坛前弧 |
| 星动短片·横版 | **1920 × 1080，21.423500 s，30000/1 fps** | H.264+AAC，29,425,229 B（约29.43MB）；10张逐张展示，完成提示21.5秒 |
| 星动短片·竖版 | **1080 × 1920，21.417938 s，60000/1001≈59.94fps** | H.264+AAC，29,896,316 B（约29.90MB）；10张逐张展示，完成提示21.5秒 |
| HTML 回忆礼物·单文件 | **schema starlit-gift/1，内嵌10张示例、原创音乐、Three/MediaPipe/模型** | 26,647,225 B（约25.4MiB）；用`file://`打开正常、无外链 |

- [新明信片横版](media/postcard-landscape.jpg)/[竖版](media/postcard-portrait.jpg) 由本次实际下载PNG转JPG展示；[短片横版抽帧](media/starfilm-landscape-sheet.jpg)/[竖版](media/starfilm-portrait-sheet.jpg) 取本次最终MP4约0.9/2.95/9.3/13.0/15.5/20.2s六幕：树→逐张照片放大/停留/飞回→星河→归树→愿望。额外实测12张与上传WAV时HTML约26.0MB、短片23.3s档31.3MB且离线声音正常；24张时长32.872s由单测锁定。录制帧率/大小随机器与随机星点/烟花瞬间略有差异，时长/编解码/尺寸稳定；连续导出第二段有音轨回归通过。

## 6. 视觉反馈、处理与局限

- **v1.4 礼物页取舍**：这是自包含 `file://` 单页，为离线手势嵌入SIMD版 MediaPipe wasm与模型（合计约17.2MB原始/编码后更大），因此空壳也约25MB；照片多/自定义音乐大时还会增加。收礼页只读是用户明确要求：上传入口、新愿望/删除、文字/手写说明编辑、再次导出都关闭；已有愿望阅读、照片翻看/放回、手势、音乐、场景/体验偏好保留。普通站送礼者端仍可编辑上传；只读礼物不能恢复编辑（需回原站），这是有意的边界。
- **v1.4 内嵌自定义音乐**：只带导出时 `music.mode==='file'` 的当前本地曲；若此前调用过内置配乐/导出短片/刷新而回到内置模式，则只带内置原创曲。原站自定义音乐仍不持久，刷新不保留；只有写进HTML的那一份随文件走。未支持选择多首/在线曲库；无音频自动播放（浏览器要求用户手势）。礼物页保留原创SFX；自定义曲播放时部分交互声效沿用现有Music规则。
- **v1.4 短片边界**：最多24张全部展示；不截断>10。总时长随张数增加，24张约32.9秒且录制实时等待更久（低端设备可能更慢，需保持前台）；若希望10秒旧节奏可在选择前少放照片，页面已给建议10张。纸卡可能因照片长宽比而宽度不同（横图宽、竖图窄而高），都contain不裁切。胶片非动画电影/转场仍受30fps浏览器录制与VFR起止几十毫秒抖动影响。手机录制按钮仍为旧支持，v1.4仅本机Chrome1440实拍横竖；未逐一在低端手机实测约33秒录制。
- **灯饰判断**：v1.3.0 的独立灯由 `winter-lanterns.js` 用Canvas2D画在贴图上，再作为相机空间Sprite叠加；即使有雪帽/窗框/玻璃渐变与呼吸光，也缺真实受光面、透视变化、地面反射，用户实测观感“像贴图、很丑”。这不是靠继续调色或加细节能解决的方向；v1.3.1 直接删除，不加替代灯。保留的暖意是背景木屋暖窗、静态串灯点光、雪面暖色反光、金鹿暖白灯珠与莓红丝带。
- **独立审片**（v1.3.0时期只读审片）：确认星坛与极光灯谷方向成立、世界层次/材质/光提升；早期指出星坛糊白、鹿区串灯抢轮廓、灯饰/枝羽造型等，其中星坛聚形、串灯净空、鹿v2已调整；v1.3.1采用用户最终审美裁定移除灯饰。对“发光粒子针叶不是真实深绿实体枝、鹿偏镂空线框珠宝感”的取舍已在§3.1/3.3说明，不宣称写实/AAA。
- **未测范围**：真实手部轨迹未实采（手势识别核心未改，v1.2.1捏合回归仍通过）；普通站Chrome/Edge桌面扩展已验，但Firefox/Safari/iOS及无SIMD浏览器的HTML礼物手势未逐一验；390×844普通站移动实测，最终v1.4礼物离线页功能实测在Chrome1440；未逐个在手机真实录制24张。性能为RTX4060 Laptop无锁帧headless rAF实测，前台刷新率/低端集显/4K/后台标签可能更低，自动档先降DPR。
- **2.5D/插画取舍**：背景与暖窗为固定屏幕构图/相机对齐的绘制层，不随环绕产生世界视差；金鹿为原创Camera-space Sprite（7–9fps重绘），不是3D骨骼，不在雪地行走；星坛外环r6.05手机两侧只留前弧；极端超宽/折叠屏未逐一调校；旧 `docs/media/demo.mp4` 仍为v1.0未重录。
- **历史**：v1.4.0本机/公网80/80、Node233/233；v1.3.2 Node178/178、Chrome本机/公网72/72；v1.3.1 Node177/177、Chrome72/72；v1.3.0本机/公网72/72、Node191/191（含已移除灯饰）；v1.2.1 63/63、Node101/101；v1.2 60/60、84/84；v1.1 51/51。旧回归均保留并纳入本轮80与233。

## 7. 复现命令与公网部署复验

```powershell
npm install            # 开发/QA需要 playwright-core + esbuild；日常页面运行不需要
npm run check          # 22模块
npm test               # 233项
npm run check:gift     # 确认 js/gift-runtime.bundle.js 与当前源一致
npm run build:gift     # 改 gift 运行时/app 后重新生成（不要手改 bundle）
npm start              # 只开一个本地服务，http://127.0.0.1:4173；测完关闭
node scripts/qa.mjs    # 单个主Chrome，末段短暂假摄像头实例并开刚导出的file://礼物，约3分钟
```

公网复验不需本地服务：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`，完成后把最终公网 `artifacts/qa-report.json` 复制到 `docs/qa-report.json`。截图/下载均写 `artifacts/`（ignored）。设计说明：[DESIGN.md](DESIGN.md)。交接：[HANDOFF.md](../HANDOFF.md)。

### 7.1 v1.4.0 公网最终复验

- **部署**：v1.4.0 发布提交 `a50d54119c9371ce89032150545182cf496f64dd`（`feat(v1.4.0): add self-contained HTML memory gift and photo-by-photo starfilm`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51103683240** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51103683240>）。
- **线上资源核对**：无本地服务读取公网 `package.json` 为 **1.4.0**；`js/film-showcase.js`、`js/gift-export.js`、`scripts/build-gift-runtime.mjs` HTTP200；重新下载公网 `js/gift-runtime.bundle.js` 为完整 **1,601,627 B**，SHA256 `8a582e4f7fd2dd03cc141e3ea04b52dc05cfb1365846a8516505dd9869a5f10a` 与本机commit产物一致（首次 curl max-time25只读了1.24MB被截断，加长后完整并哈希相等；浏览器公网导出也自行校验runtime特征/实际成功）；本机4173端口空闲。
- **公网自动验收**：**80 / 80通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors / giftErrors`全空（长度0）；公网headless rAF **224.8 fps**（RTX4060 Laptop ANGLE D3D11）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-22T16:08:27.058Z`。公网正常站成功导出两版10张21.5秒档短片/明信片/HTML，并把该公网导出的真实HTML从`file://`打开：boot ready、10张照片、只读边界、抽翻放、已有愿望只读、内嵌原创音乐、主动开启嵌入模型摄像头、零外部请求与零错全部通过。
- **公网最终导出实测**（FFprobe）：明信片横版 **2400×1500 PNG，5,079,719 B（约5.08MB）**；竖版 **1350×1688 PNG，3,222,651 B（约3.22MB）**；短片横版 **1920×1080，H.264+AAC，21.418125 s，29,512,532 B（约29.51MB）**；竖版 **1080×1920，H.264+AAC，21.417938 s，29,847,581 B（约29.85MB）**；HTML回忆礼物 **26,646,615 B（约25.4MiB）**。体积随随机烟花/星点瞬间、压缩与编码波动略变；尺寸/时长档/编解码稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md` 并提交推送；此后不改产品代码。本轮新增HTML礼物与逐张照片短片，未改其他场景视觉。
