# 验收记录 · QA

- 日期：2026-12-22（Asia/Shanghai；v1.3.0「鎏金冬夜」）
- 机器：Windows 11，NVIDIA RTX 4060 Laptop 8 GB，Chrome 159（系统安装版，Playwright Core 驱动，ANGLE D3D11），Node v26.15.0
- 被测版本：**v1.3.0「极光松林灯谷 · 星尘涟漪坛 · 鎏金冬夜」**
- 线上地址：<https://1212-AJX.github.io/starlit-letters/>
- 版本文件：`package.json` / `package-lock.json` 均为 `1.3.0`

## 1. 最终结果总览（本机）

| 检查 | 结果 |
| --- | --- |
| `npm run check`（全部 19 个 JS 模块语法） | **通过**：原 16 个 + `fir-boughs.js` / `star-altar.js` / `winter-lanterns.js` |
| `npm test`（Node 原生单测） | **191 / 191**：原 101 项全部通过 + 枝羽 25 + 星坛 22 + 鎏金鹿/场景 14 + 灯饰 14 + 灯谷 15 = 新增 90 |
| `node scripts/qa.mjs`（真实 Chrome 端到端，本机最终版） | **72 / 72**；0 runtime、0 console error、0 WebGL shader error、0 第三方请求；原 63 项保留并全绿，新增/加强 9 项 v1.3 回归 |
| 同一套 QA 在 GitHub Pages 公网直接复跑 | **72 / 72**，0 failed；五类 error 全 0、0 第三方请求；公网 headless rAF **203.5 fps**；见 §7 与随仓 `docs/qa-report.json` |
| 最终本地 QA（保留日志 `artifacts/qa-local-v13.log`） | `generatedAt=2026-12-22T13:47:16.662Z`，`fps=206.7`，`passed=72 failed=0`；本地原始报告随后被公网下载物覆盖，最终公网原件已存入 `docs/qa-report.json` |
| 未锁帧 rAF（最终候选，独立 perf 实测 1440×900） | 高 **229.7 fps** / 均衡 **239.5 fps** / 低 **239.2 fps**；`gl.getError()` 全 0 |
| 手机 390×844 性能（同一次 perf） | 均衡 **240.3 fps** / 低 **240.1 fps**；gl error 0 |
| 数据单位/时间线 | 入场仍为 **8.4 s**；照片/文字/愿望/星色存储键与格式保持 v1.2.1；纯静态、零构建、零第三方运行时请求 |

### 1.1 错误与声明核对

最终本地 QA 报告：`errors=[]`、`mobileErrors=[]`、`introErrors=[]`、`calmErrors=[]`、`camErrors=[]`（均为长度 0）；全部 runtime resource 均来自本站，无外链字体/CDN/遥测。新模块均带 factory 验证、边界/归一化/随机数/有限值/零分配 update 与 dispose 清理的单测；另有真实浏览器 shader 编译/绘制验证（见下面实拍和最终 fps）。

## 2. v1.3 四项升级验收

### 2.1 更饱满、可随树散开的枝羽

