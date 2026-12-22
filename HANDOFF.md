# 星愿来信 · 新对话交接摘要（v1.3.0「鎏金冬夜」）

> 新对话先读本文件，再按需读 [README.md](README.md)、[docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。最后更新：2026-12-22（Asia/Shanghai）。数字来自最终实跑，不把计划当完成。

## 1. 一眼现状

| 项目 | 现状 |
| --- | --- |
| 工作区 | `E:\圣诞树 3D 可交互版本`（Windows 11，PowerShell；本会话最终策略 danger-full-access） |
| 远端/分支 | `origin` = `git@github.com:1212-AJX/starlit-letters.git` · `main` |
| 当前版本 | **1.3.0**（`package.json`/`package-lock.json`） |
| 当前提交 | 功能/初始文档 `112e415`（`feat(v1.3): gilded winter night with star altar, fir boughs, lanterns and light village`）；随后公网验收文档提交见 `git log -3 --oneline`/HEAD |
| 线上地址 | **https://1212-ajx.github.io/starlit-letters/**（GitHub Pages） |
| 最新验收 | **Node 191/191；真实 Chrome QA 72/72（本机最终版）＋72/72（公网最终版）**；五类 error 全0；第三方请求0；[公网原件](docs/qa-report.json)生成于 `2026-12-22T13:54:52.161Z` |
| 性能 | 最终候选未锁帧 headless rAF：1440×900 高229.7 / 均衡239.5 / 低239.2 fps；390×844 均衡240.3 / 低240.1；完整QA本机高206.7 fps、公网203.5 fps；RTX4060 Laptop ANGLE D3D11 |
| 本地测试服务 | 本机与公网复验均完成；4173端口空闲、无运行中的本地服务/后台浏览器。 |
| 技能 | 常驻 frontend-design + impeccable；本轮 hotplug 启用 `threejs` 10 个子技能（实际读取/使用 game-director、aaa-graphics-builder、aaa-vfx-builder、debug-profiler、qa-release）；交付前已关闭并确认列表为空。 |
| 旧录屏 | `docs/media/demo.mp4` 仍是 v1.0，不是v1.3当前视觉；v1.3实拍/分镜/公网导出见 docs/media 与 `artifacts/` |

## 2. v1.3.0 本轮做了什么（用户已确认的需求）

用户给4段抖音参考，批准“底座精致化、鹿/灯重设计、背景更美、枝干更饱满且散开不出bug”，并要求开启智能体与技能全力完成。

1. **极光松林灯谷（重写 `js/valley-sky.js`）**：删除尖峭冰峰；墨夜蓝+淡雅集中极光、圆润纸雕远山/雪丘/多雾冷杉、右侧山腰教堂/4静态木屋+远景灯屋、暖窗暖池、柔和串灯小径。宽/高独立布局；鹿安全区硬净空；动态overlay API不变；绘制一次/quality/seed可复现。`tests/valley-sky.test.mjs` 15项。
2. **星尘涟漪坛（新增 `js/star-altar.js`）**：4层 GPU广告牌粒子+细丝，冷银/冰蓝/淡紫+少量烛金。0.25–1.2s银丝潜行→1.55落地三圈涟漪→同向旋入成6.05霜银外环/4.1冰蓝三股主带/3.4淡紫断弧/2.56&2.24内环/八瓣罗盘花窗/六道拱尘→2.2–5.75金尘沿入场螺旋上升相接→5.8–8.1收成常驻余辉。入场总长仍8.4s。高/中/低 12.8k/8.2k/4.6k，4 draw calls、无贴图、update零分配。steady跳过/再访/导出，reduced静帧，galaxy mix .04–.48淡净，回聚恢复，dim衰减。`tests/star-altar.test.mjs` 22项。
3. **枝羽（新增 `js/fir-boughs.js`，根集成 `app.js`）**：纯数据确定性；9层×14主枝+羽状小枝/三叉/顶梢；high30k/balanced16k/low7.2k；主粒子高/中/低 82k/43k/19.7k = 原52k/27k/12.5k + 枝羽。根 `buildParticleGeometry(count,tier)` 把新数组追加到**同一个主粒子 BufferGeometry** 并共享原 shader/morph；不是独立实体枝条，所以散开全走，回聚同生。集成把 `aSize*2.55`、`aColorA*1.18`让羽状形态可读；`boughField` debug含原始数组、stats、tier,totalCount,baseCount。`tests/fir-boughs.test.mjs` 25项。
4. **鎏金星鹿（重写 `js/winter-fauna.js` Deer部分）**：保留相机空间低帧率Sprite/投影/viewOffset/木屋动画/质量/fade/reduced/dispose。主鹿深琥珀底+四层香槟/玫瑰金骨架、花丝、灯珠与鹿角、莓红蝴蝶结；wide stag .792/.756/.184、fawn .942/.825/.09、doe .872/.742/.062 α.56、far .729/.735/.046 α.46；portrait mini stag .916/.676/.058、fawn .076/.623/.041。`FAUNA_SUMMARY.wide.cabins` 实际[3,2,1]。`tests/winter-fauna.test.mjs` 14项。
5. **提灯/挂灯（新增 `js/winter-lanterns.js`）**：相机空间 CanvasTexture→Sprite，无外部素材；雪地黄铜提灯（600×900，蜂蜜橙玻璃/蜡芯/雪帽/冬青莓红结）+右上覆雪松枝锻铁挂灯（1200×900，铁艺/雪帽/琥珀火）。wide2灯6sprites，portrait1灯（x.23/y.682/h.086）3sprites，glow+局部呼吸overlay；大图只创建/换档画，局部overlay上限10/7fps、低档静态。`lanternFade(0,0,1)=0`；app传 `lanternIntro=clamp((ie-3.6)/2.8,0,1)`，所以前3.6s两灯完全隐藏，之后渐亮，skip/revisit/export全亮；galaxy≥.52隐藏；reduced定格。`tests/winter-lanterns.test.mjs` 14项。

根代理改了 `app.js`（导入/实例化/update/quality/debug及枝羽归并）、`scripts/qa.mjs`（63→72断言）、`package*.json`（版本+check含3新模块）、README/docs、媒体。`index.html/css/i18n/store/gesture/music` 等没有改动。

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

### 3.3 winter-lanterns.js
```js
const winterLanterns=createWinterLanterns({THREE,camera,quality:activeTierName,seed:20261225});
camera.add(winterLanterns.group);
winterLanterns.update(dt,time,{galaxy:state.mix,intro:lanternIntro,dim:sceneDim,reduced:reducedNow});
winterLanterns.setQuality(activeTierName); // dispose如需要
```
- 返回 `{group,update,setQuality,dispose,quality,layout,activeCount,activeSprites,alpha}`；父级必须camera（camera已在scene）。
- 槽位宽屏：carriage .362/.855/h.175 地面锚；bough .925/.245/h.215 玻璃中心；portrait：carriage .23/.682/h.086（实拍确认在左下photo右/蓝礼盒上方空档）。aspect>1.6仅微移挂灯x使松枝仍在右边界入画。所有sprite `raycast=()=>{}`不抢点击。
- 曾因 `addStops`不支持成对梯度导致真实Canvas addColorStop NaN崩溃，已修为同时支持flat和`[[off,color],...]`，严格语义审计0违规。不要再引入非finite offset/坐标。
- 大底图静态；局部overlay有更新频率上限；不要每帧重画整张600×900/1200×900。

### 3.4 winter-fauna.js
- 公共API同前；现在 `FAUNA_SUMMARY.version=1.3.0`, wide deer [4,3,2]/cabins[3,2,1], portrait deer[2,2,2]/cabins1；纯helper新增 `GILT_DEER_PALETTE/STYLES,giltDetailPlan,giltDeerTwinkle,giltDeerPose,faunaSlotRect`。新canvas比旧大（主鹿620×835高质），若再调α先看实拍。不要动gesture相关。
- 实拍观感已确认为暖金线框珠宝鹿，不是冷白实心；鹿区背景由valley清冷留空（见下）。

### 3.5 valley-sky.js
- `paintValleyBackdrop(canvas,{quality='high',seed=20261225})`、`createAuroraOverlay({THREE,camera,quality,seed})->{mesh,update(time,{galaxy,dim,reduced}),setQuality,dispose}`不变。
- 宽/高布局独立；high1920长边/均衡1536/低1280（模块内部常量）；静态绘制一次。`zones.deer/stag/doe/fawn`净空、`deerFade()`硬0在stag。串灯横屏仅村径x≤.752、approach x≥.832极暗、ridge x≥.968极右；主径 halo/tint后调 .045/.045,width .0072→.005，避免像金色烟雾。不要为了让背景更亮把路径/暖池穿过鹿区，tests/valley-sky.test.mjs会拦。
- 新极光5薄绸顶部渐隐/树湾/标题/倒计时遮罩；纸雕雪丘/林山；main等窗外色不要与HUD或标题抢。

## 4. 文件地图（在旧版基础上新增/改动）
- 新：`js/fir-boughs.js`、`js/star-altar.js`、`js/winter-lanterns.js`；新tests：`fir-boughs.test.mjs`、`star-altar.test.mjs`、`winter-fauna.test.mjs`、`winter-lanterns.test.mjs`、`valley-sky.test.mjs`。
- 改：`js/app.js`（关键行可grep `buildBoughField`/`starAltar`/`winterLanterns`/`boughField`/`lanternIntro`）；`js/valley-sky.js`、`js/winter-fauna.js`重写；`scripts/qa.mjs`；`package*.json`；README/DESIGN/QA/THIRD_PARTY/HANDOFF；`docs/media/`新v1.3实拍。
- debug `__starlit`新增 `starAltar,winterLanterns,boughField`；原有 state/photos/wishes/gesture/focus等保留。
- `js/app.js`中枝羽集成：原52k loop数组seeding保持不动；追加后循环生成aGalaxy与颜色；边界包络sphere44仍覆盖。`boughField`用`{...boughField,tier,totalCount:total,baseCount:count}`保留typed arrays+stats，可debug。

## 5. 测试/性能/导出结果
- `npm run check`：19模块语法。
- `npm test`：**191/191**（原101+新90）。若以后只跑某模块可直接 `node --test tests/fir-boughs.test.mjs`等。
- `node scripts/qa.mjs`：**72/72**，最终本机报告 generatedAt `2026-12-22T13:47:16.662Z` UTC，fps206.7，errors五类全0。不要只看通过数，docs/QA §3列了新增断言。
- 单测曾遇的测试健壮性同步（不是弱化行为）：reduced模式自动选balanced→期望更新为43,000/16,000/8,200；skip后先等下一帧星坛steady/lamp alpha>0.95再取状态（DOM先变、下一帧图形状态跟随）；fauna summary cabins实际[3,2,1]；-0用Object.is/近0检查；valley paths调亮需保持approach/ridge<main的相对断言（已在实现端把approach/ridge同步调暗）。
- `artifacts/perf-v13-final.log`：高229.7/均衡239.5/低239.2 desktop；mobile均衡240.3/低240.1；high canvas[1440,900], points82000,boughs30000,altar12800,lanternSprites6,faunaActors7。rAF在无锁帧headless可以超240，前台浏览器受刷新率限，不当作真实用户设备保证。
- 导出本地最终：明信片5,155,174 / 3,201,466 B；短片横9.942767s 13,416,597 B，竖9.940000s 13,794,895 B；H264+AAC 30fps，尺寸2400×1500/1350×1688、1920×1080/1080×1920。ffmpeg/ffprobe在E:\ffmpeg\bin。
- `docs/qa-report.json` 最终应来自公网最终代码；本地结果只在artifacts/。文档媒体由 `artifacts/tune/build-v13-media.py`（ignored）以真实截图/PNG/最终MP4生成；`docs/media/hero-desktop.png`等为新图，旧gallery/ornament等预览可保留为历史但README只引新最终图。

## 6. 发布流程（GitHub Pages；与v1.2.1相同）
1. `npm run check && npm test`；`git status`检查仅本任务文件/媒体；本地服务只开一个，QA串行，结束关服务和浏览器。
2. `git add -A; git commit -m "feat(v1.3): ..."; git push origin main`（历史用终端git且push成功；本机网络GitHub可用；不要强推）。
3. 等Pages workflow latest HEAD success：可 `curl.exe -s -x http://127.0.0.1:17890 https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8`；若代理不可用改浏览器/正常网络查。Pages约30–60秒。
4. 不启本地服务跑公网：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`（约2分钟，单个Chrome）。公网应72/72，0错误，0第三方；记录真实fps、导出大小/时长。
5. `Copy-Item artifacts/qa-report.json docs/qa-report.json`，更新docs/QA §7、HANDOFF状态/commit、必要时README perf/public；commit/push docs，等Pages再success；curl检查package.json版本、新模块URL等200。最终 `git status --short`为空。
6. 清理：关闭本地server job；`node 'C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs' off threejs`并确认disabled；若用goal标complete；停止/收集所有agent。不要把含绝对临时路径/调试脚本的artifacts纳入git（已ignore）。

## 7. 已知边界/设计取舍
- 星坛外环r6.05在390手机上两侧裁切，只留前弧；桌面礼物/提灯外可读。星坛早期各阶段请以docs/media/altar-film-sheet.jpg及实际重播为准。
- 枝羽是发光粒子针叶，不是真实深绿实心木枝；添加后树更饱满，但饰品/照片/金缎带/灯尘仍占视觉。独立审片可能仍建议更暗的实体枝；需权衡粒子可逆与美术方向，不要偷偷添加不会散开的实体而不处理隐藏/散开。
- 小鹿是原创线框珠宝风格，仍比写实造型更装饰；用Canvas2D 7–9fps重绘而非真3D骨骼。提灯也为2.5D相机空间插画Sprite；它们不响应树散开成星尘，只是随mix淡出/回聚淡入。
- 暖灯径为鹿安全区让位多次调整；valley测试会阻止回到穿鹿区/比主径亮。未来若移动鹿槽位或改变视口，要同步检查背景净空。
- 星坛 `getState().presence`不可作为动画进度（实测常1）；用uniforms。别对getState的循环对象/大对象全局JSON外部返回。
- 性能依赖独显测试；低端集显/后台标签/4K可能掉帧，自动档先降DPR；没有新增服务端/账号/云/遥测。真实手部未实采、Firefox/Safari未逐一验、旧demov1.0。
- 用户偏好：中文回答；先盘点资源；复杂任务经同意可团队（本轮已授权5 teammate并行+独立审片）；对卡顿敏感，浏览器/服务器串行低并发、用完关；frontend-design/impeccable常驻，threejs组交付关。不复制参考视频素材/代码；新增归属说明已在THIRD_PARTY_NOTICES §5。

**交接一句话**：v1.3「鎏金冬夜」已实现、本机与公网全验并上线（Node191/191、Chrome72/72、公网72/72、0错误，性能仍高），最终文档/媒体/公网报告已提交推送。下一轮新需求应重新读 HANDOFF/README/QA/DESIGN，先说明方案等用户同意再动文件。
