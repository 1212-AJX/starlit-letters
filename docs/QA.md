# 验收记录 · QA

- 日期：2026-12-22（Asia/Shanghai；v1.3.2「鎏金冬夜」）
- 机器：Windows 11，NVIDIA RTX 4060 Laptop 8 GB，Chrome 159（系统安装版，Playwright Core 驱动，ANGLE D3D11），Node v26.15.0
- 被测版本：**v1.3.2「极光松林灯谷 · 星尘涟漪坛 · 鎏金冬夜」**
- 版本文件：`package.json` / `package-lock.json` 均为 `1.3.2`
- 线上地址：<https://1212-ajx.github.io/starlit-letters/>

## 1. 最终结果总览（本机）

| 检查 | 结果 |
| --- | --- |
| `npm run check`（全部 18 个 JS 模块语法） | **通过**：原 16 个 + `fir-boughs.js` / `star-altar.js` |
| `npm test`（Node 原生单测） | **178 / 178**：原 101 项 + v1.3.2 流星拖尾方向回归 1（流星 27）+ 枝羽 25 + 星坛 22 + 鎏金鹿/场景 14 + 灯谷 15；v1.3.1 已删除灯饰模块与其 14 项测试 |
| `node scripts/qa.mjs`（真实 Chrome 端到端，本机最终版） | **72 / 72**；0 runtime、0 console error、0 WebGL shader error、0 第三方请求；原 63 项保留并全绿，v1.3 新增/加强 9 项回归（灯饰检查改为“独立灯层已彻底不在实时场景中”） |
| 同一套 QA 在 GitHub Pages 公网直接复跑 | **72 / 72**，0 failed；五类 error 全0、0 第三方请求；公网 headless rAF **212.3 fps**；流星拖尾专项 `vertexTailBehind=true`；见 §7 与随仓 `docs/qa-report.json` |
| 最终本地 QA（`artifacts/qa-local-v132.log`） | `generatedAt=2026-12-22T14:22:04.937Z`，`fps=202.6`，`passed=72 failed=0`；公网跑完后 `artifacts/qa-report.json` 与 `docs/qa-report.json` 保存最终公网原件 |
| 未锁帧 rAF（同一最终场景，独立 perf，1440×900；轴向修正不改变粒子/绘制预算） | 高 **219.6 fps** / 均衡 **237.1 fps** / 低 **238.0 fps**；`gl.getError()` 全 0 |
| 手机 390×844 性能（同一次 perf） | 均衡 **240.2 fps** / 低 **240.1 fps**；gl error 0 |
| 数据单位/时间线 | 入场仍为 **8.4 s**；照片/文字/愿望/星色存储键与格式保持 v1.2.1；纯静态、零构建、零第三方运行时请求 |

### 1.1 错误与声明核对

最终本地 QA 报告：`errors=[]`、`mobileErrors=[]`、`introErrors=[]`、`calmErrors=[]`、`camErrors=[]`（均为长度 0）；全部 runtime resource 均来自本站，无外链字体/CDN/遥测。实际浏览器 `hero` 加载后 WebGL 纹理数由 v1.3.0 的 44 降为 **38**，确认两盏灯占用的 CanvasTexture/Sprite 已不在渲染器资源里。

## 2. v1.3.1 变动（只做减法）

用户对 v1.3.0 的反馈：右上挂灯/左下提灯像贴上去的 2D 贴图，和场景不融合；其余改动认可。确认“直接去掉，剩下的不动”，因此 v1.3.1 **只移除两盏灯**：

- 删除 `js/winter-lanterns.js`（约183 KB CanvasTexture→Sprite 灯饰模块及全部 overlay/glow）与 `tests/winter-lanterns.test.mjs`（14项）；不在运行时、Git树或打包资源里留占位/隐藏灯。
- `js/app.js` 删除导入、`createWinterLanterns`/camera挂载、update及渐亮门控、`setQuality`、debug `__starlit.winterLanterns`；不再创建任何灯笼纹理/Sprite。
- `scripts/qa.mjs` 把“两盏灯在场”的断言替换为“独立灯饰层已从实时场景彻底不存在”；其余星坛/枝羽/金鹿/灯谷/手势/照片/导出回归只删除 lantern 字段，不断言或调整任何保留画面的行为。
- `package*.json` 版本升到 **1.3.1**，`check` 由 19 改18模块；README、设计、交接、归属与媒体更新；旧 v1.3.0 的最终实拍、导出含灯，已全部被 v1.3.1 无灯实拍替换，旧 `lantern-village.png` 展板已删除。
- `js/star-altar.js`、`js/fir-boughs.js`、`js/valley-sky.js`、`js/winter-fauna.js` 等**视觉与逻辑均未改**；`index.html/css/i18n/music/store/gesture` 也未改。星坛、松林灯谷、金鹿、金色串灯、窗灯与雪面暖光仍按 v1.3.0 保留，仅两盏独立前景/悬枝灯消失。