- **实现**：`js/fir-boughs.js` 纯数据、确定性、无 THREE/DOM/import；9 层 × 14 主枝，每根先微抬后沿 `s^1.72` 下弯，带羽状侧小枝（每主枝约 9–22 根、5.5% 主动断口/6% 短枝）、三叉末梢及 6 根顶梢。根代理在 `app.js` 的 `buildParticleGeometry(count,tier)` 中把其数组追加到**同一个**主粒子 BufferGeometry；新枝羽共用原 `particleMaterial` 顶点着色器（`uMix/uTime/uBeat/uIntro/uTint…`）。
- **高画质实测**：主粒子 **82,000** = 原 52,000 + 枝羽 30,000；枝羽明细 spine 3,841 / pinna 18,317 / fork 5,614 / fill 1,778 / crown 450；颜色族 pine 27,896 / frost 1,586 / gold 518；`y∈[-4.913,6.194]` 严格在树高内，包络比最大 **0.975**（不撞缎带留白），9 层均有粒子；底层 14 方位 DFT 的 14 次谐波 17.7（邻近最大 4.4），说明是 14 道枝而非各向同性云；内芯与外梢平均亮度比 2.58×。构建 ~21 ms，仅初始化/换画质执行。
- **质量档**：high 52,000+30,000=82,000；balanced 27,000+16,000=43,000；low 12,500+7,200=19,700。枝羽显示尺寸在集成时乘 2.55 并提亮 1.18 倍以穿过原有点状灯尘可读（原始场保持纯数据确定性）。
- **散开/回聚回归**：真实点击「散成星海」→中途截图→满 mix=1 星海→中途折返→聚回。`scattering erases the altar, lanterns and gilded deer cleanly with the valley`、`returning regathers ... all 30k new boughs still ride the single 82k tree buffer` 两项通过；全星海截图中无残留枝、无独立枝层可见开关。回聚 mix→0 后同一 82k 缓冲恢复，星坛/灯/鹿也恢复。原有折返 bug 回归、星空星雪与饰品回归保持通过。
- **诚实说明**：新枝羽是发光粒子针叶的羽状结构，不是不透明写实木枝；它显著增加冷杉的层叠轮廓和松绿体量，但华丽饰品与灯尘仍是主视觉。若未来追求更深的暗绿实心枝裙，可再增加真正几何枝面/遮蔽，这是独立方向（当前为保持纯粒子可逆散开与帧率没有引入）。

### 2.2 星尘涟漪坛 · 入场底座

- **实现**：新增 `js/star-altar.js`（纯独立 factory、无 import）。根代理在 `app.js` 创建并 `scene.add`；每帧 composer 前更新 `introLive ? ie : 8.4` 及 `{steady:!introLive,mix,dim,reduced,exporting}`；`applyQuality` 同步换档；`replayIntro` 调 reset。
- **视觉/层**：`StarAltarVeil`(order1) 柔光霜池/线稿花窗外晕/开场银丝/落点涟漪；`StarAltarBands`(2) 6.05 霜银外环、4.10 冰蓝三股主带、3.40 淡紫断弧、2.56/2.24 内环、八瓣罗盘花窗、六道拱尘、稀疏浮尘；`StarAltarFiligree`(3) 3.76 银丝、6.16 外罗盘节点、刻度/花脉/轨道亮闪；`StarAltarSparks`(3) 入场金尘/浮金/冰蓝续尘。全部加法透明不写深度、toneMapped:false、4 draw calls、0 贴图、3 材质、10 geometry。
- **颗粒预算**：high **12,800** = bands 10,496 + filigree 1,920 + sparks 384；balanced 8,200 = 6,720+1,240+240；low 4,600=3,792+688+120。全部预建，update 零构造/零随机/零重传；10,000 次 update 实测约 4ms（Node/真实 r170 工厂冒烟）。
- **时间线/状态**：0.25–1.20s 银丝前缘渐成、1.55s 落点冲击/涟漪、1.55–3.46s 同向旋入保留断槽、2.2–5.75s 金尘接螺旋、5.8–8.1s 收束。真实 Chrome QA 采样：`.961s live=1 ripple=0 wake=0 settle=0`（线稿/细丝期）；`1.62s ripple=1`（落点）；`2.35s wake=.106`（聚形）；`3.55s wake=1`（花窗清晰）；`5.01s gather=.452`（接螺旋）；`6.17s ripple=.917 wake=0`（树/冠）；`7.36s settle=.756`（收尾）。`steady`、`reduced`、`exporting` 均为完成态/静帧；galaxy `mix≥.48` group.visible=false，回聚恢复；`dim` 聚焦衰减。重播后 `liveU=1`，跳过下一帧 `settle=1 live=0`。
- **实拍证据**：[星坛细节六幕](media/altar-film-sheet.jpg) · [完整入场六幕](media/intro-film-sheet.jpg)（均由本地最终 QA 真实截图拼成）。旧薄线星盘仍作起稿渐隐，新颗粒在其上/之后接管，不出现突兀切换。

