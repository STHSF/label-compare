import assert from "node:assert/strict";
import test from "node:test";

import { alignRecords, matchesFilter, matchesReview, summarizePairs } from "../src/lib/align";
import { buildAnnotationRows } from "../src/lib/annotations";
import { parseCsvText } from "../src/lib/parseSheet";
import { prepareMarkdown } from "../src/lib/markdown";
import { parseRefer } from "../src/lib/refer";
import { questionFromRefer } from "../src/lib/text";

const header =
  "序号,question,answer,refer,合规结论,合规原因,业务结论,业务原因,业务评分";

function csv(rows: string[]): string {
  return `\uFEFF${header}\n${rows.join("\n")}\n`;
}

test("reads the current question from START_QUESTION rather than the last history turn", () => {
  const refer = [
    "[START_HISTORY] [TURN 5] 提问时间：2026-11-27 11:05:13 Q: 好的 A: 好的。 [END_HISTORY]",
    "[START_QUESTION] # *用户原始问题*： 今天股票为什么大涨 [END_QUESTION]",
  ].join(" ");
  assert.equal(questionFromRefer(refer), "今天股票为什么大涨");
});

test("structures history turns and reference items", () => {
  const refer = [
    "[START_HISTORY] # *历史对话*： [TURN 1] 提问时间：2026-11-12 06:50:50 Q: 优彩资源怎么看 A: 短线修复。 [END_HISTORY]",
    "[START_REFERENCE] # *参考内容*： index:1 title：全线大爆发 content： 来源：e公司 发布时间：2026-11-27 16:33:33 正文1： 第一段 正文2： 第二段 index:2 title：另一篇 content： 没有来源 [END_REFERENCE]",
  ].join(" --- ");
  const parsed = parseRefer(refer);
  assert.equal(parsed.history.length, 1);
  assert.equal(parsed.history[0]?.question, "优彩资源怎么看");
  assert.equal(parsed.references.length, 2);
  assert.equal(parsed.references[0]?.title, "全线大爆发");
  assert.equal(parsed.references[0]?.source, "e公司");
  assert.deepEqual(
    parsed.references[0]?.parts.map((part) => part.label),
    ["正文1", "正文2"],
  );
  assert.equal(parsed.references[1]?.title, "另一篇");
});

test("extracts the latest turn question and ignores the question column when it is empty", () => {
  const refer = [
    "[TURN 1] Q: 第一问 A: 第一答",
    "[TURN 2]",
    "Q: 余额宝收益怎么算？",
    "A: 看七日年化。",
  ].join("\n");
  assert.equal(questionFromRefer(refer), "余额宝收益怎么算？");
});

test("parses summary rows out of the comparison list and aligns by 序号", () => {
  const prod = parseCsvText(
    csv([
      '1,,**生产回答**,"[TURN 1] Q: 什么是货币基金？ A: 旧回答",通过,合规通过,通过,理由相同,5',
      '2,,生产二,"[TURN 1] Q: 第一问 A: a [TURN 2] Q: 第二问 A: b",通过,合规,不通过,生产原因,3',
      "12.0,,仅生产,Q: 单侧问题 A: 答,通过,合规,通过,只有生产,4",
      "统计汇总,总数,2",
      "METADATA,input_files,生产—通过跑批结果.csv",
    ]),
  );
  const testSheet = parseCsvText(
    csv([
      '1,,**测试回答**,"[TURN 1] Q: 什么是货币基金？ A: 新回答",通过,合规通过,通过,理由相同,5',
      '2,,测试二,"[TURN 1] Q: 第一问 A: a [TURN 2] Q: 第二问 A: b",通过,合规,通过,测试原因,4',
      "3,,仅测试,Q: 只在测试 A: 答,通过,合规,通过,只有测试,1",
      "统计汇总,总数,2",
    ]),
  );

  assert.equal(prod.records.length, 3);
  assert.equal(prod.summaries.length, 2);
  assert.equal(prod.summaries[0]?.kind, "summary");
  assert.equal(prod.summaries[1]?.kind, "metadata");
  assert.equal(prod.records[2]?.id, "12");

  const pairs = alignRecords(prod.records, testSheet.records);
  const stats = summarizePairs(pairs);
  assert.deepEqual(
    pairs.map((pair) => pair.id),
    ["1", "2", "3", "12"],
  );
  assert.equal(stats.onlyLeft, 1);
  assert.equal(stats.onlyRight, 1);
  assert.equal(stats.conclusion, 1);
  assert.equal(stats.reason, 1);
  assert.equal(stats.answer, 2);

  const second = pairs.find((pair) => pair.id === "2");
  assert.equal(second?.question.shared, "第二问");
  assert.equal(second?.conclusionDiff, true);
  assert.equal(second?.reasonDiff, true);

  const business = pairs.filter((pair) => matchesFilter(pair, "business", ""));
  assert.deepEqual(
    business.map((pair) => pair.id),
    ["2", "3", "12"],
  );
  const searched = pairs.filter((pair) => matchesFilter(pair, "all", "货币基金"));
  assert.deepEqual(
    searched.map((pair) => pair.id),
    ["1"],
  );
});

