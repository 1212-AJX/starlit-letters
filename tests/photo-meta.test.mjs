// Run with: node --test tests/photo-meta.test.mjs
//
// Pure Node tests for js/photo-meta.js (v1.7.0: editable photo title/date, default-title scheme A).
// No DOM, browser, server, IndexedDB or Three.js is involved. Every expected calendar date is built
// in the local timezone with `new Date(year, monthIndex, day, ...)`, so the suite is timezone-safe.

import test from "node:test";
import assert from "node:assert/strict";

import {
  PHOTO_TITLE_MAX,
  PHOTO_DATE_MAX,
  formatPhotoDate,
  isPhotoDate,
  normalizePhotoTitle,
  normalizePhotoDate,
  photoDateToInput,
  photoDateFromInput,
  createUploadPhotoMeta,
  resolveStoredPhotoMeta,
} from "../js/photo-meta.js";

const EMPTY_META = Object.freeze({ caption: "", date: "", defaultDate: "" });
const META_KEYS = ["caption", "date", "defaultDate"];

/** Local timestamp for a calendar date/time, independent of the machine's timezone offset. */
function localMs(year, month, day, hour = 12, minute = 0, second = 0, ms = 0) {
  return new Date(year, month - 1, day, hour, minute, second, ms).getTime();
}

function expectMeta(actual, expected, label = "meta") {
  assert.deepEqual(Object.keys(actual), META_KEYS, `${label}: only the three public fields`);
  assert.deepEqual(actual, expected, label);
  return actual;
}

function expectStored(row, expected, label = "row") {
  return expectMeta(resolveStoredPhotoMeta(row), expected, label);
}

test("photo title/date limits match the v1.7.0 contract", () => {
  assert.equal(PHOTO_TITLE_MAX, 28);
  assert.equal(PHOTO_DATE_MAX, 24);
});

test("formatPhotoDate pads local month/day and formats both sides of a year boundary", () => {
  const newYearEve = localMs(2024, 12, 31, 23, 59, 59, 999);
  const newYearDay = localMs(2025, 1, 1, 0, 0, 0, 0);
  assert.equal(formatPhotoDate(newYearEve), "2024.12.31");
  assert.equal(formatPhotoDate(newYearDay), "2025.01.01");
  assert.equal(formatPhotoDate(localMs(2024, 3, 7)), "2024.03.07");
  assert.equal(formatPhotoDate(localMs(2025, 10, 9, 8, 5)), "2025.10.09");
  assert.equal(isPhotoDate(formatPhotoDate(newYearEve)), true);
  assert.equal(isPhotoDate(formatPhotoDate(localMs(2020, 2, 29, 0, 0))), true);
});

test("formatPhotoDate returns an empty string for non-finite and non-number inputs", () => {
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    undefined,
    null,
    "1700000000000",
    "2024-01-01",
    true,
    {},
    [],
    new Date(2024, 0, 1),
    10n,
    Symbol("ms"),
  ]) {
    assert.equal(formatPhotoDate(value), "", `rejects ${typeof value}`);
  }
});

test("formatPhotoDate returns an empty string when the local year is outside 0000-9999", () => {
  // 8.64e15 is the largest valid Date value; its local year is six digits (or five after an offset).
  assert.equal(formatPhotoDate(8.64e15), "");
  assert.equal(formatPhotoDate(-8.64e15), "");
  assert.equal(formatPhotoDate(8.64e15 + 1), "");
});

test("isPhotoDate accepts strictly zero-padded real calendar dates, including leap days", () => {
  for (const value of [
    "2024.02.29",
    "2000.02.29",
    "2025.12.31",
    "2023.01.01",
    "2024.04.30",
    "2024.01.31",
  ]) {
    assert.equal(isPhotoDate(value), true, `${value} is real`);
  }
});