### 2.3 鎏金星鹿、提灯与挂灯

- **鹿**：重写 `js/winter-fauna.js` 鹿绘制（保留相机空间 CanvasTexture→Sprite、投影/viewOffset、质量/Fade/reduced/dispose、木屋烟窗）。主鹿：深琥珀玻璃底（上 .88→.7）+ 四层金线（柔和暖光边→深青铜衬底→香槟金渐变主线→浅金内芯）花丝/灯珠/莓红缎带；雄鹿与 fawn 为主角，doe/far 更小更淡、按质量降细节与重绘节拍。最终槽位 wide stag x.792/y.756/h.184、fawn .942/.825/h.09、doe .872/.742/h.062 α.56、far .729/.735/h.046 α.46；portrait mini stag .916/.676/h.058、fawn .076/.623/h.041，已放大到可辨。[鹿/村近景](media/gilded-deer.png)
- **灯**：新增 `js/winter-lanterns.js` 独立相机空间装饰层（Canvas2D→Sprite，可由宿主 `camera.add`）。宽屏 2 灯 **6 sprites**：雪地黄铜提灯（锚点 .362/.855/h.175，600×900 base，256 glow，局部220 overlay）+ 右上覆雪松枝锻铁挂灯（玻璃中心 .925/.245/h.215，1200×900 base，256 glow，局部200 overlay）；竖屏仅 1 小落地灯 **3 sprites**（.23/.682/h.086，在左下拍立得右侧、蓝礼盒上方）。高画质 overlay 重绘上限 10fps（均衡 7/低 0静态）；大底图只创建/换档画；dispose 释放6纹理/6材质/清空 canvas。高画质原始贴图约7.4MB。
- **调色/门控**：落地灯经两轮降过曝，玻璃为蜂蜜橙→金渐变、暗环衬白热焰芯、雪帽/做旧黄铜高光与莓红蝴蝶结保留；挂灯雪松枝从右边界探入。`lanternFade(0,0,1)=0`，根 app 传 `lanternIntro=clamp((introElapsed-3.6)/2.8,0,1)`：真实早期帧 `.955s/.1.18s/.1.62s` group隐藏、alpha0；`4.25s alpha≈.135`、`5.01s≈.556`、`6.15s=1`；`?skipintro/revisit/reduced/export` 全亮。galaxy `.mix≥.52` 隐藏、回聚恢复；dim缩放；reduced 定格。
- **实拍**：[最终宽屏](media/hero-desktop.png) · [手机](media/hero-mobile.png) · [提灯/挂灯/金鹿灯村细节板](media/lantern-village.png)。宽屏两灯不压倒计时/工具栏/标题；竖屏小灯完整站在空雪地不挡标题与蓝礼盒。星坛前段(0–3.6s)两灯不抢戏；真实全流程无 runtime 错误。

### 2.4 极光松林灯谷背景

- `js/valley-sky.js` 重写（公开 `paintValleyBackdrop(canvas,{quality,seed})` / `createAuroraOverlay({THREE,camera,quality,seed})` 返回签名保持）。删除冷硬尖峭冰峰；新画布 5 条集中极光薄绸（顶部/中央树湾/倒计时遮罩）、圆润纸雕远山、双层远丘、多层次冷杉林、雾、右侧暖窗灯村（横屏4静态木屋+侧殿教堂+4远灯屋/多组小花园灯；竖屏独立布局5屋+钟塔）、横屏 village x≤.752 与 approach x≥.832/ridge x≥.968 三段灯径、冷暗标题区/树湾/底栏及纸面颗粒。
- **鹿区净空**：`zones.deer` 宽区 + stag/doe/fawn 子区；`deerFade` 在 stag 盒内硬0；雪面暖调/暖雪纹/雪晶/波光/暖池按区衰减；串灯逐采样点不进入 stag (.758–.82,.58–.77)、doe、fawn 盒。近景实拍确认金鹿轮廓、莓红结、灯珠在冷暗雪上清晰，灯径在其左侧收束；右侧局部的少量远灯保留景深。为可读性主灯径 halo/tint 从初稿再降约一半，避免像漂浮金色烟雾。
- **竖屏**：独立雪丘/极光/屋舍/灯路构图；390×844 无横向溢出、`#brand/#topbar/#countdown/#titleBlock/#toolbar` 与星屑0相交、鹿/提灯小景在右/左下空档；截图见 [手机主视觉](media/hero-mobile.png) 及 QA 的 15-hero-mobile-final。
- **性能/确定性**：同 seed 两次离线脚本录制逐字节一致、换seed变化；宽/高/低及1920×1200、2400×1500、1440×900、1350×1688、390×844、887×1920、1920×1080 离线绘制参数合法（严格 gradient 有限值检查）。静态只resize/换档/导出重绘；Node录制通道（不含栅格化）high1440×900约165ms，实际浏览器运行整机 fps 见上。

