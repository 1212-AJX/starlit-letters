# 星愿来信 · 新对话交接摘要（v1.3.2「鎏金冬夜 · 去灯版」）

> 新对话先读本文件，再按需读 [README.md](README.md)、[docs/QA.md](docs/QA.md)、[docs/DESIGN.md](docs/DESIGN.md)、[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。最后更新：2026-12-22（Asia/Shanghai）。数字来自最终实跑，不把计划当完成。

## 1. 一眼现状

| 项目 | 现状 |
| --- | --- |
| 工作区 | `E:\圣诞树 3D 可交互版本`（Windows 11，PowerShell；本会话最终策略 danger-full-access） |
| 远端/分支 | `origin` = `git@github.com:1212-AJX/starlit-letters.git` · `main` |
| 当前版本 | **1.3.2**（`package.json`/`package-lock.json`） |
| 当前提交 | v1.3.2 流星拖尾修复 `eb1f1c7`；随后公网验收文档提交为HEAD，完整版本链见 `git log -5 --oneline` |
| 线上地址 | **https://1212-ajx.github.io/starlit-letters/**（GitHub Pages） |
| 最新验收 | **Node 178/178；真实 Chrome QA 72/72（v1.3.2本机最终版）＋72/72（公网最终版）**；五类 error 全0；第三方请求0；[公网原件](docs/qa-report.json)生成于 `2026-12-22T14:27:26.015Z` UTC |
| 性能 | v1.3.2同场景未锁帧 headless rAF：1440×900 高219.6 / 均衡237.1 / 低238.0 fps；390×844 均衡240.2 / 低240.1；完整QA本机高202.6 fps、公网212.3 fps；RTX4060 Laptop ANGLE D3D11 |
| 本地测试服务 | 本机与公网复验均完成；4173端口空闲、无运行中的本地服务/后台浏览器。 |
| 技能 | 常驻 frontend-design + impeccable；本轮 hotplug 启用 `threejs` 10 个子技能（实际读取/使用 game-director、aaa-graphics-builder、aaa-vfx-builder、debug-profiler、qa-release）；交付前已关闭并确认列表为空。 |
| 旧录屏 | `docs/media/demo.mp4` 仍是 v1.0，不是v1.3当前视觉；v1.3实拍/分镜/公网导出见 docs/media 与 `artifacts/` |

## 2. v1.3 做了什么（含 v1.3.1 减法）

用户给4段抖音参考，批准“底座精致化、鹿/灯重设计、背景更美、枝干更饱满且散开不出bug”，并要求开启智能体与技能全力完成。

1. **极光松林灯谷（重写 `js/valley-sky.js`）**：删除尖峭冰峰；墨夜蓝+淡雅集中极光、圆润纸雕远山/雪丘/多雾冷杉、右侧山腰教堂/4静态木屋+远景灯屋、暖窗暖池、柔和串灯小径。宽/高独立布局；鹿安全区硬净空；动态overlay API不变；绘制一次/quality/seed可复现。`tests/valley-sky.test.mjs` 15项。
2. **星尘涟漪坛（新增 `js/star-altar.js`）**：4层 GPU广告牌粒子+细丝，冷银/冰蓝/淡紫+少量烛金。0.25–1.2s银丝潜行→1.55落地三圈涟漪→同向旋入成6.05霜银外环/4.1冰蓝三股主带/3.4淡紫断弧/2.56&2.24内环/八瓣罗盘花窗/六道拱尘→2.2–5.75金尘沿入场螺旋上升相接→5.8–8.1收成常驻余辉。入场总长仍8.4s。高/中/低 12.8k/8.2k/4.6k，4 draw calls、无贴图、update零分配。steady跳过/再访/导出，reduced静帧，galaxy mix .04–.48淡净，回聚恢复，dim衰减。`tests/star-altar.test.mjs` 22项。
3. **枝羽（新增 `js/fir-boughs.js`，根集成 `app.js`）**：纯数据确定性；9层×14主枝+羽状小枝/三叉/顶梢；high30k/balanced16k/low7.2k；主粒子高/中/低 82k/43k/19.7k = 原52k/27k/12.5k + 枝羽。根 `buildParticleGeometry(count,tier)` 把新数组追加到**同一个主粒子 BufferGeometry** 并共享原 shader/morph；不是独立实体枝条，所以散开全走，回聚同生。集成把 `aSize*2.55`、`aColorA*1.18`让羽状形态可读；`boughField` debug含原始数组、stats、tier,totalCount,baseCount。`tests/fir-boughs.test.mjs` 25项。
4. **鎏金星鹿（重写 `js/winter-fauna.js` Deer部分）**：保留相机空间低帧率Sprite/投影/viewOffset/木屋动画/质量/fade/reduced/dispose。主鹿深琥珀底+四层香槟/玫瑰金骨架、花丝、灯珠与鹿角、莓红蝴蝶结；wide stag .792/.756/.184、fawn .942/.825/.09、doe .872/.742/.062 α.56、far .729/.735/.046 α.46；portrait mini stag .916/.676/.058、fawn .076/.623/.041。`FAUNA_SUMMARY.wide.cabins` 实际[3,2,1]。`tests/winter-fauna.test.mjs` 14项。
5. **v1.3.1：两盏灯已全部移除（用户明确指示“直接去掉，剩下的不动”）**：v1.3.0曾加过 `js/winter-lanterns.js` 的雪地铜提灯与松枝挂灯；用户实拍觉得像2D贴图、很丑。v1.3.1删除整个模块及其单测、app导入/实例/update/quality/debug引用、QA灯饰在场断言改为“独立灯层完全不存在”。其余星坛/金鹿/灯谷/枝羽/原有功能视觉与代码均未改。不要重新引入 `winterLanterns`、`winter-lanterns.js`、`lanternIntro`，也不要改背景保留的窗灯/串灯来加替代灯。
6. **v1.3.2：背景流星拖尾方向修复**：`js/meteor-field.js` 的 `aDir` 是真实运动方向（向下），顶点着色器误写 `aHead.xy + aDir * along`，使正 `along` 的渐隐尾尖伸到运动前方、亮核落在后头；只把轴向改 `aHead.xy - aDir * along + side * across`。速度/生命周期/安全范围/颜色/星芒/烟花/入场彗星/所有其他模块不动。新单测+1锁定shader符号和相机空间尾尖在头后上方；真实Chrome QA原流星断言加强为读取实际material验证 `vertexTailBehind=true` 等。实拍见`docs/media/meteor-tail-fixed.png`。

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

## 4. 文件地图（在旧版基础上新增/改动）
- 新：`js/fir-boughs.js`、`js/star-altar.js`；新tests：`fir-boughs.test.mjs`、`star-altar.test.mjs`、`winter-fauna.test.mjs`、`valley-sky.test.mjs`。`js/winter-lanterns.js`及其单测在v1.3.0短暂存在过，v1.3.1已删除不在仓库。
- v1.3.2只改 `js/meteor-field.js`顶点轴向与注释、`tests/meteor-field.test.mjs`新增1条方向回归、`scripts/qa.mjs`原流星检查加强读取实际material（断言数仍72），加 `package*.json` 版本、文档/实拍；无其他产品文件改动。
- 改：`js/app.js`（关键行可grep `buildBoughField`/`starAltar`/`boughField`；不再有`winterLanterns`/`lanternIntro`）；`js/valley-sky.js`、`js/winter-fauna.js`重写；`scripts/qa.mjs`；`package*.json`；README/DESIGN/QA/THIRD_PARTY/HANDOFF；`docs/media/`全部换为v1.3.1无灯实拍，旧`lantern-village.png`已删。
- debug `__starlit`新增 `starAltar,boughField`；原有 state/photos/wishes/gesture/focus等保留；`winterLanterns`与灯饰场/贴图/Sprite已不存在。
- `js/app.js`中枝羽集成：原52k loop数组seeding保持不动；追加后循环生成aGalaxy与颜色；边界包络sphere44仍覆盖。`boughField`用`{...boughField,tier,totalCount:total,baseCount:count}`保留typed arrays+stats，可debug。

## 5. 测试/性能/导出结果
- `npm run check`：18模块语法。
- `npm test`：**178/178**（流星27；原101+1条拖尾回归+枝羽25+星坛22+鹿14+灯谷15）。`tests/winter-lanterns.test.mjs`已随模块删除。
- `node scripts/qa.mjs`：**72/72**，v1.3.2本机最终日志`artifacts/qa-local-v132.log` generatedAt `2026-12-22T14:22:04.937Z` UTC，fps202.6，errors五类全0。原流星检查现读取实际ShaderMaterial：`active3, vertexTailBehind=true, oldForwardTailAbsent=true, positiveAlongIsTail=true, usesAdditiveHDR=true`。灯层缺席专项与纹理数44→38保持。不要只看通过数，docs/QA §2/4列了断言。
- 单测/QA曾遇的测试健壮性同步（不是弱化行为）：reduced自动选balanced→43,000/16,000/8,200；skip后等下一帧星坛steady再取状态；fauna summary cabins实际[3,2,1]；-0用近0检查；valley paths保持approach/ridge<main相对关系。
- `artifacts/perf-v131-final.log`：高219.6/均衡237.1/低238.0 desktop；mobile均衡240.2/低240.1；high canvas[1440,900], points82000,boughs30000,altar12800,faunaActors7，无lanternSprites。rAF无锁帧headless可超240，前台浏览器受刷新率限，不当作真实用户设备保证。
- 导出本地v1.3.2最终：明信片5,079,440 / 3,155,238 B；短片横9.962333s 11,751,191 B，竖9.940063s 12,837,028 B；H264+AAC 30fps，尺寸2400×1500/1350×1688、1920×1080/1080×1920，均无灯饰。ffmpeg/ffprobe在E:\ffmpeg\bin。
- `docs/qa-report.json`最终为v1.3.2公网原件；本地结果在artifacts日志。文档媒体由ignored `artifacts/tune/build-v13-media.py`以真实v1.3.2截图/PNG/MP4重新生成，含`docs/media/meteor-tail-fixed.png`（真实QA实拍，亮头在前、尾后拖），旧图已替换；`docs/media/lantern-village.png`已删除，README不再引用。
- 公网最终导出：明信片横5,088,301 B（约5.09MB）/竖3,228,074 B（约3.23MB）；短片横9.970567s 13,544,033 B / 竖9.940000s 13,762,618 B，H264+AAC、2400×1500/1350×1688、1920×1080/1080×1920，全部无灯饰。

## 6. 发布流程（GitHub Pages；与v1.2.1相同）
1. `npm run check && npm test`；`git status`检查仅本任务文件/媒体；本地服务只开一个，QA串行，结束关服务和浏览器。
2. `git add -A; git commit -m "..."; git push origin main`（历史用终端git且push成功；本机网络GitHub/代理API可用；不要强推）。
3. 等Pages workflow latest HEAD success：可 `curl.exe -s -x http://127.0.0.1:17890 https://api.github.com/repos/1212-AJX/starlit-letters/actions/runs?per_page=8`；若代理不可用改浏览器/正常网络查。Pages约30–60秒。
4. 不启本地服务跑公网：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`（约2分钟，单个Chrome）。公网应72/72，0错误，0第三方；记录真实fps、导出大小/时长。v1.3.1已实测页面渲染不创建任何灯饰纹理。
5. `Copy-Item artifacts/qa-report.json docs/qa-report.json`，更新docs/QA §7、HANDOFF状态/commit、必要时README perf/public；commit/push docs，等Pages再success；curl检查package.json版本、新模块URL等200。最终 `git status --short`为空。
6. 清理：关闭本地server job；`node 'C:\Users\lenovo\.dsh\bin\skill-hotplug.mjs' off threejs`并确认disabled；若用goal标complete；停止/收集所有agent。不要把含绝对临时路径/调试脚本的artifacts纳入git（已ignore）。

## 7. 已知边界/设计取舍
- 星坛外环r6.05在390手机上两侧裁切，只留前弧；桌面礼物外可读。星坛早期各阶段请以docs/media/altar-film-sheet.jpg及实际重播为准。
- 枝羽是发光粒子针叶，不是真实深绿实心木枝；添加后树更饱满，但饰品/照片/金缎带/灯尘仍占视觉。独立审片可能仍建议更暗的实体枝；需权衡粒子可逆与美术方向，不要偷偷添加不会散开的实体而不处理隐藏/散开。
- 小鹿是原创线框珠宝风格，仍比写实造型更装饰；用Canvas2D 7–9fps重绘而非真3D骨骼，不响应树散开成星尘，只随mix淡出/回聚淡入。此前两盏2.5D前灯已因贴图感被用户否决并彻底移除，不要重加同类灯饰。
- 暖灯径为鹿安全区让位多次调整；valley测试会阻止回到穿鹿区/比主径亮。未来若移动鹿槽位或改变视口，要同步检查背景净空。
- 星坛 `getState().presence`不可作为动画进度（实测常1）；用uniforms。别对getState的循环对象/大对象全局JSON外部返回。
- 性能依赖独显测试；低端集显/后台标签/4K可能掉帧，自动档先降DPR；没有新增服务端/账号/云/遥测。真实手部未实采、Firefox/Safari未逐一验、旧demo.mp4仍v1.0。
- 用户偏好：中文回答；先盘点资源；复杂任务经同意可团队（本轮已授权5 teammate并行+独立审片）；对卡顿敏感，浏览器/服务器串行低并发、用完关；frontend-design/impeccable常驻，threejs组交付关。不复制参考视频素材/代码；新增归属说明已在THIRD_PARTY_NOTICES §5。

**交接一句话**：v1.3.2「鎏金冬夜 · 去灯版」已实现并上线；Node178/178、Chrome本机/公网72/72、0错误、公网212.3fps；公网实际shader流星拖尾专项`vertexTailBehind=true`、`oldForwardTailAbsent=true`。只修了背景流星拖尾轴向，其余星坛/金鹿/灯谷/枝羽原样保留；最终文档、图片与公网报告已提交推送，threejs组关闭、服务关闭、工作树干净。下一轮新需求应重新读 HANDOFF/README/QA/DESIGN，先说明方案等用户同意再动文件。
