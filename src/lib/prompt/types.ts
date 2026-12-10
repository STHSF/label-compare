/**
 * One model version.
 * `url` is the full Chat Completions address.
 * `configJson` is one object: `headers` are request headers, every other key is a body parameter.
 * `messages` in that JSON is ignored; calls build messages from the prompts.
 */
export type Settings = {
  url: string;
  configJson: string;
  useProxy: boolean;
};

export type RunStatus = "idle" | "running" | "ok" | "error" | "cancelled";

export type Draft = {
  system: string;
  user: string;
  thinking: string;
  output: string;
  status: RunStatus;
  error: string;
};

export type Row = Draft & {
  id: string;
  traceid: string;
  question: string;
};

export type ModelProfile = {
  id: string;
  name: string;
  settings: Settings;
};

export const DEFAULT_PROFILE_ID = "profile-ds41-flash";
export const DEFAULT_PROFILE_NAME = "ds41-flash";

export function defaultProfiles(): ModelProfile[] {
  return [{ id: DEFAULT_PROFILE_ID, name: DEFAULT_PROFILE_NAME, settings: defaultSettings() }];
}

export function nextProfileName(profiles: ModelProfile[]): string {
  const names = new Set(profiles.map((profile) => profile.name.trim()));
  if (!names.has("新模型")) return "新模型";
  let index = 2;
  while (names.has(`新模型 ${index}`)) index += 1;
  return `新模型 ${index}`;
}

export const NO_THINKING_NOTE =
  "这次响应没有单独的思考内容。已检查 reasoning_content、reasoning、thinking、reasoning_details，以及正文中的 <think> 标签。";

export const DEFAULT_BIZ_HEADER = '{"agent":"batch_run","plat":"postman","type":""}';

export const DEFAULT_CHAT_URL = "http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions";

/** Default headers plus body parameters. `headers` is not sent as a body field. */
export function defaultConfig(): Record<string, unknown> {
  return {
    headers: {
      Authorization: "",
      biz: DEFAULT_BIZ_HEADER,
      "Content-Type": "application/json",
    },
    model: "ds41-flash",
    enable_thinking: true,
    temperature: 0.01,
    stream: "False",
    chat_template_kwargs: {
      thinking: false,
      reasoning_effort: "high",
    },
  };
}

export function defaultSettings(): Settings {
  return {
    url: DEFAULT_CHAT_URL,
    configJson: JSON.stringify(defaultConfig(), null, 2),
    useProxy: false,
  };
}

export function emptyDraft(): Draft {
  return { system: "", user: "", thinking: "", output: "", status: "idle", error: "" };
}
