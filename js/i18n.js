const dict = {
  zh: {
    langTip: "Switch to English",
    panelTip: "显示/隐藏控制面板",
    hideTip: "隐藏界面 (H)",
    fullTip: "全屏 (F)",
    sceneTitle: "场景",
    tree: "聚成圣诞树",
    galaxy: "散成星河",
    themeClassic: "经典金绿",
    themeFrost: "冰雪蓝",
    themeBlossom: "樱花粉",
    photosTitle: "回忆照片",
    photoCount: "{n} 张",
    uploadPhotos: "上传照片（可多选）",
    randomPhoto: "抽一张回忆",
    putBack: "放回去",
    clearPhotos: "清空我上传的照片",
    uploadAdvice: "建议选 10 张：短片节奏最舒服；最多 24 张，全部都会展示，照片越多导出越久、文件越大。",
    giftPhotoNote: "这是一份只读的回忆礼物：照片、说明与愿望已经封存在这份 HTML 中。",
    privacyNote: "照片只保存在你自己的浏览器里，不会上传到任何服务器。",
    musicTitle: "音乐",
    builtinTrack: "冬夜来信 · 原创八音盒",
    play: "播放",
    pause: "暂停",
    uploadMusic: "换成我的音乐",
    gestureTitle: "手势控制",
    camOn: "开启手势",
    camOff: "关闭手势",
    camLoading: "正在加载手势模型…",
    camReady: "已就绪，把手举到摄像头前",
    camHands: "检测到 {n} 只手 · {g}",
    camNone: "没看到手",
    camError: "摄像头打不开：{e}",
    gFist: "握拳：聚成圣诞树",
    gOpen: "张开手：散成星河",
    gMove: "移动手掌：旋转视角",
    gPinch: "捏住成圈（拇指＋食指）：放大照片",
    gPinchSwipe: "手腕左移：下一张 · 右移：上一张 · 松开回树",
    gestureFist: "握拳",
    gestureOpen: "张开",
    gesturePinch: "捏住",
    gestureDiagTitle: "手势诊断 · 仅本机显示",
    gestureDiagIdle: "开启手势后，这里会显示捏住距离、其余三指伸展、识别阶段与滑动状态。数据不会离开这台设备。",
    gestureNone: "放松",
    recordTitle: "导出视频",
    recStart: "开始录制",
    recStop: "停止并下载 {t}",
    recNote: "会录下 3D 画面、标题和音乐，最长 60 秒。",
    recHandLabel: "开着摄像头时，视频角落显示：",
    recHandSkeleton: "手势骨架",
    recHandVideo: "摄像头画面",
    recHandNone: "不显示",
    recSaved: "视频已下载",
    recUnsupported: "这个浏览器不支持录制，试试电脑版 Chrome",
    hint: "拖动旋转 · 滚轮缩放 · 点照片展开 · 双击切换树与星河 · 拖星屑入树 · 点夜空放烟花",
    loading: "正在点亮星光",
    subtitle: "把这一年的光，都挂在树上",
    demoCaption: "上传照片换掉我",
    added: "已添加 {n} 张照片",
    cleared: "已清空，换回示例照片",
    noWebgl: "这台设备暂时无法显示 WebGL 3D 画面，请换用最新版 Chrome 或 Edge，并打开硬件加速。",
  },
  en: {
    langTip: "切换到中文",
    panelTip: "Show / hide panel",
    hideTip: "Hide UI (H)",
    fullTip: "Fullscreen (F)",
    sceneTitle: "Scene",
    tree: "Gather into tree",
    galaxy: "Scatter to galaxy",
    themeClassic: "Classic",
    themeFrost: "Frost",
    themeBlossom: "Blossom",
    photosTitle: "Memories",
    photoCount: "{n} photos",
    uploadPhotos: "Upload photos",
    randomPhoto: "Pick a memory",
    putBack: "Put it back",
    clearPhotos: "Remove my photos",
    uploadAdvice: "10 photos is the sweet spot for the starfilm. Up to 24 is fine, and every one will appear — more photos mean longer exports and larger files.",
    giftPhotoNote: "A read-only keepsake: the photographs, captions and wishes are sealed inside this HTML file.",
    privacyNote: "Your photos stay in your own browser. Nothing is uploaded anywhere.",
    musicTitle: "Music",
    builtinTrack: "Letters in Winter · original music box",
    play: "Play",
    pause: "Pause",
    uploadMusic: "Use my music",
    gestureTitle: "Hand gestures",
    camOn: "Turn on camera",
    camOff: "Turn off camera",
    camLoading: "Loading hand model…",
    camReady: "Ready. Raise a hand to the camera",
    camHands: "{n} hand(s) · {g}",
    camNone: "No hands in view",
    camError: "Camera unavailable: {e}",
    gFist: "Fist: gather into the tree",
    gOpen: "Open hand: scatter into a galaxy",
    gMove: "Move your palm: orbit the view",
    gPinch: "OK pinch (thumb + index ring): enlarge a photo",
    gPinchSwipe: "Slide wrist left: next · right: previous · release to return",
    gestureFist: "fist",
    gestureOpen: "open",
    gesturePinch: "OK pinch",
    gestureDiagTitle: "Gesture diagnostics · on-device only",
    gestureDiagIdle: "Turn on gestures to see pinch distance, support-finger extension, recognition phase and slide state. This data never leaves this device.",
    gestureNone: "relaxed",
    recordTitle: "Export video",
    recStart: "Start recording",
    recStop: "Stop & download {t}",
    recNote: "Records the 3D scene, title and music, up to 60 seconds.",
    recHandLabel: "With the camera on, show in the video corner:",
    recHandSkeleton: "Hand skeleton",
    recHandVideo: "Camera view",
    recHandNone: "Nothing",
    recSaved: "Video downloaded",
    recUnsupported: "Recording isn't supported here. Try desktop Chrome.",
    hint: "Drag to orbit · scroll to zoom · click a photo · double-click for galaxy · drag stardust into the tree · click the sky for fireworks",
    loading: "Lighting the stars",
    subtitle: "Every light of this year, hung on one tree",
    demoCaption: "Upload yours",
    added: "Added {n} photo(s)",
    cleared: "Removed. Showing the sample cards again",
    noWebgl: "Your browser doesn't support WebGL, so the 3D scene can't be shown.",
  },
};

// The page is authored in Chinese; English is kept only as a secondary shell
// option. A first visit always opens in the intended editorial voice.
const saved = localStorage.getItem("sm-lang");
let lang = saved === "en" ? "en" : "zh";

export function t(key, vars = {}) {
  let s = dict[lang][key] ?? dict.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

export const getLang = () => lang;

export function setLang(next) {
  lang = next;
  localStorage.setItem("sm-lang", next);
  applyI18n();
}

export function applyI18n() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute("aria-label", el.title);
  });
}