test("filters production and test by whether the business conclusion is 通过", () => {
  const prod = parseCsvText(
    csv([
      "1,,a,refer,通过,合规,通过,原因,5",
      "2,,a,refer,通过,合规,答非所问,原因,4",
      "3,,a,refer,通过,合规,未通过,原因,3",
    ]),
  );
  const testSheet = parseCsvText(
    csv([
      "1,,b,refer,通过,合规,通过,原因,5",
      "2,,b,refer,通过,合规,通过,原因,5",
      "4,,b,refer,通过,合规,数据不准确,原因,2",
    ]),
  );
  const pairs = alignRecords(prod.records, testSheet.records);
  assert.deepEqual(
    pairs.filter((pair) => matchesFilter(pair, "prodPass", "")).map((pair) => pair.id),
    ["1"],
  );
  assert.deepEqual(
    pairs.filter((pair) => matchesFilter(pair, "prodFail", "")).map((pair) => pair.id),
    ["2", "3"],
  );
  assert.deepEqual(
    pairs.filter((pair) => matchesFilter(pair, "testPass", "")).map((pair) => pair.id),
    ["1", "2"],
  );
  assert.deepEqual(
    pairs.filter((pair) => matchesFilter(pair, "testFail", "")).map((pair) => pair.id),
    ["4"],
  );
  assert.deepEqual(
    pairs
      .filter((pair) => matchesReview(pair, "conclusion", "fail", "pass", ""))
      .map((pair) => pair.id),
    ["2"],
  );
});

test("exports only rows a reviewer annotated, with both business conclusions", () => {
  const prod = parseCsvText(
    csv([
      '1,,"a","[START_QUESTION] # *用户原始问题*： 货币基金是什么 [END_QUESTION]",通过,合规,通过,生产原因,5',
      "2,,a,refer,通过,合规,答非所问,原因,4",
    ]),
  );
  const testSheet = parseCsvText(
    csv([
      '1,,"b","[START_QUESTION] # *用户原始问题*： 货币基金是什么 [END_QUESTION]",通过,合规,通过,测试原因,5',
      "2,,b,refer,通过,合规,通过,原因,5",
    ]),
  );
  const pairs = alignRecords(prod.records, testSheet.records);
  const rows = buildAnnotationRows(pairs, {
    "1": {
      prodCorrect: "对",
      testCorrect: "错",
      better: "版本一更好",
      remark: " 两边都能用 ",
    },
    "2": { prodCorrect: "", testCorrect: "", better: "", remark: "   " },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.序号, "1");
  assert.equal(rows[0]?.问题, "货币基金是什么");
  assert.equal(rows[0]?.版本一准确性判断, "对");
  assert.equal(rows[0]?.版本二准确性判断, "错");
  assert.equal(rows[0]?.优劣判断, "版本一更好");
  assert.equal(rows[0]?.备注, "两边都能用");
  assert.equal(rows[0]?.版本一业务结论, "通过");
  assert.equal(rows[0]?.版本二业务结论, "通过");
});

test("restores headings, lists, and tables that were stored on one line", () => {
  const prepared = prepareMarkdown(
    "并非单一因素。 ### **1. 稳市政策** 信号提振了情绪： - 半导体放量上涨； - 光模块走强。 ### **分红** | 年度 | 股利 | |---|---:| | 2021年 | `1.60元` |",
  );
  assert.match(prepared, /\n\n### \*\*1\. 稳市政策\*\*/);
  assert.match(prepared, /情绪：\n- 半导体放量上涨/);
  assert.match(prepared, /走强。\n\n### \*\*分红\*\*\n\n\| 年度 \| 股利 \|\n\|---\|---:\|/);
});

test("reads an xlsx workbook with the same columns", async () => {
  const XLSX = await import("xlsx");
  const sheet = XLSX.utils.aoa_to_sheet([
    ["备注"],
    ["序号", "question", "answer", "refer", "合规结论", "合规原因", "业务结论", "业务原因", "业务评分"],
    ["7", "", "表格回答", "[TURN 1] Q: 表格里的问题 A: 答", "通过", "原因", "通过", "业务原因", "2"],
    ["统计汇总", "1"],
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "结果");
  const buffer = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const { parseArrayBuffer } = await import("../src/lib/parseSheet");
  const parsed = await parseArrayBuffer(buffer, "结果.xlsx");
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0]?.id, "7");
  assert.equal(parsed.records[0]?.businessConclusion, "通过");
  assert.equal(questionFromRefer(parsed.records[0]?.refer ?? ""), "表格里的问题");
  assert.equal(parsed.summaries.length, 1);
});
