export type HeaderRow = {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
};

export type MaxTokensField = "max_tokens" | "max_completion_tokens";

/** `string` sends "True" / "False". `boolean` sends true / false. */
export type StreamKind = "string" | "boolean";

export type Settings = {
  baseUrl: string;
  path: string;
  model: string;
  temperature: string;
  topP: string;
  maxTokens: string;
  maxTokensField: MaxTokensField;
  /** Whether the call should stream. Combined with streamKind. */
  stream: boolean;
  streamKind: StreamKind;
  enableThinking: boolean;
  /** JSON object sent as chat_template_kwargs. Empty omits the field. */
  chatTemplateKwargs: string;
  extrasJson: string;
  useProxy: boolean;
  headers: HeaderRow[];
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

export type SavedConfig = {
  id: string;
  name: string;
  settings: Settings;
};

export const NO_THINKING_NOTE =
  "这次响应没有单独的思考内容。已检查 reasoning_content、reasoning、thinking、reasoning_details，以及正文中的 <think> 标签。";

export const DEFAULT_BIZ_HEADER = '{"agent":"batch_run","plat":"postman","type":""}';

export const DEFAULT_CHAT_TEMPLATE_KWARGS = `{
  "thinking": false,
  "reasoning_effort": "high"
}`;

export function defaultSettings(): Settings {
  return {
    baseUrl: "http://10.184.131.15/youfu/ds_v41_flash_test/v1",
    path: "/chat/completions",
    model: "ds41-flash",
    temperature: "0.01",
    topP: "",
    maxTokens: "",
    maxTokensField: "max_tokens",
    stream: false,
    streamKind: "string",
    enableThinking: true,
    chatTemplateKwargs: DEFAULT_CHAT_TEMPLATE_KWARGS,
    extrasJson: "",
    useProxy: false,
    headers: [
      { id: "h-authorization", key: "Authorization", value: "", enabled: true },
      { id: "h-biz", key: "biz", value: DEFAULT_BIZ_HEADER, enabled: true },
      { id: "h-content-type", key: "Content-Type", value: "application/json", enabled: true },
    ],
  };
}

export function emptyDraft(): Draft {
  return { system: "", user: "", thinking: "", output: "", status: "idle", error: "" };
}