## 3. 真实 Chrome 自动化验收范围（72 项）

最终 `scripts/qa.mjs` 实际走完同一 Chrome 的桌面/手机/首访/减弱动效/假摄像头上下文：

- 启动/装载：10原创示例、六键工具栏、高画质 82k 单缓冲树、1,700星芒、28球/12心/8结、星坛高画质12.8k steady且父级为scene、两盏提灯6sprites且父级为camera、7 camera-space fauna actor、原6层混合挂载；无 runtime 错误；初始高画质rAF≥40且实际205+。
- 原有交互回归：手放烟花、星屑点按入 shader/localStorage、拖拽到精确高度、两层持久、恢复原色、点击照片/翻页/Esc、捏合放大2.68×/释放回位/按住不重开3条、空愿望/提交/重读/刷新、上传/改说明/持久化/单张删除/IndexedDB清行/示例恢复、声音手势启动/暂停、自动环绕偏好、三档切换。
- v1.3 散开：在 mix≈.2/.5/.94/1 检查星坛/灯/鹿/挂饰退出；星海截图和强制流星；折返回星海；回树后 halos=0、ornaments=true、mix=0、星坛 steady 恢复、灯6sprites/鹿可见、同一主树缓冲仍82k+30k。
- 质量同切：由 high 换 balanced 后 points43,000、boughs16,000、altar8,200、lantern sprites6、fauna actors5，且errors=[]。
- 四类真实下载：两版PNG与两版MP4均落盘，大于阈值且正确尺寸/编解码；结果框渲染；Esc后renderer回到live状态。
- 手机390×844：无横向溢出；工具栏在视口内；43k/16k/星坛steady/1灯3sprites；8星屑全在屏内且0压HUD；底部sheet/wish/export在视口；0错误。
- 手机入场：约3.2s星坛 live、points43000、lanterns1；跳过按钮可达无溢出；Esc后完整hero；0错误。
- 首访入场：0.95s隐藏UI/照片0/树未起/altar live无ripple/wake/settle、灯group隐藏；随后在1.62、2.35、3.55、4.25、5.0、6.15、7.35s采样并保存真实截图；灯按门控从4.27s≈0.135升到6.17s=1；7.0s后标题/工具栏可见；intro=1时星坛steady；重播后星坛重新live且UI等待；跳过下一帧star steady/lit；同会话重访自动跳过；0错误。
- 减弱动效：新页面 `reducedMotion:"reduce"` 下 intro=1、altar steady/reduced/time0/settleU1/liveU0、灯/鹿/枝羽均在且自动选balanced（43,000/16,000/altar8,200）；0错误；截图 `artifacts/screenshots/17-reduced-motion-1440.png`。
- 假摄像头生命周期：本地 MediaPipe加载、640×480预览、按钮/隐藏状态、关闭释放轨道/销毁 tracker、0错误（真实手掌轨迹仍未采样，同前版限制）。

原始结果文件（本地）：`artifacts/qa-report.json`；最终公网版本另存为 `docs/qa-report.json`。实拍 `artifacts/screenshots/01…17`，导出物 `artifacts/deliverables/`（ignored）。

