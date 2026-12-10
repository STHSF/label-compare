import assert from "node:assert/strict";
import { test } from "node:test";

import { diffPieces } from "../src/lib/prompt/diff";
import { classifyRecord, endpointCandidates, formatTaskTitle, groupImportedRecords, normalizeWorkspace, parsePlannerJsonl, redactAuthorization, templateJsonl } from "../src/lib/prompt/planner";
import { buildChatBody, headersFromSettings, resolveEndpoint, stageMessages } from "../src/lib/prompt/request";
import { defaultSettings } from "../src/lib/prompt/types";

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

const example = [
  JSON.stringify({
    traceid: "demo-1",
    plan: {
      system_program: "## 规划系统提示词",
      turn2: { user_program: "第二轮" },
      turn10: { user_program: "第十轮" },
      turn1: { user_program: "第一轮" },
      note: "规划备注",
    },
    summary: {
      system_program: "## 总结系统提示词",
      turn1: "总结可以是字符串",
    },
    modelUrl: "http://10.181.64.4/label/v1/chat/completions",
    modelParams: { model: "deepseek-v4-flash", temperature: 0.01, headers: { Authorization: "Bearer <REDACTED>" } },
  }),
  JSON.stringify({
    traceid: "demo-2-future",
    plan: { system_prompt: "规划系统提示词（未来字段名）", turn1: { user_prompt: "用户提示词 turn1" } },
    summary: { system_prompt: "总结系统提示词（未来字段名）", turn1: { user_prompt: "总结用户提示词" } },
  }),
].join("\n");

test("splits each JSONL line into plan and summary turns", () => {
  const one = parsePlannerJsonl(example.split("\n")[0] ?? "");
  const plan = one.records.filter((record) => record.section === "plan");
  const summary = one.records.filter((record) => record.section === "summary");
  assert.equal(plan.length, 1);
  assert.equal(summary.length, 1);
  assert.equal(plan[0]?.traceid, "demo-1");
  assert.equal(plan[0]?.systemField, "system_program");
  assert.equal(plan[0]?.sysPrompt, "## 规划系统提示词");
  assert.deepEqual(
    plan[0]?.turns.map((turn) => turn.key),
    ["turn1", "turn2", "turn10"],
  );
  assert.equal(plan[0]?.turns[2]?.prompt, "第十轮");
  assert.equal(plan[0]?.fields.note, "规划备注");
  assert.equal(plan[0]?.fields.traceid, "demo-1");
  assert.equal(summary[0]?.turns[0]?.prompt, "总结可以是字符串");
  assert.equal(one.authStripped, true);
  assert.equal(JSON.stringify(one).includes("<REDACTED>"), false);

  const both = parsePlannerJsonl(example);
  const future = both.records.find((record) => record.traceid === "demo-2-future" && record.section === "plan");
  assert.equal(future?.systemField, "system_prompt");
  assert.equal(future?.turns[0]?.prompt, "用户提示词 turn1");
});

test("template JSONL uses plan/summary turns and no Authorization secret", () => {
  assert.equal(templateJsonl().includes("Bearer"), false);
  const parsed = parsePlannerJsonl(templateJsonl());
  const plan = parsed.records.find((record) => record.traceid === "demo-1" && record.section === "plan");
  const summary = parsed.records.find((record) => record.traceid === "demo-1" && record.section === "summary");
  assert.equal(plan?.turns.length, 2);
  assert.equal(plan?.turns[0]?.key, "turn1");
  assert.equal(plan?.turns[0]?.originalThinking, "原始思考：先确认用户问题和可用工具。");
  assert.equal(plan?.turns[0]?.originalOutput, "原始规划：ActionList 示例。");
  assert.equal(plan?.turns[0]?.thinking, "");
  assert.equal(plan?.turns[0]?.output, "");
  assert.equal(plan?.turns[1]?.key, "turn2");
  assert.equal(plan?.turns[1]?.originalThinking, "原始思考：上一轮结果已经够用。");
  assert.equal(summary?.turns[0]?.originalThinking, "原始思考：整理规划结果。");
  assert.equal(summary?.turns[0]?.originalOutput, "原始总结回答。");
  assert.equal(summary?.systemField, "system_program");
  const future = parsed.records.find((record) => record.traceid === "demo-2-future" && record.section === "summary");
  assert.equal(future?.systemField, "system_prompt");
  assert.equal(future?.turns[0]?.prompt, "总结用户提示词");
});

