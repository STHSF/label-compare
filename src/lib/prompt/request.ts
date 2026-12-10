import { formatHttpError, readCompletion, type CompletionView } from "./parseResponse";
import type { Settings } from "./types";

/** Join a legacy base URL and path. An absolute http(s) path is used as-is. */
export function joinEndpoint(baseUrl: string, path: string): string {
  const target = path.trim();
  if (/^https?:\/\//i.test(target)) return target;
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (!base) throw new Error("请填写 Chat Completions 地址");
  if (!/^https?:\/\//i.test(base)) throw new Error("Chat Completions 地址需要以 http:// 或 https:// 开头");
  const suffix = target ? (target.startsWith("/") ? target : `/${target}`) : "/chat/completions";
  return base + suffix;
}

export function resolveEndpoint(url: string): string {
  const target = url.trim();
  if (!target) throw new Error("请填写 Chat Completions 地址");
  if (!/^https?:\/\//i.test(target)) throw new Error("Chat Completions 地址需要以 http:// 或 https:// 开头");
  return target;
}

/** True only for boolean true or a string whose trimmed text is "true" (any case). The string "False" is not streaming. */
export function isStreaming(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return false;
}

export function parseModelConfig(raw: string): Record<string, unknown> {
  const text = raw.trim();
  if (!text) throw new Error("配置 JSON 无法解析");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("配置 JSON 无法解析");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("配置 JSON 必须是对象");
  }
  return parsed as Record<string, unknown>;
}

export function modelName(settings: Settings): string {
  try {
    const model = parseModelConfig(settings.configJson).model;
    return typeof model === "string" ? model.trim() : "";
  } catch {
    return "";
  }
}

function headerText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") return JSON.stringify(value);
  return null;
}

export function headersFromConfig(config: Record<string, unknown>): Record<string, string> {
  const source = config.headers;
  const record: Record<string, string> = {};
  if (source && typeof source === "object" && !Array.isArray(source)) {
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
      const name = key.trim();
      if (!name) continue;
      const text = headerText(value);
      if (text == null) continue;
      if (name.toLowerCase() === "authorization" && (text.trim() === "" || /^bearer\s*$/i.test(text.trim()))) continue;
      record[name] = text;
    }
  }
  const hasContentType = Object.keys(record).some((key) => key.toLowerCase() === "content-type");
  if (!hasContentType) record["Content-Type"] = "application/json";
  return record;
}

export function headersFromSettings(settings: Settings): Record<string, string> {
  return headersFromConfig(parseModelConfig(settings.configJson));
}

/** Planning or summary re-call: that stage's system prompt, then only this turn's user prompt. */
export function stageMessages(systemPrompt: string, userPrompt: string): Array<{ role: "system" | "user"; content: string }> {
  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];
}

export const SAMPLE_SYSTEM_PROMPT = "<修改后的系统提示词>";
export const SAMPLE_USER_PROMPT = "<修改后的用户提示词>";

export type MessagesSampleInput = {
  planSystem: string;
  planTurns: { key: string; prompt: string }[];
  summarySystem: string;
  summaryPrompt: string;
};

export type MessagesSampleBlock = {
  label: string;
  messages: Array<{ role: "system" | "user"; content: string }>;
};

function sampleText(text: string, placeholder: string): string {
  return text.length ? text : placeholder;
}

/** Read-only preview. Empty prompts stay as placeholders and are not what a call sends. */
export function messagesSampleBlocks(input: MessagesSampleInput): MessagesSampleBlock[] {
  const turns = input.planTurns.length ? input.planTurns : [{ key: "turn1", prompt: "" }];
  const plan = turns.map((turn) => ({
    label: `规划 · ${turn.key}`,
    messages: stageMessages(sampleText(input.planSystem, SAMPLE_SYSTEM_PROMPT), sampleText(turn.prompt, SAMPLE_USER_PROMPT)),
  }));
  return [
    ...plan,
    {
      label: "总结",
      messages: stageMessages(
        sampleText(input.summarySystem, SAMPLE_SYSTEM_PROMPT),
        sampleText(input.summaryPrompt, SAMPLE_USER_PROMPT),
      ),
    },
  ];
}

export function buildChatBody(
  settings: Settings,
  system: string,
  user: string,
  options?: { stagePair?: boolean },
): Record<string, unknown> {
  const config = parseModelConfig(settings.configJson);
  const model = typeof config.model === "string" ? config.model.trim() : "";
  if (!model) throw new Error("请在 JSON 里填写 model");
  const messages: Array<{ role: string; content: string }> = options?.stagePair
    ? stageMessages(system, user)
    : [];
  if (!options?.stagePair) {
    if (system.trim()) messages.push({ role: "system", content: system });
    messages.push({ role: "user", content: user });
  }
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (key === "headers" || key === "messages") continue;
    body[key] = value;
  }
  body.model = model;
  body.messages = messages;
  return body;
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export function explainNetworkError(error: unknown, useProxy: boolean): string {
  const message = error instanceof Error ? error.message : String(error);
  if (useProxy) {
    return `无法连接本地开发代理（/api/proxy）。请用 npm run dev 启动，而不是静态页面。\n${message}`;
  }
  return `浏览器未能完成请求。静态页面只能直接调用已允许跨域（CORS）的接口。若接口没有打开 CORS，请改用 npm run dev，并在模型配置里勾选「通过本地代理调用」。\n${message}`;
}

export async function executeChat(options: {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  useProxy: boolean;
  signal?: AbortSignal;
  onUpdate: (view: CompletionView) => void;
}): Promise<CompletionView> {
  const stream = isStreaming(options.body.stream);
  let response: Response;
  try {
    response = await fetch(options.useProxy ? "/api/proxy" : options.url, {
      method: "POST",
      headers: options.useProxy
        ? { "Content-Type": "application/json" }
        : options.headers,
      body: JSON.stringify(
        options.useProxy
          ? { url: options.url, headers: options.headers, body: options.body }
          : options.body,
      ),
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(explainNetworkError(error, options.useProxy));
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(formatHttpError(response.status, text));
  }
  return readCompletion(response, stream, options.onUpdate);
}
