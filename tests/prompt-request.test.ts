import assert from "node:assert/strict";
import { test } from "node:test";
import { buildChatBody, executeChat, headersFromSettings, isStreaming, joinEndpoint, messagesSampleBlocks, resolveEndpoint, stageMessages } from "../src/lib/prompt/request";
import { defaultSettings, type Settings } from "../src/lib/prompt/types";

function settings(config: Record<string, unknown>, patch: Partial<Settings> = {}): Settings {
  return { ...defaultSettings(), ...patch, configJson: JSON.stringify(config) };
}

test("joins a legacy base url and path, and accepts a full url", () => {
  assert.equal(joinEndpoint("https://api.openai.com/v1/", "/chat/completions"), "https://api.openai.com/v1/chat/completions");
  assert.equal(joinEndpoint("http://127.0.0.1:11434/v1", "chat/completions"), "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(joinEndpoint("", "https://example.test/v1/chat/completions"), "https://example.test/v1/chat/completions");
  assert.throws(() => joinEndpoint("", "/chat/completions"), /Chat Completions 地址/);
  assert.equal(
    resolveEndpoint("http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions"),
    "http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions",
  );
  assert.throws(() => resolveEndpoint("not-a-url"), /http/);
});

test("default settings reproduce the reference call, without an Authorization token", () => {
  const preset = defaultSettings();
  assert.equal(resolveEndpoint(preset.url), "http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions");
  assert.deepEqual(buildChatBody(preset, "", "你好"), {
    model: "ds41-flash",
    messages: [{ role: "user", content: "你好" }],
    enable_thinking: true,
    temperature: 0.01,
    stream: "False",
    chat_template_kwargs: { thinking: false, reasoning_effort: "high" },
  });
  const headers = headersFromSettings(preset);
  assert.equal("Authorization" in headers, false);
  assert.equal(headers.biz, '{"agent":"batch_run","plat":"postman","type":""}');
  assert.equal(headers["Content-Type"], "application/json");
  const stored = JSON.parse(preset.configJson) as { headers: { Authorization: string } };
  assert.equal(stored.headers.Authorization, "");
});

test("hyperparameters come from JSON, and messages do not", () => {
  assert.equal(isStreaming("False"), false);
  assert.equal(isStreaming("True"), true);
  assert.equal(isStreaming(false), false);
  const body = buildChatBody(
    settings({
      model: "demo",
      temperature: 0,
      max_completion_tokens: 128,
      stream: true,
      enable_thinking: false,
      chat_template_kwargs: { thinking: false },
      messages: [{ role: "user", content: "不要用这条" }],
    }),
    "系统",
    "用户",
  );
  assert.equal(body.model, "demo");
  assert.equal(body.stream, true);
  assert.equal(body.temperature, 0);
  assert.equal(body.max_completion_tokens, 128);
  assert.equal(body.enable_thinking, false);
  assert.deepEqual(body.chat_template_kwargs, { thinking: false });
  assert.deepEqual(body.messages, [
    { role: "system", content: "系统" },
    { role: "user", content: "用户" },
  ]);
});

test("messages sample shows edited prompts and placeholders for empty ones", () => {
  const blocks = messagesSampleBlocks({
    planSystem: "规划系统",
    planTurns: [
      { key: "turn1", prompt: "第一轮" },
      { key: "turn2", prompt: "第二轮" },
    ],
    summarySystem: "",
    summaryPrompt: "总结用户",
  });
  assert.deepEqual(blocks[0], { label: "规划 · turn1", messages: stageMessages("规划系统", "第一轮") });
  assert.deepEqual(blocks[1], { label: "规划 · turn2", messages: stageMessages("规划系统", "第二轮") });
  assert.deepEqual(blocks[2], { label: "总结", messages: stageMessages("<修改后的系统提示词>", "总结用户") });
});

test("a drawer probe sends only the short user message", () => {
  const body = buildChatBody(
    settings({
      model: "demo",
      stream: "False",
      temperature: 0.01,
      messages: [{ role: "system", content: "不要用" }],
    }),
    "",
    "你好",
  );
  assert.deepEqual(body.messages, [{ role: "user", content: "你好" }]);
  assert.equal(body.temperature, 0.01);
  assert.equal(body.stream, "False");
  assert.equal("headers" in body, false);
});

test("omits keys that are not in the JSON, and an empty system message", () => {
  const body = buildChatBody(settings({ model: "demo", top_p: 0.9, stream: "False" }), "  ", "你好");
  assert.equal("temperature" in body, false);
  assert.equal(body.top_p, 0.9);
  assert.equal("max_tokens" in body, false);
  assert.equal(body.stream, "False");
  assert.deepEqual(body.messages, [{ role: "user", content: "你好" }]);
});

test("rejects JSON that cannot be parsed and a missing model", () => {
  assert.throws(() => buildChatBody({ ...defaultSettings(), configJson: "[]" }, "", "hi"), /对象/);
  assert.throws(() => buildChatBody({ ...defaultSettings(), configJson: "{" }, "", "hi"), /无法解析/);
  assert.throws(() => buildChatBody(settings({ model: "  " }), "", "hi"), /model/);
});

test("skips an empty bearer token and keeps biz as a raw string", () => {
  const headers = headersFromSettings(
    settings({
      model: "demo",
      headers: {
        Authorization: "Bearer ",
        biz: '{"agent":"batch_run","plat":"postman","type":""}',
      },
    }),
  );
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers.biz, '{"agent":"batch_run","plat":"postman","type":""}');
  assert.equal(headers["Content-Type"], "application/json");
});

