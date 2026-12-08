import assert from "node:assert/strict";
import { test } from "node:test";
import { mapHeaders, parseCsv, parseXlsxBuffer, rowsFromRecords, rowsToCsv } from "../src/lib/prompt/table";

test("maps Chinese headers and English aliases", () => {
  const chinese = mapHeaders(["traceid", "用户问", "系统提示词", "用户提示词", "思考过程", "output"]);
  assert.equal(chinese.user, "用户提示词");
  assert.equal(chinese.question, "用户问");
  assert.equal(chinese.thinking, "思考过程");

  const english = mapHeaders(["Trace_ID", "User Question", "System Prompt", "User Prompt", "Reasoning", "Answer"]);
  assert.equal(english.traceid, "Trace_ID");
  assert.equal(english.question, "User Question");
  assert.equal(english.system, "System Prompt");
  assert.equal(english.user, "User Prompt");
  assert.equal(english.thinking, "Reasoning");
  assert.equal(english.output, "Answer");
});

test("parses CSV with a BOM and skips blank rows", () => {
  const csv = "\uFEFFtraceid,用户问,系统提示词,用户提示词,思考过程,output\r\nT1,退货,你是客服,怎么退？,,\r\n,,,,,\r\n";
  const rows = parseCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.traceid, "T1");
  assert.equal(rows[0]?.question, "退货");
  assert.equal(rows[0]?.user, "怎么退？");
});

test("requires the user prompt column and fills missing trace ids", () => {
  assert.throws(() => rowsFromRecords([{ 问题: "只有这个" }]), /用户提示词/);
  const rows = rowsFromRecords([{ 用户提示词: "你好" }, { 用户提示词: "第二句", traceid: "Z" }]);
  assert.equal(rows[0]?.traceid, "行1");
  assert.equal(rows[1]?.traceid, "Z");
});

test("reads an xlsx sheet with the Chinese headers", async () => {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["traceid", "用户问", "系统提示词", "用户提示词", "思考过程", "output"],
    ["A1", "问", "系统", "用户内容", "已有思考", "已有回答"],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const rows = await parseXlsxBuffer(bytes);
  assert.equal(rows[0]?.traceid, "A1");
  assert.equal(rows[0]?.user, "用户内容");
  assert.equal(rows[0]?.thinking, "已有思考");
  assert.equal(rows[0]?.output, "已有回答");
});

test("round-trips the six export columns", () => {
  const csv = rowsToCsv([
    { traceid: "A", question: "问", system: "系统", user: "用户,带逗号", thinking: "想\n第二行", output: "答" },
  ]);
  assert.ok(csv.charCodeAt(0) === 0xfeff);
  const rows = parseCsv(csv);
  assert.equal(rows[0]?.user, "用户,带逗号");
  assert.match(rows[0]?.thinking ?? "", /第二行/);
  assert.equal(rows[0]?.output, "答");
});
