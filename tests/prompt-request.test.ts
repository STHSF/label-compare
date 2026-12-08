import assert from "node:assert/strict";
import { test } from "node:test";
import { buildChatBody, executeChat, headersToRecord, isStreaming, resolveEndpoint } from "../src/lib/prompt/request";
import { defaultSettings, type Settings } from "../src/lib/prompt/types";

function settings(patch: Partial<Settings> = {}): Settings {
  return { ...defaultSettings(), model: "demo", ...patch };
}

test("joins base url and path, and accepts a full url", () => {
  assert.equal(resolveEndpoint("https://api.openai.com/v1/", "/chat/completions"), "https://api.openai.com/v1/chat/completions");
  assert.equal(resolveEndpoint("http://127.0.0.1:11434/v1", "chat/completions"), "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(
    resolveEndpoint("", "https://example.test/v1/chat/completions"),
    "https://example.test/v1/chat/completions",
  );
  assert.throws(() => resolveEndpoint("", "/chat/completions"), /Base URL/);
});

test("default settings reproduce the reference call, without an Authorization token", () => {
  const preset = defaultSettings();
  assert.equal(
    resolveEndpoint(preset.baseUrl, preset.path),
    "http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions",
  );
  assert.deepEqual(buildChatBody(preset, "", "你好"), {
    model: "ds41-flash",
    messages: [{ role: "user", content: "你好" }],
    enable_thinking: true,
    temperature: 0.01,
    stream: "False",
    chat_template_kwargs: { thinking: false, reasoning_effort: "high" },
  });
  const headers = headersToRecord(preset.headers);
  assert.equal("Authorization" in headers, false);
  assert.equal(headers.biz, '{"agent":"batch_run","plat":"postman","type":""}');
  assert.equal(headers["Content-Type"], "application/json");
  assert.equal(preset.headers.find((header) => header.key === "Authorization")?.value, "");
});

test("string stream False is off, and form fields win over extras", () => {
  assert.equal(isStreaming("False"), false);
  assert.equal(isStreaming("True"), true);
  assert.equal(isStreaming(false), false);
  const body = buildChatBody(
    settings({
      temperature: "0",
      topP: "",
      maxTokens: "128",
      maxTokensField: "max_completion_tokens",
      stream: true,
      streamKind: "boolean",
      enableThinking: false,
      chatTemplateKwargs: '{"thinking": false}',
      extrasJson:
        '{"temperature":0.2,"enable_thinking":true,"model":"nope","messages":[],"stream":"False","chat_template_kwargs":{"thinking":true}}',
    }),
    "系统",
    "用户",
  );
  assert.equal(body.model, "demo");
  assert.equal(body.stream, true);
  assert.equal(body.temperature, 0.2);
  assert.equal(body.max_completion_tokens, 128);
  assert.equal(body.enable_thinking, false);
  assert.deepEqual(body.chat_template_kwargs, { thinking: false });
  assert.deepEqual(body.messages, [
    { role: "system", content: "系统" },
    { role: "user", content: "用户" },
  ]);
});

test("omits empty sampling fields and an empty system message", () => {
  const body = buildChatBody(settings({ temperature: "", topP: "0.9", maxTokens: "" }), "  ", "你好");
  assert.equal("temperature" in body, false);
  assert.equal(body.top_p, 0.9);
  assert.equal("max_tokens" in body, false);
  assert.deepEqual(body.messages, [{ role: "user", content: "你好" }]);
});

test("rejects a bad extras payload and a non-integer length", () => {
  assert.throws(() => buildChatBody(settings({ extrasJson: "[]" }), "", "hi"), /对象/);
  assert.throws(() => buildChatBody(settings({ maxTokens: "1.5" }), "", "hi"), /正整数/);
  assert.throws(() => buildChatBody(settings({ model: "  " }), "", "hi"), /模型名/);
});

test("skips an empty bearer token and keeps biz as a raw string", () => {
  const headers = headersToRecord([
    { id: "1", key: "Authorization", value: "", enabled: true },
    { id: "2", key: "Authorization", value: "Bearer ", enabled: true },
    { id: "4", key: "biz", value: '{"agent":"batch_run","plat":"postman","type":""}', enabled: true },
    { id: "3", key: "X-Off", value: "no", enabled: false },
  ]);
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers.biz, '{"agent":"batch_run","plat":"postman","type":""}');
  assert.equal(headers["X-Off"], undefined);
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