## 4. 导出物实测（本机最终 QA 下载文件，FFprobe / Pillow）

| 产物 | 尺寸 / 时长 / 帧率 | 编解码 / 大小 |
| --- | --- | --- |
| 明信片·横版 | **2400 × 1500 PNG** | 5,155,174 B（约5.16MB），带标题/愿望/边线/品牌 |
| 明信片·竖版 | **1350 × 1688 PNG** | 3,201,466 B（约3.20MB），独立竖构图、左侧小灯与双鹿可见 |
| 星动短片·横版 | **1920 × 1080，9.9428 s，30000/1 fps** | H.264 + AAC，13,416,597 B（约13.42MB） |
| 星动短片·竖版 | **1080 × 1920，9.9400 s，30000/1 fps** | H.264 + AAC，13,794,895 B（约13.79MB） |

- [新明信片横版](media/postcard-landscape.jpg) / [竖版](media/postcard-portrait.jpg) 由实际下载 PNG 高画质转 JPG展示；[新短片横版抽帧](media/starfilm-landscape-sheet.jpg) / [竖版](media/starfilm-portrait-sheet.jpg) 用最终 MP4 在约2.2 /4.4 /6.6 /8.8s抽4帧，可见星坛余辉、枝羽树、灯鹿灯谷、星海与归树结尾；页面每次烟花随机，抽帧只证明真实输出，不依赖像素完全一致。
- 短片约10秒自动树→星河→回树→愿望星亮起，混原创配乐；连续导出第二段仍有音轨的v1.1回归仍在脚本中通过。新星坛稳态/新谷/新灯鹿/新枝羽均进入导出的最终构图。

## 5. 视觉评审、已处理问题与局限

- **独立只读审片**（由 `visual-auditor-v13` 查看最终候选实拍，未参与实现/未跑浏览器）确认：星坛与极光灯谷方向成立、世界层次/材质/光的丰富度明显提升。提出的可执行问题：①鹿区曾与过亮串灯争抢轮廓——根代理连续实拍定位，要求 valley-dev 重排并进一步把主径 halo/tint 降约一半，最终 [鹿近景](media/gilded-deer.png) 中鹿在冷暗雪面清晰；②早期暖灯在星坛仪式抢戏——app 加3.6s门控、模块 alpha起点改0，早期实拍完全隐藏；③竖屏大灯被照片挡——lantern-dev 移槽到 (.23,.682) 实拍确认完整；④地面提灯玻璃过曝——两轮降低径向白热/glow后层次清楚；⑤星坛早期乳白糊团——改为沿各自环带旋入、加宽断弧暗槽、更冷调色，实拍通过。审片也提醒“羽状发光针叶并非真实深绿实体枝/鹿仍偏线框珠宝感”——这是我们选择的粒子可逆 + 鎏金镂空方向，诚实在 §2.1/2.3 说明，不宣称为写实或 AAA。
- **真实手部未实采**：本轮未改 gesture-core/hands 识别核心，v1.2.1捏合回归仍通过；MediaPipe阈值/光线/角度限制同前。
- **浏览器范围**：只实测本机系统 Chrome 159；Firefox/Safari/iOS 未逐一验收；WebM 回退由能力检测支持但主验MP4。390×844移动实测；360宽未增新断言。
- **性能范围**：RTX4060 Laptop 无锁帧 headless rAF 205–240；真实前台受刷新率限制，集显/低端/4K/后台标签可能更低；自动质量先降像素比，用户可切换均衡/低。新增 static 背景绘制与纹理创建是初始化成本，无逐帧大canvas重绘；两灯局部overlay有上限频率。
- **风格取舍**：背景为固定相机空间/相机对齐的2.5D手绘，不随环绕产生远处世界视差；鹿家族和灯为插画/Sprite，不在雪地行走；星坛非常驻完整全环在窄屏被两侧裁切只留前弧；约4.5s时树尘仍是白金色粒子在长成，深绿枝羽主要从成形后至完整树可见；极端超宽/折叠屏未逐一调校。
- **旧演示与附带文件**：`docs/media/demo.mp4` 仍是 v1.0 旧录屏，本版未重录宣传视频；`artifacts/tune`是根代理临时harness，不进Git。独立审片指出的可选美术打磨（如部分随机烟花瞬时高光/特殊导出标题叠层位置）未作为阻断，保留为后续方向。
- **历史**：v1.2.1（2026-12-22）本机/公网63/63、Node101/101；v1.2 60/60、84/84；v1.1 51/51。所有旧回归保留在本轮72与191中。