test("isPhotoDate rejects impossible, malformed, padded, or non-string values", () => {
  for (const value of [
    "2026.02.29",
    "2023.02.29",
    "1900.02.29",
    "2024.04.31",
    "2024.13.01",
    "2024.00.10",
    "2024.01.00",
    "2024.01.32",
    "2024.1.01",
    "2024.01.1",
    "24.01.01",
    "20240.01.01",
    "2024-02-29",
    "2024/02/29",
    " 2024.01.01",
    "2024.01.01 ",
    "2024.01.01\n",
    "2024. 01.01",
    "",
    "今天",
  ]) {
    assert.equal(isPhotoDate(value), false, `${JSON.stringify(value)} is not a stored photo date`);
  }
  for (const value of [
    undefined,
    null,
    20240229,
    true,
    {},
    [],
    new Date(2024, 1, 29),
    new String("2024.02.29"),
  ]) {
    assert.equal(isPhotoDate(value), false, `non-string ${typeof value} is rejected`);
  }
});

test("normalizePhotoTitle trims and collapses whitespace, including tabs, line breaks and Unicode spaces", () => {
  assert.equal(normalizePhotoTitle(" \t星愿\r\n\n来信  "), "星愿 来信");
  assert.equal(normalizePhotoTitle("\u00a0甲\u3000\t乙\u00a0"), "甲 乙");
  assert.equal(normalizePhotoTitle("  多个   空格\t换行\n结束 "), "多个 空格 换行 结束");
  assert.equal(normalizePhotoTitle(" \n\t "), "");
  assert.equal(normalizePhotoTitle(""), "");
});

test("normalizePhotoTitle truncates to 28 Unicode code points and trims after truncation", () => {
  assert.equal(normalizePhotoTitle("a".repeat(28)), "a".repeat(28));
  assert.equal(normalizePhotoTitle("a".repeat(29)), "a".repeat(28));

  const emojiAtBoundary = normalizePhotoTitle("字".repeat(27) + "😀尾声");
  assert.equal(emojiAtBoundary, "字".repeat(27) + "😀");
  assert.equal(Array.from(emojiAtBoundary).length, 28, "exactly 28 code points");
  assert.equal(emojiAtBoundary.length, 29, "the emoji remains a complete surrogate pair");
  assert.equal(normalizePhotoTitle("😀".repeat(29)), "😀".repeat(28));

  // Leading whitespace is trimmed before the budget is applied.
  assert.equal(normalizePhotoTitle(" ".repeat(40) + "b".repeat(28) + "x"), "b".repeat(28));
  // The 28th code point is a space, which the final trim removes.
  assert.equal(normalizePhotoTitle("a".repeat(27) + " bcd"), "a".repeat(27));
});

test("normalizePhotoTitle returns an empty string for every non-string", () => {
  for (const value of [
    undefined,
    null,
    28,
    true,
    {},
    [],
    new String("标题"),
    Symbol("标题"),
  ]) {
    assert.equal(normalizePhotoTitle(value), "", `rejects ${typeof value}`);
  }
});

test("normalizePhotoDate trims and collapses whitespace without converting formats", () => {
  assert.equal(normalizePhotoDate(" \t2024.02.29\r\n"), "2024.02.29");
  assert.equal(normalizePhotoDate("  2024-02-29  "), "2024-02-29");
  assert.equal(normalizePhotoDate("2024/2/9"), "2024/2/9");
  assert.equal(normalizePhotoDate(" 旧式\n 自由日期\t"), "旧式 自由日期");
  assert.equal(normalizePhotoDate("2024.02.29\n2024.03.01"), "2024.02.29 2024.03.01");
  assert.equal(normalizePhotoDate(" \n\t "), "");
  assert.equal(normalizePhotoDate(""), "");
});

test("normalizePhotoDate caps at 24 Unicode code points and trims after truncation", () => {
  assert.equal(normalizePhotoDate("d".repeat(24)), "d".repeat(24));
  assert.equal(normalizePhotoDate("d".repeat(25)), "d".repeat(24));

  const emojiAtBoundary = normalizePhotoDate("日".repeat(23) + "😀尾声");
  assert.equal(emojiAtBoundary, "日".repeat(23) + "😀");
  assert.equal(Array.from(emojiAtBoundary).length, 24, "exactly 24 code points");
  assert.equal(emojiAtBoundary.length, 25, "the emoji remains a complete surrogate pair");
  assert.equal(normalizePhotoDate("😀".repeat(25)), "😀".repeat(24));

  assert.equal(normalizePhotoDate(" ".repeat(30) + "x".repeat(24) + "z"), "x".repeat(24));
  assert.equal(normalizePhotoDate("d".repeat(23) + " xyz"), "d".repeat(23));
});

