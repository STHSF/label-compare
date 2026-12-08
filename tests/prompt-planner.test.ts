import assert from "node:assert/strict";
import { test } from "node:test";

import { RECORD_FIELDS, classifyRecord, endpointCandidates, parsePlannerJsonl, redactAuthorization, templateJsonl } from "../src/lib/prompt/planner";
import { buildChatBody, headersToRecord, resolveEndpoint } from "../src/lib/prompt/request";

const sample = {
  success: true,
  message: "success",
  status: 200,
  data: [
    {
      code: "planner-label",
      name: "规划模型",
      desc: "ds-v4-flash模型：http://10.181.64.4/deepseek_v4_flash_plan/v1/chat/completions\n线上使用的模型：http://10.181.64.4/planner/v1/chat/completions",
      version: 1,
      sysPrompt: "你是规划模块",
      userPrompt: "##用户问题:\nXXXX",
      isUse: false,
      lastNode: null,
      modelUrl: "http://10.181.64.4/label/v1/chat/completions",
      modelParams: {
        model: "deepseek-v4-flash",
        provider: "qwen-provider",
        temperature: 0.01,
        maxTokens: 4096,
        clientType: "stream",
        chat_template_kwargs: { enable_thinking: false },
        headers: { Authorization: "Bearer <REDACTED>" },
      },
      testUrl: null,
      relatedCorpus: null,
      category: null,
      createDate: "2026-08-20 17:09:42",
      updateDate: "2026-11-19 12:44:10",
    },
    {
      code: "summary-label",
      name: "总结模型",
      desc: "",
      sysPrompt: "你负责总结",
      userPrompt: "请总结",
      modelUrl: "http://10.181.64.4/summary/v1/chat/completions",
      modelParams: { model: "summary-model", headers: { Authorization: "Bearer example-token" } },
    },
  ],
};

test("reads one JSONL record and two JSONL records with the sample field names", () => {
  const one = JSON.stringify(sample.data[0]);
  const single = parsePlannerJsonl(one);
  assert.equal(single.records.length, 1);
  assert.equal(single.records[0]?.section, "plan");
  for (const field of RECORD_FIELDS) {
    assert.equal(Object.prototype.hasOwnProperty.call(single.records[0]?.fields, field), true, field);
  }
  const jsonl = `${JSON.stringify(sample.data[0])}\n${JSON.stringify(sample.data[1])}\n`;
  const parsed = parsePlannerJsonl(jsonl);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0]?.section, "plan");
  assert.equal(parsed.records[1]?.section, "summary");
  assert.equal(parsed.records[0]?.fields.code, "planner-label");
  assert.equal(parsed.records[0]?.fields.relatedCorpus, null);
  assert.equal(parsed.records[0]?.sysPrompt, "你是规划模块");
  assert.equal(parsed.records[0]?.turns[0]?.prompt, "##用户问题:\nXXXX");
  assert.equal(parsed.authStripped, true);
  const stored = JSON.stringify(parsed);
  assert.equal(stored.includes("<REDACTED>"), false);
  assert.equal(stored.includes("example-token"), false);
});

test("template JSONL uses the sample fields and an empty Authorization", () => {
  const lines = templateJsonl().trim().split("\n");
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
  assert.deepEqual(Object.keys(first), [...RECORD_FIELDS]);
  assert.equal((first.modelParams as { headers: { Authorization: string } }).headers.Authorization, "");
  assert.equal(templateJsonl().includes("Bearer"), false);
  const parsed = parsePlannerJsonl(templateJsonl());
  assert.equal(parsed.records[0]?.section, "plan");
  assert.equal(parsed.records[1]?.section, "summary");
});

test("seeds endpoint profiles from modelUrl and desc, with empty Authorization", () => {
  const parsed = parsePlannerJsonl(`${JSON.stringify(sample.data[0])}\n${JSON.stringify(sample.data[1])}\n`);
  const urls = parsed.profiles.map((profile) => resolveEndpoint(profile.settings.baseUrl, profile.settings.path));
  assert.ok(urls.includes("http://10.181.64.4/label/v1/chat/completions"));
  assert.ok(urls.includes("http://10.181.64.4/deepseek_v4_flash_plan/v1/chat/completions"));
  assert.ok(urls.includes("http://10.181.64.4/planner/v1/chat/completions"));
  assert.ok(urls.includes("http://10.181.64.4/summary/v1/chat/completions"));
  const primary = parsed.profiles[0];
  assert.equal(primary?.name, "主接口");
  assert.equal(primary?.settings.model, "deepseek-v4-flash");
  assert.equal(primary?.settings.temperature, "0.01");
  assert.equal(primary?.settings.maxTokens, "4096");
  assert.equal(primary?.settings.stream, true);
  const headers = headersToRecord(primary?.settings.headers ?? []);
  assert.equal(headers.Authorization, undefined);
  const body = buildChatBody(primary!.settings, "你是规划模块", "问题");
  assert.equal(JSON.stringify(body).includes("Bearer"), false);
  assert.equal((body.messages as { role: string }[])[0]?.role, "system");
});

test("classifies names and does not treat a blank desc url list as endpoints", () => {
  assert.equal(classifyRecord({ name: "规划模型", code: "planner-label" }), "plan");
  assert.equal(classifyRecord({ name: "总结模型", code: "summary-label" }), "summary");
  assert.deepEqual(endpointCandidates({ desc: "没有地址", modelUrl: "", testUrl: null }), []);
});

test("redacts nested authorization without touching prompt text", () => {
  const redacted = redactAuthorization({
    headers: { Authorization: "Bearer secret" },
    sysPrompt: "不要输出 Bearer 这个词",
  });
  assert.equal(redacted.stripped, true);
  assert.equal((redacted.value as { headers: { Authorization: string } }).headers.Authorization, "");
  assert.equal((redacted.value as { sysPrompt: string }).sysPrompt, "不要输出 Bearer 这个词");
});