test("old flat rows still import as one planning turn", () => {
  const parsed = parsePlannerJsonl(`${JSON.stringify(sample.data[0])}\n`);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0]?.section, "plan");
  assert.equal(parsed.records[0]?.sysPrompt, "你是规划模块");
  assert.equal(parsed.records[0]?.turns[0]?.prompt, "##用户问题:\nXXXX");
  assert.equal(JSON.stringify(parsed).includes("<REDACTED>"), false);
});

test("seeds endpoint profiles from modelUrl and desc, with empty Authorization", () => {
  const parsed = parsePlannerJsonl(`${JSON.stringify(sample.data[0])}\n`);
  const urls = parsed.profiles.map((profile) => resolveEndpoint(profile.settings.url));
  assert.ok(urls.includes("http://10.181.64.4/label/v1/chat/completions"));
  assert.ok(urls.includes("http://10.181.64.4/deepseek_v4_flash_plan/v1/chat/completions"));
  assert.ok(urls.includes("http://10.181.64.4/planner/v1/chat/completions"));
  const primary = parsed.profiles[0];
  assert.equal(primary?.name, "主接口");
  assert.equal(JSON.parse(primary?.settings.configJson ?? "{}").model, "deepseek-v4-flash");
  const headers = headersFromSettings(primary!.settings);
  assert.equal(headers.Authorization, undefined);
  const body = buildChatBody(primary!.settings, "你是规划模块", "问题");
  assert.equal(JSON.stringify(body).includes("Bearer"), false);
});

test("a plan turn call is that stage system prompt plus only that turn's user prompt", () => {
  const parsed = parsePlannerJsonl(example);
  const plan = parsed.records.find((record) => record.traceid === "demo-1" && record.section === "plan");
  const summary = parsed.records.find((record) => record.traceid === "demo-1" && record.section === "summary");
  assert.ok(plan && summary);
  assert.deepEqual(stageMessages(plan.sysPrompt, plan.turns[1]?.prompt ?? ""), [
    { role: "system", content: "## 规划系统提示词" },
    { role: "user", content: "第二轮" },
  ]);
  assert.deepEqual(stageMessages(summary.sysPrompt, summary.turns[0]?.prompt ?? ""), [
    { role: "system", content: "## 总结系统提示词" },
    { role: "user", content: "总结可以是字符串" },
  ]);
  const settings = defaultSettings();
  const config = JSON.parse(settings.configJson) as Record<string, unknown>;
  config.messages = [{ role: "user", content: "不要用这条" }];
  settings.configJson = JSON.stringify(config);
  const body = buildChatBody(settings, plan.sysPrompt, plan.turns[0]?.prompt ?? "", { stagePair: true });
  assert.deepEqual(body.messages, stageMessages(plan.sysPrompt, plan.turns[0]?.prompt ?? ""));
});

test("summary is a flat system prompt, user prompt, and output", () => {
  const parsed = parsePlannerJsonl(
    JSON.stringify({
      trace_id: "t-1",
      question: "评价开盘",
      time: "2026-11-03 09:26:27",
      plan: {
        system_program: "规划系统",
        turn1: { user_program: "规划一轮", output: "规划输出一" },
        turn2: { user_program: "规划二轮", output: "规划输出二" },
      },
      summary: {
        system_program: "总结系统",
        user_program: "总结用户",
        output: "总结原文",
        turn1: { user_program: "不应排在前面" },
      },
    }),
  );
  const plan = parsed.records.find((record) => record.section === "plan");
  const summary = parsed.records.find((record) => record.section === "summary");
  assert.equal(plan?.traceid, "t-1");
  assert.equal(plan?.fields.question, "评价开盘");
  assert.equal(plan?.fields.time, "2026-11-03 09:26:27");
  assert.deepEqual(
    plan?.turns.map((turn) => turn.key),
    ["turn1", "turn2"],
  );
  assert.equal(plan?.turns[0]?.originalOutput, "规划输出一");
  assert.equal(summary?.turns[0]?.key, "user");
  assert.equal(summary?.turns[0]?.prompt, "总结用户");
  assert.equal(summary?.turns[0]?.originalOutput, "总结原文");
  assert.equal(summary?.turns[1]?.prompt, "不应排在前面");
  assert.deepEqual(stageMessages(summary?.sysPrompt ?? "", summary?.turns[0]?.prompt ?? ""), [
    { role: "system", content: "总结系统" },
    { role: "user", content: "总结用户" },
  ]);
  assert.deepEqual(stageMessages(plan?.sysPrompt ?? "", plan?.turns[1]?.prompt ?? ""), [
    { role: "system", content: "规划系统" },
    { role: "user", content: "规划二轮" },
  ]);
});