test("normalizePhotoDate returns an empty string for every non-string", () => {
  for (const value of [
    undefined,
    null,
    24,
    true,
    {},
    [],
    new String("2024.01.01"),
    Symbol("日期"),
  ]) {
    assert.equal(normalizePhotoDate(value), "", `rejects ${typeof value}`);
  }
});

test("date converters round-trip strict stored and input[type=date] values", () => {
  const samples = [
    ["2024.02.29", "2024-02-29"],
    ["2025.12.31", "2025-12-31"],
    ["2023.01.01", "2023-01-01"],
    ["2000.02.29", "2000-02-29"],
    ["2024.04.30", "2024-04-30"],
  ];
  for (const [stored, native] of samples) {
    assert.equal(photoDateToInput(stored), native);
    assert.equal(photoDateToInput(native), native, "already-native values pass through");
    assert.equal(photoDateFromInput(native), stored);
    assert.equal(photoDateFromInput(photoDateToInput(stored)), stored);
    assert.equal(photoDateToInput(photoDateFromInput(native)), native);
  }
});

test("photoDateToInput rejects malformed, non-string, and impossible values", () => {
  for (const value of [
    "",
    " 2024.02.29",
    "2024.02.29 ",
    "2024.02.29\n",
    "2024.2.29",
    "2024-2-9",
    "2024.02-29",
    "2024-02.29",
    "2024/02/29",
    "2024.02.29T00:00",
    "2024年2月29日",
    "昨天",
    "2024.02.30",
    "2023.02.29",
    "2024.13.01",
    "2024.00.01",
    "2024.01.00",
    "2024.01.32",
    undefined,
    null,
    20240229,
    new String("2024.02.29"),
  ]) {
    assert.equal(photoDateToInput(value), "", `rejects ${String(value)}`);
  }
});

test("photoDateFromInput rejects malformed, non-string, and impossible values", () => {
  for (const value of [
    "",
    "2024.02.29",
    " 2024-02-29",
    "2024-02-29 ",
    "2024-02-29\n",
    "2024-2-9",
    "2024.02-29",
    "2024-02.29",
    "2024/02/29",
    "2024-02",
    "2024-02-30",
    "2023-02-29",
    "1900-02-29",
    "2024-13-01",
    "2024-00-01",
    "2024-01-00",
    "2024-01-32",
    "2024年2月29日",
    undefined,
    null,
    20240229,
    new String("2024-02-29"),
  ]) {
    assert.equal(photoDateFromInput(value), "", `rejects ${String(value)}`);
  }
});

test("createUploadPhotoMeta returns scheme-A defaults for a supplied timestamp", () => {
  const meta = createUploadPhotoMeta(localMs(2024, 2, 29, 9, 15));
  expectMeta(
    meta,
    { caption: "", date: "2024.02.29", defaultDate: "2024.02.29" },
    "timestamp defaults",
  );

  // Zero is a valid finite timestamp, not a missing value to replace with today.
  const epoch = createUploadPhotoMeta(0);
  expectMeta(
    epoch,
    { caption: "", date: formatPhotoDate(0), defaultDate: formatPhotoDate(0) },
    "epoch defaults",
  );
  assert.equal(isPhotoDate(epoch.date), true);
});

test("createUploadPhotoMeta falls back to today's local date for invalid timestamps", () => {
  for (const whenMs of [
    undefined,
    null,
    NaN,
    Infinity,
    -Infinity,
    "1700000000000",
    new Date(2024, 0, 1),
    8.64e15,
  ]) {
    const before = formatPhotoDate(Date.now());
    const meta = createUploadPhotoMeta(whenMs);
    const after = formatPhotoDate(Date.now());

    assert.deepEqual(Object.keys(meta), META_KEYS);
    assert.equal(meta.caption, "", "upload title starts empty under scheme A");
    assert.match(meta.date, /^\d{4}\.\d{2}\.\d{2}$/, "fallback still has the display format");
    assert.equal(isPhotoDate(meta.date), true, "fallback is a real local calendar date");
    assert.ok(
      meta.date === before || meta.date === after,
      `fallback ${meta.date} should be today's local date (${before} or ${after})`,
    );
    assert.equal(meta.defaultDate, meta.date, "defaultDate matches the upload date");
  }
});

