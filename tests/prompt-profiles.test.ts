import assert from "node:assert/strict";
import { test } from "node:test";

import { buildChatBody } from "../src/lib/prompt/request";
import { normalizePersisted } from "../src/lib/prompt/storage";
import { DEFAULT_CHAT_URL, DEFAULT_PROFILE_NAME, defaultProfiles, defaultSettings, nextProfileName } from "../src/lib/prompt/types";

function configOf(settings: { configJson: string } | undefined): Record<string, unknown> {
  return JSON.parse(settings?.configJson ?? "{}") as Record<string, unknown>;
}

test("starts with one ds41-flash profile and an empty Authorization", () => {
  const [profile] = defaultProfiles();
  assert.equal(profile?.name, DEFAULT_PROFILE_NAME);
  assert.equal(configOf(profile?.settings).model, "ds41-flash");
  assert.equal(profile?.settings.url, DEFAULT_CHAT_URL);
  const headers = configOf(profile?.settings).headers as { Authorization?: string };
  assert.equal(headers.Authorization, "");
});

test("names a new profile without colliding", () => {
  assert.equal(nextProfileName(defaultProfiles()), "新模型");
  assert.equal(nextProfileName([{ id: "a", name: "新模型", settings: defaultSettings() }]), "新模型 2");
});

test("migrates a single working config into the active profile", () => {
  const settings = defaultSettings();
  const config = JSON.parse(settings.configJson) as Record<string, unknown>;
  config.model = "other-model";
  settings.configJson = JSON.stringify(config);
  const state = normalizePersisted({
    version: 2,
    settings,
    savedConfigs: [],
    draft: { system: "s", user: "u", thinking: "", output: "", status: "idle", error: "" },
    rows: [],
    selectedId: null,
    fileName: null,
    concurrency: 1,
    stopOnError: true,
  });
  assert.equal(state?.version, 3);
  assert.equal(state?.profiles.length, 1);
  assert.equal(state?.profiles[0]?.name, "other-model");
  assert.equal(configOf(state?.profiles[0]?.settings).model, "other-model");
  assert.equal(state?.activeProfileId, state?.profiles[0]?.id);
});

test("keeps named profiles and selects the matching working config", () => {
  const current = defaultSettings();
  const config = JSON.parse(current.configJson) as Record<string, unknown>;
  config.temperature = 0.2;
  current.configJson = JSON.stringify(config, null, 2);
  const state = normalizePersisted({
    version: 2,
    settings: current,
    savedConfigs: [
      { id: "saved-1", name: "线上", settings: defaultSettings() },
      { id: "saved-2", name: "试验", settings: current },
    ],
    rows: [],
    concurrency: 1,
  });
  assert.equal(state?.profiles.length, 2);
  assert.equal(state?.activeProfileId, "saved-2");
  assert.equal(state?.profiles.find((profile) => profile.id === "saved-1")?.name, "线上");
});

test("reads version 3 profiles as stored", () => {
  const state = normalizePersisted({
    version: 3,
    profiles: defaultProfiles(),
    activeProfileId: defaultProfiles()[0]?.id,
    rows: [],
    concurrency: 1,
  });
  assert.equal(state?.profiles.length, 1);
  assert.equal(state?.activeProfileId, "profile-ds41-flash");
  const headers = configOf(state?.profiles[0]?.settings).headers as { biz?: string };
  assert.equal(headers.biz?.includes("batch_run"), true);
});

test("migrates a legacy profile into one url and one JSON object", () => {
  const state = normalizePersisted({
    version: 3,
    profiles: [
      {
        id: "p1",
        name: "旧",
        settings: {
          baseUrl: "http://10.184.131.15/youfu/ds_v41_flash_test/v1",
          path: "/chat/completions",
          model: "ds41-flash",
          temperature: "0.01",
          topP: "0.8",
          maxTokens: "64",
          maxTokensField: "max_completion_tokens",
          stream: false,
          streamKind: "string",
          enableThinking: true,
          chatTemplateKwargs: '{ "thinking": false, "reasoning_effort": "high" }',
          extrasJson: '{"frequency_penalty":0.1,"messages":[{"role":"user","content":"不要用"}],"temperature":9}',
          useProxy: true,
          headers: [
            { id: "h1", key: "Authorization", value: "", enabled: true },
            { id: "h2", key: "biz", value: '{"agent":"batch_run","plat":"postman","type":""}', enabled: true },
            { id: "h3", key: "Content-Type", value: "application/json", enabled: true },
            { id: "h4", key: "X-Off", value: "no", enabled: false },
          ],
        },
      },
    ],
    activeProfileId: "p1",
    rows: [],
    concurrency: 1,
  });
  const settings = state?.profiles[0]?.settings;
  assert.equal(settings?.url, DEFAULT_CHAT_URL);
  assert.equal(settings?.useProxy, true);
  const config = configOf(settings);
  const headers = config.headers as Record<string, string>;
  assert.equal(headers.Authorization, "");
  assert.equal(headers["X-Off"], undefined);
  assert.equal(headers.biz, '{"agent":"batch_run","plat":"postman","type":""}');
  assert.equal(config.model, "ds41-flash");
  assert.equal(config.temperature, 9);
  assert.equal(config.top_p, 0.8);
  assert.equal(config.max_completion_tokens, 64);
  assert.equal(config.stream, "False");
  assert.equal(config.enable_thinking, true);
  assert.deepEqual(config.chat_template_kwargs, { thinking: false, reasoning_effort: "high" });
  assert.equal(config.frequency_penalty, 0.1);
  assert.equal(config.messages, undefined);
  assert.ok(settings);
  const body = buildChatBody(settings, "系统", "你好", { stagePair: true });
  assert.deepEqual(body.messages, [
    { role: "system", content: "系统" },
    { role: "user", content: "你好" },
  ]);
  assert.equal(body.temperature, 9);
});