test("groups each JSONL line so one list row owns that line's plan and summary", () => {
  const parsed = parsePlannerJsonl(
    [
      JSON.stringify({ trace_id: "a", question: "问题甲", plan: { system_program: "甲规划", turn1: { user_program: "甲1" } }, summary: { system_program: "甲总结", user_program: "甲用户", output: "甲输出" } }),
      JSON.stringify({ traceid: "b", question: "问题乙", plan: { system_program: "乙规划", turn1: { user_program: "乙1" } }, summary: { system_program: "乙总结", user_program: "乙用户", output: "乙输出" } }),
    ].join("\n"),
  );
  const groups = groupImportedRecords(
    parsed.records.filter((record) => record.section === "plan"),
    parsed.records.filter((record) => record.section === "summary"),
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.traceid, "a");
  assert.equal(groups[0]?.question, "问题甲");
  assert.equal(groups[0]?.plan?.lineId, groups[0]?.summary?.lineId);
  assert.equal(groups[1]?.traceid, "b");
  assert.equal(groups[1]?.question, "问题乙");
  assert.notEqual(groups[0]?.lineId, groups[1]?.lineId);
});

test("keeps each import as its own task and folds older cards into one task", () => {
  const first = parsePlannerJsonl(
    JSON.stringify({ trace_id: "a", question: "问题甲", plan: { system_program: "甲", turn1: { user_program: "甲1" } }, summary: { system_program: "甲总结", user_program: "甲用户" } }),
  );
  const second = parsePlannerJsonl(
    JSON.stringify({ trace_id: "b", question: "问题乙", plan: { system_program: "乙", turn1: { user_program: "乙1" } }, summary: { system_program: "乙总结", user_program: "乙用户" } }),
  );
  const legacy = normalizeWorkspace({
    plan: first.records.filter((record) => record.section === "plan"),
    summary: first.records.filter((record) => record.section === "summary"),
  });
  assert.equal(legacy.tasks.length, 1);
  assert.equal(legacy.tasks[0]?.title, "任务 1");
  assert.ok(legacy.plan.every((card) => card.taskId === legacy.tasks[0]?.id));
  assert.ok(legacy.summary.every((card) => card.taskId === legacy.tasks[0]?.id));

  const stamp = (records: typeof second.records, taskId: string) => records.map((card) => ({ ...card, taskId }));
  const workspace = normalizeWorkspace({
    plan: [...stamp(first.records.filter((record) => record.section === "plan"), "t1"), ...stamp(second.records.filter((record) => record.section === "plan"), "t2")],
    summary: [...stamp(first.records.filter((record) => record.section === "summary"), "t1"), ...stamp(second.records.filter((record) => record.section === "summary"), "t2")],
    tasks: [
      { id: "t1", title: "任务 1", fileName: "a.jsonl", createdAt: "2026-12-08T04:00:00.000Z" },
      { id: "t2", title: "任务 2", fileName: "", createdAt: "2026-12-08T05:00:00.000Z" },
    ],
  });
  assert.deepEqual(workspace.tasks.map((task) => task.title), ["任务 1", "任务 2"]);
  const groups = groupImportedRecords(workspace.plan, workspace.summary);
  assert.deepEqual(groups.map((group) => group.taskId), ["t1", "t2"]);
});

test("highlights added, removed, and changed system prompt text", () => {
  const pieces = diffPieces("你是规划助手，回答要简短。", "你是总结助手，回答要详细。");
  const left = pieces.filter((piece) => piece.type !== "add").map((piece) => `${piece.type}:${piece.text}`).join("|");
  const right = pieces.filter((piece) => piece.type !== "del").map((piece) => `${piece.type}:${piece.text}`).join("|");
  assert.match(left, /del:规划/);
  assert.match(left, /del:简短/);
  assert.match(right, /add:总结/);
  assert.match(right, /add:详细/);
  assert.equal(diffPieces("同一句", "同一句").map((piece) => piece.type).join(), "same");
});

test("names a new task with the Shanghai time", () => {
  assert.equal(formatTaskTitle(new Date("2026-12-08T12:30:00.000Z")), "任务 12-08 20:30");
  assert.equal(formatTaskTitle(new Date("2026-12-08T12:30:05.000Z"), ["任务 12-08 20:30"]), "任务 12-08 20:30:05");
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
