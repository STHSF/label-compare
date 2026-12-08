import type { CompletionView } from "./parseResponseTypes";

export type { CompletionView } from "./parseResponseTypes";

/**
 * Fields consulted for thinking, in order, on delta / message / choice / root:
 * reasoning_content, reasoningContent, reasoning_details, reasoningDetails,
 * reasoning, thinking, thought, thoughts, chain_of_thought, chainOfThought.
 * Content comes from message.content, delta.content, or choice.text.
 * Array content parts whose type contains "reason" or "think" count as thinking.
 * <think> / <thinking> tags inside the assistant text are split out as well.
 */

const REASONING_KEYS = [
  "reasoning_content",
  "reasoningContent",
  "reasoning_details",
  "reasoningDetails",
  "reasoning",
  "thinking",
  "thought",
  "thoughts",
  "chain_of_thought",
  "chainOfThought",
];

export type Piece = {
  content: string;
  reasoning: string;
  explicit: boolean;
};

export function apiErrorMessage(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const error = root.error;
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  return null;
}

export function formatHttpError(status: number, body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return `HTTP ${status}：响应体为空`;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const message = apiErrorMessage(parsed);
    if (message) return `HTTP ${status}：${message}`;
  } catch {
    // not JSON
  }
  const snippet = trimmed.slice(0, 600);
  return `HTTP ${status}：${snippet}`;
}

function coerceReasoning(value: unknown, depth = 0): string {
  if (depth > 6 || value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => coerceReasoning(item, depth + 1)).join("");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const parts = [record.text, record.content, record.thinking, record.reasoning, record.summary];
    return parts.map((part) => coerceReasoning(part, depth + 1)).join("");
  }
  return "";
}

function pickReasoning(obj: Record<string, unknown> | null): string {
  if (!obj) return "";
  for (const key of REASONING_KEYS) {
    if (obj[key] == null) continue;
    const text = coerceReasoning(obj[key]);
    if (text.trim()) return text;
  }
  return "";
}

function absorbContent(value: unknown, into: Piece): void {
  if (value == null) return;
  if (typeof value === "string") {
    into.content += value;
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    into.content += String(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const part of value) absorbContent(part, into);
    return;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const type = typeof record.type === "string" ? record.type.toLowerCase() : "";
    if (type.includes("reason") || type.includes("think") || type === "thought") {
      const text = coerceReasoning(record.text ?? record.thinking ?? record.reasoning ?? record.content ?? record.summary);
      if (text) {
        into.reasoning += text;
        into.explicit = true;
      }
      return;
    }
    if (typeof record.text === "string") {
      into.content += record.text;
      return;
    }
    if (typeof record.content === "string" || Array.isArray(record.content)) {
      absorbContent(record.content, into);
      return;
    }
    if (typeof record.refusal === "string" && record.refusal) {
      into.content += record.refusal;
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function extractPiece(data: unknown): Piece {
  const into: Piece = { content: "", reasoning: "", explicit: false };
  const root = asRecord(data);
  if (!root) return into;
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const choice = asRecord(choices[0]) ?? {};
  const message = asRecord(choice.delta) ?? asRecord(choice.message) ?? {};
  const fromMessage = pickReasoning(message);
  const fromChoice = pickReasoning(choice);
  const fromRoot = pickReasoning(root);
  const reasoningBits = [fromMessage];
  if (fromChoice && fromChoice !== fromMessage) reasoningBits.push(fromChoice);
  if (fromRoot && fromRoot !== fromMessage && fromRoot !== fromChoice) reasoningBits.push(fromRoot);
  const reasoning = reasoningBits.join("");
  if (reasoning.trim()) {
    into.reasoning += reasoning;
    into.explicit = true;
  }
  if (message.content != null) absorbContent(message.content, into);
  else if (choice.text != null) absorbContent(choice.text, into);
  if (!into.content && typeof root.output_text === "string") into.content += root.output_text;
  if (typeof message.refusal === "string" && message.refusal && !into.content) {
    into.content += message.refusal;
  }
  return into;
}

export function splitThinkTags(input: string): { content: string; reasoning: string } {
  if (!input) return { content: "", reasoning: "" };
  const closed = /<(think|thinking)>([\s\S]*?)<\/\1>/gi;
  let content = "";
  let reasoning = "";
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = closed.exec(input))) {
    content += input.slice(last, match.index);
    const inner = match[2].trim();
    if (inner) reasoning += (reasoning ? "\n\n" : "") + inner;
    last = match.index + match[0].length;
  }
  content += input.slice(last);
  const open = /<(think|thinking)>/i.exec(content);
  if (open && open.index != null) {
    const inner = content.slice(open.index).replace(/<(think|thinking)>/i, "");
    const trimmed = inner.trim();
    if (trimmed) reasoning += (reasoning ? "\n\n" : "") + trimmed;
    content = content.slice(0, open.index);
  }
  return { content, reasoning };
}

const TAG_PREFIXES = ["<think>", "</think>", "<thinking>", "</thinking>"];

function hidePartialTag(text: string): string {
  const max = "</thinking>".length;
  const limit = Math.min(max - 1, text.length);
  for (let length = limit; length > 0; length -= 1) {
    const suffix = text.slice(-length);
    if (TAG_PREFIXES.some((tag) => tag.startsWith(suffix) && tag !== suffix)) return text.slice(0, -length);
  }
  return text;
}

export function present(contentRaw: string, reasoningRaw: string, explicit: boolean, done: boolean): CompletionView {
  const visible = done ? contentRaw : hidePartialTag(contentRaw);
  const split = splitThinkTags(visible);
  const thinking = [reasoningRaw.trim(), split.reasoning.trim()].filter(Boolean).join("\n\n");
  const hasThinking = explicit || Boolean(thinking.trim());
  const output = done ? split.content.trim() : split.content.replace(/^\s+/, "");
  return { thinking, output, done, hasThinking };
}

export type SsePull = {
  events: Array<{ done: true } | { done: false; data: unknown; error: string | null }>;
  rest: string;
};

export function pullSseEvents(buffer: string, flush: boolean): SsePull {
  const source = flush ? `${buffer}\n\n` : buffer;
  const parts = source.split(/\r?\n\r?\n/);
  const rest = flush ? "" : (parts.pop() ?? "");
  const events: SsePull["events"] = [];
  for (const part of parts) {
    const dataLines = part
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^\s/, ""));
    if (!dataLines.length) continue;
    const data = dataLines.join("\n").trim();
    if (!data) continue;
    if (data === "[DONE]") {
      events.push({ done: true });
      continue;
    }
    try {
      const parsed = JSON.parse(data) as unknown;
      events.push({ done: false, data: parsed, error: apiErrorMessage(parsed) });
    } catch {
      events.push({ done: false, data: null, error: null });
    }
  }
  return { events, rest };
}