## 6. 复现命令

```powershell
npm install            # 仅QA需要 playwright-core；页面运行不需要
npm run check
npm test
npm start              # 只开一个本地服务，http://127.0.0.1:4173；测完关闭
node scripts/qa.mjs    # 串行单个主Chrome（末段另有短暂假摄像头实例），约2分钟
```

公网复验不需要本地服务：`$env:QA_URL='https://1212-ajx.github.io/starlit-letters/'; node scripts/qa.mjs`，完成后把最终公网 `artifacts/qa-report.json` 复制到 `docs/qa-report.json`。截图/下载均写 `artifacts/`（ignored）。原始结果：[最终公网版](qa-report.json)。设计说明：[DESIGN.md](DESIGN.md)。交接：[HANDOFF.md](../HANDOFF.md)。

## 7. 公网部署复验（v1.3.0）

- **部署**：发布提交 `112e415405bf54bbbbf90f4d49b909b82c3b44f4`（`feat(v1.3): gilded winter night with star altar, fir boughs, lanterns and light village`）已推 `origin/main`；GitHub Actions workflow `pages build and deployment` run **51074214115** 对应该 SHA，`completed / success`（<https://github.com/1212-AJX/starlit-letters/actions/runs/51074214115>）。随后关闭本地4173服务，以 `QA_URL=https://1212-ajx.github.io/starlit-letters/` 直接对公网运行同一套最终脚本，无本地服务。
- **资源**：公网 `package.json` 为 **1.3.0**；`js/app.js`、`js/fir-boughs.js`、`js/star-altar.js`、`js/winter-lanterns.js` 均 HTTP200 且为本站正确 MIME；真实 Chrome QA只取本站/可选data/blob资源，0第三方请求。
- **公网自动验收**：**72 / 72通过，0 failed**；`errors / mobileErrors / introErrors / calmErrors / camErrors`全空（长度0）；公网 headless rAF **203.5 fps**（RTX4060 Laptop ANGLE D3D11）；最终原始报告：[docs/qa-report.json](qa-report.json)，生成时间 `2026-12-22T13:54:52.161Z`。
- **公网实跑关键采样**：首访 `1.62s ripple1`、`2.35s wake.107`、`3.56s wake1`、`4.26s lanternAlpha.13`、`5.0s gather.449`、`6.17s settle.069/lamps1`、`7.36s settle.757` → steady → 重播 → 跳过；说明最终线上星坛与灯光门控与本地一致。星屑/烟花、照片/愿望/上传、假摄像头释放、手势捏合、三档切换、四类导出全部通过。
- **公网最终导出实测**（FFprobe）：明信片横版 **2400×1500 PNG，5,154,290 B（约5.15MB）**；竖版 **1350×1688 PNG，3,226,678 B（约3.23MB）**；星动短片横版 **1920×1080，H.264+AAC，9.940083 s，13,473,715 B（约13.47MB）**；竖版 **1080×1920，H.264+AAC，9.940000 s，13,832,151 B（约13.83MB）**。均从线上页面真实下载，与本地约9.94s/30fps/音轨及尺寸一致，体积因实时烟花/星点瞬间状态小幅变化。
- **最终文档**：`docs/qa-report.json` 为这次公网运行原件；公网结果回填 `docs/QA.md`、`README.md`、`HANDOFF.md` 后再提交推送，等待文档提交Pages success并检查远端版本/报告。此后不改产品代码。
