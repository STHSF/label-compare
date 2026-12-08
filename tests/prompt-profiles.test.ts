import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizePersisted } from "../src/lib/prompt/storage";
import { DEFAULT_PROFILE_NAME, defaultProfiles, defaultSettings, nextProfileName } from "../src/lib/prompt/types";

test("starts with one ds41-flash profile and an empty Authorization", () => {
  const [profile] = defaultProfiles();
  assert.equal(profile?.name, DEFAULT_PROFILE_NAME);
  assert.equal(profile?.settings.model, "ds41-flash");
  assert.equal(
    `${profile?.settings.baseUrl}${profile?.settings.path}`,
    "http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions",
  );
  const authorization = profile?.settings.headers.find((header) => header.key === "Authorization");
  assert.equal(authorization?.value, "");
});

test("names a new profile without colliding", () => {
  assert.equal(nextProfileName(defaultProfiles()), "新模型");
  assert.equal(nextProfileName([{ id: "a", name: "新模型", settings: defaultSettings() }]), "新模型 2");
});

test("migrates a single working config into the active profile", () => {
  const settings = defaultSettings();
  settings.model = "other-model";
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
  assert.equal(state?.profiles[0]?.settings.model, "other-model");
  assert.equal(state?.activeProfileId, state?.profiles[0]?.id);
});

test("keeps named profiles and selects the matching working config", () => {
  const current = defaultSettings();
  current.temperature = "0.2";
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
  assert.equal(state?.profiles[0]?.settings.headers.find((header) => header.key === "biz")?.value.includes("batch_run"), true);
});