function emptyAccum() {
  return { content: "", reasoning: "", explicit: false };
}

export async function readCompletion(
  res: Response,
  requestedStream: boolean,
  onUpdate: (view: CompletionView) => void,
): Promise<CompletionView> {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const looksLikeJson = contentType.includes("application/json") || contentType.includes("+json");
  if (!requestedStream || looksLikeJson) {
    const text = await res.text();
    if (requestedStream && text.trimStart().startsWith("data:")) {
      return finishSse(text, true, onUpdate);
    }
    let data: unknown;
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      throw new Error(`响应不是 JSON。正文片段：${text.trim().slice(0, 400) || "空"}`);
    }
    const piece = extractPiece(data);
    const error = apiErrorMessage(data);
    if (error && !piece.content && !piece.reasoning) throw new Error(error);
    const view = present(piece.content, piece.reasoning, piece.explicit, true);
    onUpdate(view);
    return view;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    return finishSse(text, true, onUpdate);
  }
  const decoder = new TextDecoder();
  let carry = "";
  let raw = "";
  const accum = emptyAccum();
  let sawEvent = false;
  const emit = (done: boolean) => {
    const view = present(accum.content, accum.reasoning, accum.explicit, done);
    onUpdate(view);
    return view;
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      raw += chunk;
      carry += chunk;
      const pulled = pullSseEvents(carry, false);
      carry = pulled.rest;
      sawEvent = applyEvents(pulled.events, accum) || sawEvent;
      if (sawEvent) emit(false);
    }
    const flushed = decoder.decode();
    raw += flushed;
    carry += flushed;
  } finally {
    reader.releaseLock();
  }
  const tail = pullSseEvents(carry, true);
  sawEvent = applyEvents(tail.events, accum) || sawEvent;
  if (!sawEvent) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const data = JSON.parse(trimmed) as unknown;
        const piece = extractPiece(data);
        const error = apiErrorMessage(data);
        if (error && !piece.content && !piece.reasoning) throw new Error(error);
        const view = present(piece.content, piece.reasoning, piece.explicit, true);
        onUpdate(view);
        return view;
      } catch (error) {
        if (error instanceof SyntaxError) {
          // fall through to the snippet error
        } else {
          throw error;
        }
      }
    }
    throw new Error(`无法解析流式响应。正文片段：${trimmed.slice(0, 400) || "空"}`);
  }
  return emit(true);
}

function applyEvents(events: SsePull["events"], accum: Piece): boolean {
  let saw = false;
  for (const event of events) {
    if (event.done) {
      saw = true;
      continue;
    }
    if (!event.data) continue;
    const piece = extractPiece(event.data);
    if (event.error && !piece.content && !piece.reasoning) throw new Error(event.error);
    accum.content += piece.content;
    accum.reasoning += piece.reasoning;
    accum.explicit = accum.explicit || piece.explicit;
    saw = true;
  }
  return saw;
}

function finishSse(text: string, flush: boolean, onUpdate: (view: CompletionView) => void): CompletionView {
  const accum = emptyAccum();
  const pulled = pullSseEvents(text, flush);
  applyEvents(pulled.events, accum);
  const view = present(accum.content, accum.reasoning, accum.explicit, true);
  onUpdate(view);
  return view;
}
