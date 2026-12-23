// 《星愿来信》照片标题与日期的纯逻辑模块（v1.7.0 默认标题方案 A）。
// 零依赖、无 DOM / THREE，不在模块级保存可变状态；浏览器和 Node 均可直接以 ES Module 导入。
//
// 数据契约：
//   * 照片标题存在 `caption` 字段。方案 A 下上传默认标题为空串（由界面决定拍立得/信息条占位），
//     不再把日期写进标题；标题与日期此后可以分别编辑。
//   * 日期显示值使用本地日历日 `YYYY.MM.DD`。新记录额外带 `defaultDate`，用于“恢复默认”；
//     新记录的空串 date 表示用户主动清空日期，必须原样保留，不能用默认值覆盖。
//   * `formatPhotoDate` 只接受有限 number（毫秒时间戳），返回本地时区日期；本地年份超出
//     0000–9999 时无法写出四位年份，返回空串。`isPhotoDate` 按公历（含 0000 年）校验真实日期。

export const PHOTO_TITLE_MAX = 28;
export const PHOTO_DATE_MAX = 24;

const PHOTO_DATE_PATTERN = /^(\d{4})\.(\d{2})\.(\d{2})$/;
const PHOTO_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
// 存储显示值与 input[type=date] 值：分隔符必须一致，年月日必须严格补零。
const PHOTO_DATE_OR_INPUT_PATTERN = /^(\d{4})([.-])(\d{2})\2(\d{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isRealCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lastDay = month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1];
  return day <= lastDay;
}

/**
 * 把毫秒时间戳按本地时区格式化为 `YYYY.MM.DD`。
 * 仅接受有限 number；无效 Date 或无法表示为四位本地年份时返回空串，不抛异常。
 */
export function formatPhotoDate(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  if (year < 0 || year > 9999) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(year).padStart(4, "0")}.${month}.${day}`;
}

/**
 * 判断是否为严格补零的 `YYYY.MM.DD` 且真实存在的公历日期；非字符串一律返回 false。
 */
export function isPhotoDate(value) {
  if (typeof value !== "string") return false;
  const match = PHOTO_DATE_PATTERN.exec(value);
  if (!match) return false;
  return isRealCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function normalizeBoundedText(value, maxCodePoints) {
  if (typeof value !== "string") return "";
  const collapsed = value.replace(/\s+/g, " ").trim();
  // Array.from 按 Unicode 码点迭代，不会把 emoji 等代理对从中间截断。
  return Array.from(collapsed).slice(0, maxCodePoints).join("").trim();
}

/**
 * 标题规范化：仅接受 string；折叠连续空白（含换行、制表符）并 trim，
 * 按 Unicode 码点截到 28 个后再次 trim。非字符串返回空串。
 */
export function normalizePhotoTitle(value) {
  return normalizeBoundedText(value, PHOTO_TITLE_MAX);
}

/**
 * 日期存储显示值规范化：仅接受 string；折叠连续空白并 trim，按码点截到 24 个后再次 trim。
 * 这里不做格式转换或日历校验，空串保持为空串。
 */
export function normalizePhotoDate(value) {
  return normalizeBoundedText(value, PHOTO_DATE_MAX);
}

/**
 * 把存储显示值 `YYYY.MM.DD` 或原生 `YYYY-MM-DD` 转成 input[type=date] 的 `YYYY-MM-DD`。
 * 两种格式都要求严格补零、分隔符一致且为真实日期；其他输入（自由日期、空串等）返回空串。
 */
export function photoDateToInput(value) {
  if (typeof value !== "string") return "";
  const match = PHOTO_DATE_OR_INPUT_PATTERN.exec(value);
  if (!match) return "";
  const [, year, , month, day] = match;
  if (!isRealCalendarDate(Number(year), Number(month), Number(day))) return "";
  return `${year}-${month}-${day}`;
}

/**
 * 把 input[type=date] 的严格 `YYYY-MM-DD` 真实日期转成存储显示值 `YYYY.MM.DD`。
 * 点号格式、未补零、带空白、非法日历或非字符串均返回空串。
 */
export function photoDateFromInput(value) {
  if (typeof value !== "string") return "";
  const match = PHOTO_INPUT_PATTERN.exec(value);
  if (!match) return "";
  const [, year, month, day] = match;
  if (!isRealCalendarDate(Number(year), Number(month), Number(day))) return "";
  return `${year}.${month}.${day}`;
}

/**
 * 上传默认值（方案 A）：标题为空串，日期与“恢复默认”日期都是上传时间所在本地日。
 * whenMs 无效（非有限 number、越界或无法得到四位年份）时用 Date.now() 兜底。
 */
export function createUploadPhotoMeta(whenMs) {
  const date = formatPhotoDate(whenMs) || formatPhotoDate(Date.now());
  return { caption: "", date, defaultDate: date };
}

function emptyPhotoMeta() {
  return { caption: "", date: "", defaultDate: "" };
}

/**
 * 规范化任意存储记录，返回新的 `{ caption, date, defaultDate }`；不修改入参，永不抛异常。
 * null / 非对象返回三个空串；恶意 getter 或已撤销 Proxy 导致读取失败时也安全退回三个空串。
 *
 * 旧记录（row.date 不是 string）：旧版只存 caption + added，且自动把日期同时写进标题。
 *   * 规范化后的 caption 若是真实 `YYYY.MM.DD`，视为旧版自动标题：迁移为方案 A 的干净默认
 *     ——标题留空，保留这个标题里的日期作为 date/defaultDate。
 *   * 否则是旧版用户自定义标题：原日期已不可考，保留标题，date/defaultDate 用 added 的上传日
 *     兜底（added 无效则为空串），不臆造日期。
 * 新记录（row.date 是 string，包括空串）：标题、日期分别规范化后原样采用；空 date 是用户
 *   主动清空，保持空串。defaultDate 依次取规范化的 defaultDate、当前 date、added 兜底日，
 *   让旧新记录都能给“恢复默认”提供可用值。
 */
export function resolveStoredPhotoMeta(row) {
  if (row === null || typeof row !== "object") return emptyPhotoMeta();
  try {
    const rawDate = row.date;
    const rawCaption = row.caption;
    if (typeof rawDate === "string") {
      const date = normalizePhotoDate(rawDate);
      const addedDate = formatPhotoDate(row.added);
      const defaultDate = normalizePhotoDate(row.defaultDate) || date || addedDate;
      return {
        caption: normalizePhotoTitle(rawCaption),
        date,
        defaultDate,
      };
    }

    const caption = normalizePhotoTitle(rawCaption);
    if (isPhotoDate(caption)) {
      return { caption: "", date: caption, defaultDate: caption };
    }
    const fallbackDate = formatPhotoDate(row.added);
    return { caption, date: fallbackDate, defaultDate: fallbackDate };
  } catch {
    return emptyPhotoMeta();
  }
}