### 2.1 v1.3.2 流星拖尾方向修复（唯一产品改动）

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

## 4. 真实 Chrome 自动化验收范围（72项）

最终 `scripts/qa.mjs` 实际走完同一Chrome的桌面/手机/首访/减弱动效/假摄像头上下文：

- 启动/装载：10原创示例、六键工具栏、高画质82k单缓冲树、1,700星芒、28球/12心/8结、星坛高画质12.8k steady且父级为scene、7 camera-space fauna actor、aurora/fauna/ribbon/fireworks/starSnow/starAltar挂载及无`winterLanterns`/无灯饰camera子节点；无runtime错误；初始高画质rAF≥40实际199.6。
- 原有回归：手放烟花、星屑点按入shader/localStorage、拖拽到精确高度、两层持久、恢复原色、点击照片/翻页/Esc、捏合放大2.68×/释放回位/按住不重开3条、空愿望/提交/重读/刷新、上传/改说明/持久化/单张删除/IndexedDB清行/示例恢复、声音手势启动/暂停、自动环绕偏好、三档切换。
- v1.3 散开：mix≈.2/.5/.94/1检查星坛/鹿/挂饰退出；星海截图/强制流星；折返回星海；回树halos0/ornaments true/mix0/星坛steady/鹿可见/同一缓冲82k+30k。
- 质量同切：high→balanced后points43,000、boughs16,000、altar8,200、fauna actors5，errors=[]。
- 四类真实下载：两版PNG与两版MP4落盘、正确尺寸/编解码；结果框渲染；Esc后renderer live。
- 手机390×844：无横向溢出；工具栏在视口内；43k/16k/星坛steady；8星屑全屏内0压HUD；底部sheet/wish/export在视口；0错误。
- 手机入场：约3.2s星坛live、points43000；跳过按钮可达无溢出；Esc后完整hero；0错误。
- 首访入场：0.95s隐藏UI/照片0/树未起/altar live无ripple/wake/settle；随后1.62/2.35/3.55/4.25/5.0/6.15/7.35s采样并保存截图；7.0s后标题/工具栏可见；intro1星坛steady；重播后live且UI等待；跳过下一帧steady；同会话重访自动跳过；0错误。
- 减弱动效：`reducedMotion:"reduce"`下intro1、altar steady/reduced/time0/settleU1/liveU0、鹿/枝羽在场且自动选balanced（43,000/16,000/8,200）；0错误；截图 `artifacts/screenshots/17-reduced-motion-1440.png`。
- 假摄像头：本地MediaPipe加载、640×480预览、按钮/隐藏、关闭释放轨道/销毁tracker、0错误（未采真人轨迹）。

原始报告原件最终存 `docs/qa-report.json`；本机日志 `artifacts/qa-local-v132.log`；实拍 `artifacts/screenshots/01…17`（ignored），导出 `artifacts/deliverables/`（ignored）。

## 5. 导出实测（v1.3.2 本机最终 QA 下载文件）

| 产物 | 尺寸 / 时长 / 帧率 | 编解码 / 大小 |
| --- | --- | --- |
| 明信片·横版 | **2400 × 1500 PNG** | 5,079,440 B（约5.08MB）；标题/愿望/边线/品牌，无灯饰 |
| 明信片·竖版 | **1350 × 1688 PNG** | 3,155,238 B（约3.16MB）；独立竖构图，左侧金鹿/右侧村落/星坛前弧，无灯饰 |
| 星动短片·横版 | **1920 × 1080，9.962333 s，30000/1 fps** | H.264+AAC，11,751,191 B（约11.75MB） |
| 星动短片·竖版 | **1080 × 1920，9.940063 s，30000/1 fps** | H.264+AAC，12,837,028 B（约12.84MB） |

- [新明信片横版](media/postcard-landscape.jpg)/[竖版](media/postcard-portrait.jpg) 由本次实际下载PNG转JPG展示；[短片横版抽帧](media/starfilm-landscape-sheet.jpg)/[竖版](media/starfilm-portrait-sheet.jpg) 用本次最终MP4约2.2/4.4/6.6/8.8s抽4帧，均无灯饰；新星坛稳态/新谷/新鹿/新枝羽正常进入导出。烟花/星点瞬间状态每次随机，不依赖像素完全一致；连续导出第二段有音轨回归仍通过。

## 6. 视觉反馈、处理与局限