test("executeChat posts the chat body and parses JSON", async () => {
  const original = globalThis.fetch;
  let seenUrl = "";
  let seenBody = "";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(url);
    seenBody = String(init?.body ?? "");
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "回答", reasoning_content: "想过" } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const view = await executeChat({
      url: "https://example.test/v1/chat/completions",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: { model: "demo", messages: [{ role: "user", content: "hi" }], stream: false },
      useProxy: false,
      onUpdate: () => {},
    });
    assert.equal(seenUrl, "https://example.test/v1/chat/completions");
    assert.match(seenBody, /"model":"demo"/);
    assert.equal(view.output, "回答");
    assert.equal(view.thinking, "想过");
  } finally {
    globalThis.fetch = original;
  }
});

test("executeChat reports HTTP errors and explains a network failure", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: { message: "Incorrect API key" } }), {
      status: 401,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
  try {
    await assert.rejects(
      () =>
        executeChat({
          url: "https://example.test/v1/chat/completions",
          headers: {},
          body: { stream: false },
          useProxy: false,
          onUpdate: () => {},
        }),
      /HTTP 401：Incorrect API key/,
    );
  } finally {
    globalThis.fetch = original;
  }

  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  try {
    await assert.rejects(
      () =>
        executeChat({
          url: "https://example.test/v1/chat/completions",
          headers: {},
          body: { stream: false },
          useProxy: false,
          onUpdate: () => {},
        }),
      /CORS/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("proxy mode posts to the local route", async () => {
  const original = globalThis.fetch;
  let seenUrl = "";
  let payload: { url?: string; headers?: Record<string, string> } = {};
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(url);
    payload = JSON.parse(String(init?.body)) as typeof payload;
    return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    await executeChat({
      url: "http://127.0.0.1:11434/v1/chat/completions",
      headers: { Authorization: "Bearer local" },
      body: { model: "qwen", messages: [], stream: false },
      useProxy: true,
      onUpdate: () => {},
    });
    assert.equal(seenUrl, "/api/proxy");
    assert.equal(payload.url, "http://127.0.0.1:11434/v1/chat/completions");
    assert.equal(payload.headers?.Authorization, "Bearer local");
  } finally {
    globalThis.fetch = original;
  }
});
