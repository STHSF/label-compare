import { formatHttpError, readCompletion, type CompletionView } from "./parseResponse";
import type { Settings } from "./types";

export function resolveEndpoint(baseUrl: string, path: string): string {
  const target = path.trim();
  if (/^https?:\/\//i.test(target)) return target;
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (!base) throw new Error("请填写 API Base URL，或以 http(s) 开头的完整 Chat Completions 地址");
  if (!/^https?:\/\//i.test(base)) throw new Error("API Base URL 需要以 http:// 或 https:// 开头");
  const suffix = target ? (target.startsWith("/") ? target : `/${target}`) : "/chat/completions";
  return base + suffix;
}

function optionalNumber(label: string, raw: string): number | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`${label}不是有效数字`);
  return value;
}

/** True only for boolean true or a string whose trimmed text is "true" (any case). The string "False" is not streaming. */
export function isStreaming(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return false;
}

export function streamBodyValue(settings: Settings): boolean | string {
  if (settings.streamKind === "string") return settings.stream ? "True" : "False";
  return settings.stream;
}

function parseObjectJson(raw: string, label: string): Record<string, unknown> | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label} 无法解析`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} 必须是对象`);
  }
  return parsed as Record<string, unknown>;
}

/** Planning or summary re-call: that stage's system prompt, then only this turn's user prompt. */
export function stageMessages(systemPrompt: string, userPrompt: string): Array<{ role: "system" | "user"; content: string }> {
  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];
}

export function buildChatBody(
  settings: Settings,
  system: string,
  user: string,
  options?: { stagePair?: boolean },
): Record<string, unknown> {
  const model = settings.model.trim();
  if (!model) throw new Error("请填写模型名");
  const messages: Array<{ role: string; content: string }> = options?.stagePair
    ? stageMessages(system, user)
    : [];
  if (!options?.stagePair) {
    if (system.trim()) messages.push({ role: "system", content: system });
    messages.push({ role: "user", content: user });
  }
  const chatTemplateKwargs = parseObjectJson(settings.chatTemplateKwargs, "chat_template_kwargs");
  const body: Record<string, unknown> = {
    model,
    messages,
    enable_thinking: settings.enableThinking,
  };
  const temperature = optionalNumber("temperature", settings.temperature);
  if (temperature != null) body.temperature = temperature;
  const topP = optionalNumber("top_p", settings.topP);
  if (topP != null) body.top_p = topP;
  const maxTokensText = settings.maxTokens.trim();
  if (maxTokensText) {
    const maxTokens = Number(maxTokensText);
    if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
      throw new Error("生成长度需要是正整数");
    }
    body[settings.maxTokensField] = maxTokens;
  }
  body.stream = streamBodyValue(settings);
  if (chatTemplateKwargs) body.chat_template_kwargs = chatTemplateKwargs;
  const extras = parseObjectJson(settings.extrasJson, "额外 JSON");
  if (extras) {
    const rest = { ...extras };
    delete rest.model;
    delete rest.messages;
    delete rest.stream;
    delete rest.enable_thinking;
    delete rest.chat_template_kwargs;
    Object.assign(body, rest);
    body.model = model;
    body.messages = messages;
    body.enable_thinking = settings.enableThinking;
    body.stream = streamBodyValue(settings);
    if (chatTemplateKwargs) body.chat_template_kwargs = chatTemplateKwargs;
    else delete body.chat_template_kwargs;
  }
  return body;
}

export function headersToRecord(headers: Settings["headers"]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const header of headers) {
    if (!header.enabled) continue;
    const key = header.key.trim();
    if (!key) continue;
    if (key.toLowerCase() === "authorization" && (header.value.trim() === "" || /^bearer\s*$/i.test(header.value.trim()))) {
      continue;
    }
    record[key] = header.value;
  }
  const hasContentType = Object.keys(record).some((key) => key.toLowerCase() === "content-type");
  if (!hasContentType) record["Content-Type"] = "application/json";
  return record;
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