- **灯饰判断**：v1.3.0 的独立灯由 `winter-lanterns.js` 用Canvas2D画在贴图上，再作为相机空间Sprite叠加；即使有雪帽/窗框/玻璃渐变与呼吸光，也缺真实受光面、透视变化、地面反射，用户实测观感“像贴图、很丑”。这不是靠继续调色或加细节能解决的方向；v1.3.1 直接删除，不加替代灯。保留的暖意是背景木屋暖窗、静态串灯点光、雪面暖色反光、金鹿暖白灯珠与莓红丝带。
- **独立审片**（v1.3.0时期只读审片）：确认星坛与极光灯谷方向成立、世界层次/材质/光提升；早期指出星坛糊白、鹿区串灯抢轮廓、灯饰/枝羽造型等，其中星坛聚形、串灯净空、鹿v2已调整；v1.3.1采用用户最终审美裁定移除灯饰。对“发光粒子针叶不是真实深绿实体枝、鹿偏镂空线框珠宝感”的取舍已在§3.1/3.3说明，不宣称写实/AAA。
- **未测范围**：真实手部轨迹未实采（手势识别核心未改，v1.2.1捏合回归仍通过）；Firefox/Safari/iOS未逐一验；390×844移动实测，360宽未单独断言；性能为RTX4060 Laptop无锁帧headless rAF实测，前台刷新率/低端集显/4K/后台标签可能更低，自动档先降DPR。
- **2.5D/插画取舍**：背景与暖窗为固定屏幕构图/相机对齐的绘制层，不随环绕产生世界视差；金鹿为原创Camera-space Sprite（7–9fps重绘），不是3D骨骼，不在雪地行走；星坛外环r6.05手机两侧只留前弧；极端超宽/折叠屏未逐一调校；旧 `docs/media/demo.mp4` 仍为v1.0未重录。
- **历史**：v1.3.0本机/公网72/72、Node191/191，含现已移除的灯饰；v1.3.1回到Node177/177、Chrome72/72；v1.3.2修流星拖尾后Node178/178、Chrome72/72。v1.2.1本机/公网63/63、Node101/101；v1.2 60/60、84/84；v1.1 51/51。所有旧回归保留在本轮72与178中。

## 7. 复现命令与公网部署复验

```powershell
npm install            # 仅QA需要 playwright-core；页面运行不需要
npm run check          # 18模块
npm test               # 178项
npm start              # 只开一个本地服务，http://127.0.0.1:4173；测完关闭
node scripts/qa.mjs    # 单个主Chrome，末段短暂假摄像头实例，约2分钟
```

公网复验不需本地服务：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`，完成后把最终公网 `artifacts/qa-report.json` 复制到 `docs/qa-report.json`。截图/下载均写 `artifacts/`（ignored）。设计说明：[DESIGN.md](DESIGN.md)。交接：[HANDOFF.md](../HANDOFF.md)。

### 7.1 v1.3.2 公网最终复验

- **部署**：v1.3.2 发布提交 `eb1f1c7ec0b8a31df90177b6ca17f8e27df1ff05`（`fix(v1.3.2): trail meteors behind their moving heads and add direction regression`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51081484969** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51081484969>）。
- **线上资源核对**：无本地服务读取公网 `package.json` 为 **1.3.2**；公网 `js/meteor-field.js` 已包含 `aHead.xy - aDir * along + side * across` 且旧 `aHead.xy + aDir * along` 不存在；本机4173端口空闲。
- **公网自动验收**：**72 / 72通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors`全空（长度0）；公网headless rAF **212.3 fps**（RTX4060 Laptop ANGLE D3D11）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-22T14:27:26.015Z`。原流星验证在公网实际ShaderMaterial读到 `active=3, vertexTailBehind=true, oldForwardTailAbsent=true, positiveAlongIsTail=true, usesAdditiveHDR=true`；星坛、金鹿、灯谷、枝羽、去灯、三档、手机、减弱动效、手势、导出全保持72项通过。
- **公网最终导出实测**（FFprobe，均无灯饰）：明信片横版 **2400×1500 PNG，5,080,632 B（约5.08MB）**；竖版 **1350×1688 PNG，3,223,545 B（约3.22MB）**；短片横版 **1920×1080，H.264+AAC，9.970867 s，13,508,543 B（约13.51MB）**；竖版 **1080×1920，H.264+AAC，9.940000 s，13,776,344 B（约13.78MB）**。体积随随机烟花/星点瞬间略变，尺寸/时长/编解码稳定。
- **最终文档**：公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md` 并提交推送；本轮仅修复流星拖尾轴向与补回归，不改任何其他场景。