test("resolveStoredPhotoMeta keeps a new record's custom title and date", () => {
  const added = localMs(2023, 6, 7, 9, 30);
  expectStored(
    {
      id: 17,
      blob: { size: 123 },
      caption: "  冬日\n来信\t ",
      date: " 2025-01-02 ",
      defaultDate: " \n2024.12.31\t ",
      added,
    },
    { caption: "冬日 来信", date: "2025-01-02", defaultDate: "2024.12.31" },
    "new record with explicit custom/default fields",
  );
});

test("resolveStoredPhotoMeta resolves defaultDate by normalized defaultDate, then date, then added", () => {
  const added = localMs(2023, 6, 7, 9, 30);
  expectStored(
    { caption: "只有日期", date: "  2024.02.29  ", added },
    { caption: "只有日期", date: "2024.02.29", defaultDate: "2024.02.29" },
    "missing defaultDate falls back to the normalized date before added",
  );
  expectStored(
    { date: "2024.02.29", defaultDate: " \n ", added },
    { caption: "", date: "2024.02.29", defaultDate: "2024.02.29" },
    "blank defaultDate falls through to date",
  );
  expectStored(
    { date: "2024.02.29", defaultDate: 20240102, added },
    { caption: "", date: "2024.02.29", defaultDate: "2024.02.29" },
    "non-string defaultDate falls through to date",
  );
  expectStored(
    { date: "", defaultDate: " \n ", added },
    { caption: "", date: "", defaultDate: "2023.06.07" },
    "cleared date plus blank defaultDate falls through to added",
  );
  expectStored(
    { date: "", defaultDate: 20240102, added },
    { caption: "", date: "", defaultDate: "2023.06.07" },
    "non-string defaultDate falls through to added when date is cleared",
  );
  expectStored(
    { date: "2024.02.29", added: NaN },
    { caption: "", date: "2024.02.29", defaultDate: "2024.02.29" },
    "date still supplies defaultDate when added is invalid",
  );
});

test("resolveStoredPhotoMeta preserves an explicitly cleared date while still exposing a default", () => {
  const added = localMs(2022, 1, 2, 8, 0);
  expectStored(
    { id: 1, caption: " 留标题 ", date: "", defaultDate: "2024.05.06", added },
    { caption: "留标题", date: "", defaultDate: "2024.05.06" },
    "empty date stays empty and custom defaultDate is kept",
  );
  expectStored(
    { caption: " 新照片 ", date: "\t\n", defaultDate: "", added },
    { caption: "新照片", date: "", defaultDate: "2022.01.02" },
    "whitespace-only string date is new-schema and normalizes to empty",
  );
  expectStored(
    { caption: "", date: "", defaultDate: " 2024.01.01 ", added: NaN },
    { caption: "", date: "", defaultDate: "2024.01.01" },
    "custom defaultDate survives a cleared date and invalid added",
  );
});

test("resolveStoredPhotoMeta migrates legacy auto-date captions to empty titles", () => {
  const added = localMs(2023, 6, 7, 9, 30);
  expectStored(
    { id: 1, blob: { size: 10 }, caption: "2024.02.29", added },
    { caption: "", date: "2024.02.29", defaultDate: "2024.02.29" },
    "plain legacy auto-generated date caption",
  );
  expectStored(
    { id: 2, caption: " 2025.12.31\t", added: NaN },
    { caption: "", date: "2025.12.31", defaultDate: "2025.12.31" },
    "caption is normalized before migration; invalid added is irrelevant",
  );
  expectStored(
    { id: 3, caption: "2023.01.01", date: null, added },
    { caption: "", date: "2023.01.01", defaultDate: "2023.01.01" },
    "non-string date stays on the legacy branch",
  );
});

test("resolveStoredPhotoMeta keeps legacy custom titles and recovers their date from added", () => {
  const added = localMs(2023, 12, 24, 9, 30);
  expectStored(
    { id: 4, blob: { size: 10 }, caption: " 圣诞\n 夜  ", added },
    { caption: "圣诞 夜", date: "2023.12.24", defaultDate: "2023.12.24" },
    "legacy custom title uses the upload day as fallback",
  );
  for (const caption of ["2024.02.30", "2024-02-29", "我的 2024.02.29 回忆"]) {
    expectStored(
      { caption, added },
      { caption, date: "2023.12.24", defaultDate: "2023.12.24" },
      `non-auto caption "${caption}" stays a custom title`,
    );
  }
});

test("resolveStoredPhotoMeta leaves legacy fallback dates empty when added is invalid", () => {
  for (const added of [undefined, null, NaN, Infinity, "2023.12.24", 8.64e15]) {
    expectStored(
      { caption: " 自定义\n标题 ", added },
      { caption: "自定义 标题", date: "", defaultDate: "" },
      `invalid added: ${String(added)}`,
    );
  }
  expectStored(
    { id: 9, added: localMs(2024, 5, 6) },
    { caption: "", date: "2024.05.06", defaultDate: "2024.05.06" },
    "legacy row missing caption still falls back to added for both dates",
  );
  expectStored(
    { caption: "", added: localMs(2024, 5, 6) },
    { caption: "", date: "2024.05.06", defaultDate: "2024.05.06" },
    "legacy empty caption uses added for both dates",
  );
});

test("resolveStoredPhotoMeta returns three empty strings for null and non-object values", () => {
  for (const row of [
    null,
    undefined,
    0,
    1,
    NaN,
    true,
    false,
    "",
    "2024.02.29",
    Symbol("row"),
    10n,
  ]) {
    expectStored(row, EMPTY_META, `non-object ${typeof row}`);
  }
  expectStored({}, EMPTY_META, "empty plain object");
  expectStored([], EMPTY_META, "empty array has no photo fields");
  expectStored(Object.create(null), EMPTY_META, "null-prototype object");
});

test("resolveStoredPhotoMeta safely contains throwing getters and revoked proxies", () => {
  const hostile = {};
  Object.defineProperty(hostile, "caption", {
    enumerable: true,
    get() {
      throw new Error("caption unavailable");
    },
  });
  expectStored(hostile, EMPTY_META, "throwing caption getter");

  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  expectStored(proxy, EMPTY_META, "revoked row proxy");
});

test("resolveStoredPhotoMeta does not mutate input records", () => {
  const added = localMs(2023, 12, 24, 9, 30);

  const newRow = Object.freeze({
    id: "new",
    caption: "  节日\n 快乐 ",
    date: " 2024.01.02 ",
    defaultDate: "",
    added,
  });
  const newSnapshot = structuredClone(newRow);
  expectStored(
    newRow,
    { caption: "节日 快乐", date: "2024.01.02", defaultDate: "2024.01.02" },
    "frozen new row",
  );
  assert.deepEqual(newRow, newSnapshot);
  assert.deepEqual(Object.keys(newRow), ["id", "caption", "date", "defaultDate", "added"]);

  const legacyAuto = Object.freeze({ id: "legacy-auto", caption: " 2024.02.29 ", added });
  const legacyAutoSnapshot = structuredClone(legacyAuto);
  expectStored(
    legacyAuto,
    { caption: "", date: "2024.02.29", defaultDate: "2024.02.29" },
    "frozen legacy auto-date row",
  );
  assert.deepEqual(legacyAuto, legacyAutoSnapshot);

  const legacyCustom = Object.freeze({ id: "legacy-custom", caption: "旧标题", added: NaN });
  const legacyCustomSnapshot = structuredClone(legacyCustom);
  expectStored(
    legacyCustom,
    { caption: "旧标题", date: "", defaultDate: "" },
    "frozen legacy custom-title row",
  );
  assert.deepEqual(legacyCustom, legacyCustomSnapshot);
});
