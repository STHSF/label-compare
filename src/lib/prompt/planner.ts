import { uid } from "./id";
import { defaultSettings, type ModelProfile, type RunStatus } from "./types";

export type SectionKind = "plan" | "summary";

export type PromptTurn = {
  id: string;
  key: string;
  prompt: string;
  /** Imported user prompt. Edits stay on prompt and do not change this. */
  originalPrompt: string;
  originalThinking: string;
  originalOutput: string;
  thinking: string;
  output: string;
  status: RunStatus;
  error: string;
  profileId: string | null;
};

export type ImportTask = {
  id: string;
  title: string;
  fileName: string;
  createdAt: string;
};

export type PlannerCard = {
  id: string;
  /** Same value on the plan and summary cards that came from one JSONL line. */
  lineId: string;
  /** Same value on every card from one JSONL import. */
  taskId: string;
  section: SectionKind;
  traceid: string;
  imported: boolean;
  fields: Record<string, unknown>;
  sysPrompt: string;
  /** Imported system prompt. Edits stay on sysPrompt and do not change this. */
  originalSysPrompt: string;
  systemField: string;
  turns: PromptTurn[];
  authStripped: boolean;
};

export type WorkspaceState = {
  plan: PlannerCard[];
  summary: PlannerCard[];
  tasks: ImportTask[];
};

/** Field names on each JSONL record, in the sample's order. */
export const RECORD_FIELDS = [
  "code",
  "name",
  "desc",
  "version",
  "sysPrompt",
  "userPrompt",
  "isUse",
  "lastNode",
  "modelUrl",
  "modelParams",
  "testUrl",
  "relatedCorpus",
  "category",
  "createDate",
  "updateDate",
] as const;

export const FIELD_LABELS: Record<string, string> = {
  code: "编码",
  name: "名称",
  desc: "说明",
  version: "版本",
  sysPrompt: "系统提示词",
  userPrompt: "用户提示词",
  isUse: "是否启用",
  lastNode: "上一节点",
  modelUrl: "模型地址",
  modelParams: "模型参数",
  testUrl: "测试地址",
  relatedCorpus: "相关语料",
  category: "分类",
  createDate: "创建时间",
  updateDate: "更新时间",
};

const FIELD_ORDER: string[] = [...RECORD_FIELDS];

export function blankTurn(prompt = "", profileId: string | null = null, key = "turn1"): PromptTurn {
  return {
    id: uid(),
    key,
    prompt,
    originalPrompt: prompt,
    originalThinking: "",
    originalOutput: "",
    thinking: "",
    output: "",
    status: "idle",
    error: "",
    profileId,
  };
}

export function turnNumber(key: string): number | null {
  const match = /^turn(\d+)$/i.exec(key.trim());
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) ? value : null;
}

export function turnLabel(key: string, index: number): string {
  const number = turnNumber(key);
  if (number == null) return "用户提示词";
  return `Turn ${number || index + 1}`;
}

export function nextTurnKey(turns: { key: string }[]): string {
  const numbers = turns.map((turn) => turnNumber(turn.key) ?? 0);
  const max = numbers.length ? Math.max(...numbers) : 0;
  return `turn${max + 1}`;
}

export function blankCard(section: SectionKind): PlannerCard {
  return {
    id: uid(),
    lineId: "",
    taskId: "",
    section,
    traceid: "",
    imported: false,
    fields: {},
    sysPrompt: "",
    originalSysPrompt: "",
    systemField: "system_program",
    turns: [blankTurn()],
    authStripped: false,
  };
}

export function emptyWorkspace(): WorkspaceState {
  return { plan: [], summary: [], tasks: [] };
}

export function formatTaskTitle(date: Date, taken: string[] = []): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  const stamp = `${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
  const base = `任务 ${stamp}`;
  if (!taken.includes(base)) return base;
  const withSeconds = `任务 ${stamp}:${part("second")}`;
  if (!taken.includes(withSeconds)) return withSeconds;
  let index = 2;
  while (taken.includes(`${withSeconds}-${index}`)) index += 1;
  return `${withSeconds}-${index}`;
}

export function classifyRecord(record: Record<string, unknown>): SectionKind {
  const name = textOf(record.name);
  const code = textOf(record.code);
  const category = textOf(record.category);
  const haystack = `${name} ${code} ${category}`;
  const summary = /总结|summary/i.test(haystack);
  const plan = /规划|planner/i.test(haystack);
  if (summary && !plan) return "summary";
  if (plan && !summary) return "plan";
  if (summary && /总结|summary/i.test(name) && !/规划|planner/i.test(name)) return "summary";
  return "plan";
}

export function redactAuthorization(value: unknown): { value: unknown; stripped: boolean } {
  if (Array.isArray(value)) {
    let stripped = false;
    const next = value.map((item) => {
      const child = redactAuthorization(item);
      stripped = stripped || child.stripped;
      return child.value;
    });
    return { value: next, stripped };
  }
  if (value && typeof value === "object") {
    let stripped = false;
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (/^authorization$/i.test(key)) {
        stripped = true;
        next[key] = "";
        continue;
      }
      const redacted = redactAuthorization(child);
      stripped = stripped || redacted.stripped;
      next[key] = redacted.value;
    }
    return { value: next, stripped };
  }
  return { value, stripped: false };
}

export type EndpointCandidate = { label: string; url: string };

export function endpointCandidates(fields: Record<string, unknown>): EndpointCandidate[] {
  const found: EndpointCandidate[] = [];
  const push = (label: string, url: unknown) => {
    if (typeof url !== "string") return;
    const trimmed = url.trim().replace(/[，。；;]+$/g, "");
    if (!/^https?:\/\//i.test(trimmed)) return;
    if (found.some((item) => item.url === trimmed)) return;
    found.push({ label: label.trim() || "接口", url: trimmed });
  };
  push("主接口", fields.modelUrl);
  if (typeof fields.desc === "string") {
    for (const line of fields.desc.split(/\n+/)) {
      const match = line.match(/https?:\/\/[^\s]+/i);
      if (!match) continue;
      const url = match[0];
      const label = line.slice(0, match.index ?? 0).replace(/[:：\s]+$/g, "").trim() || "说明中的接口";
      push(label, url);
    }
  }
  push("测试接口", fields.testUrl);
  return found;
}

export function splitChatUrl(url: string): { baseUrl: string; path: string } {
  const marker = "/chat/completions";
  const index = url.indexOf(marker);
  if (index >= 0) return { baseUrl: url.slice(0, index), path: url.slice(index) };
  return { baseUrl: url.replace(/\/+$/, ""), path: "/chat/completions" };
}

export function profilesForRecord(fields: Record<string, unknown>): ModelProfile[] {
  const params = fields.modelParams;
  return endpointCandidates(fields).map((endpoint) => profileForEndpoint(endpoint.label, endpoint.url, params));
}

export function profileForEndpoint(label: string, url: string, params: unknown): ModelProfile {
  const settings = defaultSettings();
  const split = splitChatUrl(url);
  settings.baseUrl = split.baseUrl;
  settings.path = split.path;
  settings.headers = settings.headers.map((header) =>
    header.key.toLowerCase() === "authorization" ? { ...header, id: uid(), value: "" } : { ...header, id: uid() },
  );
  if (params && typeof params === "object" && !Array.isArray(params)) {
    const record = params as Record<string, unknown>;
    if (typeof record.model === "string" && record.model.trim()) settings.model = record.model.trim();
    if (typeof record.temperature === "number" || typeof record.temperature === "string") {
      settings.temperature = String(record.temperature);
    }
    if (typeof record.maxTokens === "number" && Number.isFinite(record.maxTokens)) {
      settings.maxTokens = String(record.maxTokens);
      settings.maxTokensField = "max_tokens";
    }
    const kwargs = record.chat_template_kwargs;
    if (kwargs && typeof kwargs === "object" && !Array.isArray(kwargs)) {
      settings.chatTemplateKwargs = JSON.stringify(kwargs, null, 2);
      const enable = (kwargs as Record<string, unknown>).enable_thinking;
      if (typeof enable === "boolean") settings.enableThinking = enable;
    }
    if (record.clientType === "stream") {
      settings.stream = true;
      settings.streamKind = "boolean";
    }
    const extras: Record<string, unknown> = {};
    for (const key of ["provider", "contextWindow", "connectTimeout", "readTimeout", "clientType", "fallback"]) {
      if (record[key] != null) extras[key] = record[key];
    }
    if (Object.keys(extras).length) settings.extrasJson = JSON.stringify(extras, null, 2);
    if (record.headers && typeof record.headers === "object" && !Array.isArray(record.headers)) {
      for (const [key, value] of Object.entries(record.headers as Record<string, unknown>)) {
        if (/^authorization$/i.test(key) || typeof value !== "string" || !value.trim()) continue;
        const existing = settings.headers.find((header) => header.key.toLowerCase() === key.toLowerCase());
        if (existing) existing.value = value;
        else settings.headers.push({ id: uid(), key, value, enabled: true });
      }
    }
  }
  return { id: uid(), name: label, settings };
}

export type ParsedEnvelope = {
  records: PlannerCard[];
  profiles: ModelProfile[];
  primaryProfileId: string | null;
  authStripped: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordsFromLine(value: unknown, lineNo: number): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.filter(isRecord);
  }
  if (!isRecord(value)) throw new Error(`第 ${lineNo} 行不是一条记录`);
  if (Array.isArray(value.data)) return value.data.filter(isRecord);
  return [value];
}

export function parsePlannerJsonl(text: string): ParsedEnvelope {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error("JSONL 是空的");
  const items: Record<string, unknown>[] = [];
  lines.forEach((line, index) => {
    let value: unknown;
    try {
      value = JSON.parse(line) as unknown;
    } catch {
      throw new Error(`第 ${index + 1} 行不是一条完整的 JSON 记录`);
    }
    items.push(...recordsFromLine(value, index + 1));
  });
  if (!items.length) throw new Error("JSONL 里没有记录");
  return parsePlannerRecords(items);
}

const SYSTEM_FIELDS = ["system_program", "system_prompt", "sysPrompt"] as const;
const USER_FIELDS = ["user_program", "user_prompt", "userPrompt"] as const;
const THINKING_FIELDS = ["thinking", "思考过程", "reasoning", "reasoning_content"] as const;
const OUTPUT_FIELDS = ["output", "content", "answer", "回答"] as const;
const STAGE_SKIP = new Set<string>([...SYSTEM_FIELDS, ...USER_FIELDS, ...THINKING_FIELDS, ...OUTPUT_FIELDS]);

function pickText(record: Record<string, unknown>, keys: readonly string[]): { key: string; text: string } | null {
  for (const key of keys) {
    if (typeof record[key] === "string") return { key, text: record[key] as string };
  }
  return null;
}

function userText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return "";
  return pickText(value, USER_FIELDS)?.text ?? "";
}

function fillOriginals(turn: PromptTurn, raw: unknown): PromptTurn {
  if (!isRecord(raw)) return turn;
  turn.originalThinking = pickText(raw, THINKING_FIELDS)?.text ?? "";
  turn.originalOutput = pickText(raw, OUTPUT_FIELDS)?.text ?? "";
  return turn;
}

function stageTurns(stage: Record<string, unknown>, profileId: string | null): PromptTurn[] {
  return Object.keys(stage)
    .map((key) => ({ key, number: turnNumber(key) }))
    .filter((item): item is { key: string; number: number } => item.number != null)
    .sort((left, right) => left.number - right.number)
    .map(({ key }) => fillOriginals(blankTurn(userText(stage[key]), profileId, key), stage[key]));
}

function flatTurn(stage: Record<string, unknown>, profileId: string | null): PromptTurn | null {
  const user = pickText(stage, USER_FIELDS);
  const thinking = pickText(stage, THINKING_FIELDS)?.text ?? "";
  const output = pickText(stage, OUTPUT_FIELDS)?.text ?? "";
  if (!user && !thinking && !output) return null;
  const turn = blankTurn(user?.text ?? "", profileId, "user");
  turn.originalThinking = thinking;
  turn.originalOutput = output;
  return turn;
}

function stageExtras(stage: Record<string, unknown>): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stage)) {
    if (STAGE_SKIP.has(key) || turnNumber(key) != null) continue;
    extras[key] = value;
  }
  return extras;
}

function lineExtras(record: Record<string, unknown>): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "plan" || key === "summary") continue;
    extras[key] = value;
  }
  return extras;
}

function endpointsIn(record: Record<string, unknown>): EndpointCandidate[] {
  const found = [...endpointCandidates(record)];
  for (const key of ["plan", "summary"]) {
    if (isRecord(record[key])) found.push(...endpointCandidates(record[key]));
  }
  const seen = new Set<string>();
  return found.filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
}

function cardFromStage(
  section: SectionKind,
  stage: Record<string, unknown>,
  lineId: string,
  traceid: string,
  extras: Record<string, unknown>,
  profileId: string | null,
  authStripped: boolean,
): PlannerCard {
  const system = pickText(stage, SYSTEM_FIELDS);
  const turns = stageTurns(stage, profileId);
  return {
    id: uid(),
    lineId,
    taskId: "",
    section,
    traceid,
    imported: true,
    fields: { ...extras, ...stageExtras(stage) },
    sysPrompt: system?.text ?? "",
    originalSysPrompt: system?.text ?? "",
    systemField: system?.key ?? "system_program",
    turns: turns.length ? turns : [blankTurn("", profileId, "turn1")],
    authStripped,
  };
}

function cardFromSummary(
  stage: Record<string, unknown>,
  lineId: string,
  traceid: string,
  extras: Record<string, unknown>,
  profileId: string | null,
  authStripped: boolean,
): PlannerCard {
  const system = pickText(stage, SYSTEM_FIELDS);
  const flat = flatTurn(stage, profileId);
  const extraTurns = stageTurns(stage, profileId);
  const turns = flat ? [flat, ...extraTurns] : extraTurns;
  return {
    id: uid(),
    lineId,
    taskId: "",
    section: "summary",
    traceid,
    imported: true,
    fields: { ...extras, ...stageExtras(stage) },
    sysPrompt: system?.text ?? "",
    originalSysPrompt: system?.text ?? "",
    systemField: system?.key ?? "system_program",
    turns: turns.length ? turns : [blankTurn("", profileId, "user")],
    authStripped,
  };
}

function fallbackCard(record: Record<string, unknown>, lineId: string, profileId: string | null, authStripped: boolean): PlannerCard | null {
  const system = pickText(record, SYSTEM_FIELDS);
  const user = pickText(record, USER_FIELDS);
  if (!system && !user) return null;
  const fields = { ...record };
  for (const key of [...SYSTEM_FIELDS, ...USER_FIELDS]) delete fields[key];
  return {
    id: uid(),
    lineId,
    taskId: "",
    section: "plan",
    traceid: textOf(record.trace_id) || textOf(record.traceid),
    imported: true,
    fields,
    sysPrompt: system?.text ?? "",
    originalSysPrompt: system?.text ?? "",
    systemField: system?.key ?? "system_program",
    turns: [blankTurn(user?.text ?? "", profileId, "turn1")],
    authStripped,
  };
}

export function templateJsonl(): string {
  const current = {
    trace_id: "demo-1",
    question: "示例问题",
    time: "2026-11-03 09:26:27",
    plan: {
      system_program: "## 规划系统提示词\n你是规划模块……",
      turn1: {
        user_program: "现在请你根据下文……\n##用户问题:\n示例问题一",
        thinking: "原始思考：先确认用户问题和可用工具。",
        output: "原始规划：ActionList 示例。",
      },
      turn2: {
        user_program: "根据上一轮工具结果继续规划……",
        思考过程: "原始思考：上一轮结果已经够用。",
        output: "<FINISHED>",
      },
    },
    summary: {
      system_program: "## 总结系统提示词\n你是总结模块……",
      user_program: "请根据规划与工具结果写最终回答……",
      thinking: "原始思考：整理规划结果。",
      output: "原始总结回答。",
    },
  };
  const future = {
    trace_id: "demo-2-future",
    question: "未来字段名示例",
    time: "2026-11-03 09:26:27",
    plan: {
      system_prompt: "规划系统提示词（未来字段名）",
      turn1: { user_prompt: "用户提示词 turn1", reasoning: "规划原始思考", answer: "规划原始回答" },
    },
    summary: {
      system_prompt: "总结系统提示词（未来字段名）",
      user_prompt: "总结用户提示词",
      reasoning_content: "总结原始思考",
      output: "总结原始回答",
    },
  };
  return `${JSON.stringify(current)}\n${JSON.stringify(future)}\n`;
}

export function parsePlannerRecords(data: Record<string, unknown>[]): ParsedEnvelope {
  if (!data.length) throw new Error("JSONL 里没有记录");
  const records: PlannerCard[] = [];
  const profiles: ModelProfile[] = [];
  let authStripped = false;
  let primaryProfileId: string | null = null;
  for (const item of data) {
    if (!isRecord(item)) continue;
    const redacted = redactAuthorization(item);
    authStripped = authStripped || redacted.stripped;
    const fields = redacted.value as Record<string, unknown>;
    const seeded = endpointsIn(fields).map((endpoint) => profileForEndpoint(endpoint.label, endpoint.url, fields.modelParams));
    if (!primaryProfileId && seeded[0]) primaryProfileId = seeded[0].id;
    profiles.push(...seeded);
    const profileId = seeded[0]?.id ?? null;
    const traceid = textOf(fields.trace_id) || textOf(fields.traceid);
    const extras = lineExtras(fields);
    const lineId = uid();
    let added = false;
    if (isRecord(fields.plan)) {
      records.push(cardFromStage("plan", fields.plan, lineId, traceid, extras, profileId, redacted.stripped));
      added = true;
    }
    if (isRecord(fields.summary)) {
      records.push(cardFromSummary(fields.summary, lineId, traceid, extras, profileId, redacted.stripped));
      added = true;
    }
    if (!added) {
      const fallback = fallbackCard(fields, lineId, profileId, redacted.stripped);
      if (fallback) records.push(fallback);
    }
  }
  if (!records.length) throw new Error("JSONL 里没有可用记录");
  return { records, profiles, primaryProfileId, authStripped };
}

export function orderedFieldKeys(fields: Record<string, unknown>): string[] {
  const extras = Object.keys(fields).filter((key) => !FIELD_ORDER.includes(key));
  return [...FIELD_ORDER.filter((key) => key in fields), ...extras];
}

export function displayField(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function isTurn(value: unknown): value is PromptTurn {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const turn = value as Record<string, unknown>;
  return typeof turn.id === "string" && typeof turn.prompt === "string";
}

function normalizeCard(value: unknown, section: SectionKind): PlannerCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string") return null;
  const turns = Array.isArray(record.turns) ? record.turns.filter(isTurn) : [];
  return {
    id: record.id,
    lineId: typeof record.lineId === "string" ? record.lineId : "",
    taskId: typeof record.taskId === "string" ? record.taskId : "",
    section,
    traceid: typeof record.traceid === "string" ? record.traceid : "",
    imported: record.imported === true,
    fields: record.fields && typeof record.fields === "object" && !Array.isArray(record.fields) ? (record.fields as Record<string, unknown>) : {},
    sysPrompt: typeof record.sysPrompt === "string" ? record.sysPrompt : "",
    originalSysPrompt: typeof record.originalSysPrompt === "string" ? record.originalSysPrompt : typeof record.sysPrompt === "string" ? record.sysPrompt : "",
    systemField: typeof record.systemField === "string" ? record.systemField : "system_program",
    turns: turns.length
      ? turns.map((turn, index) => ({
          ...blankTurn(turn.prompt, turn.profileId, typeof turn.key === "string" && turn.key ? turn.key : `turn${index + 1}`),
          ...turn,
          key: typeof turn.key === "string" && turn.key ? turn.key : `turn${index + 1}`,
          originalPrompt: typeof turn.originalPrompt === "string" ? turn.originalPrompt : turn.prompt,
          originalThinking: typeof turn.originalThinking === "string" ? turn.originalThinking : "",
          originalOutput: typeof turn.originalOutput === "string" ? turn.originalOutput : "",
        }))
      : [blankTurn()],
    authStripped: record.authStripped === true,
  };
}

export type ImportedRecord = {
  lineId: string;
  taskId: string;
  traceid: string;
  question: string;
  time: string;
  plan: PlannerCard | null;
  summary: PlannerCard | null;
};

export function groupImportedRecords(plan: PlannerCard[], summary: PlannerCard[]): ImportedRecord[] {
  const order: string[] = [];
  const groups = new Map<string, ImportedRecord>();
  const add = (card: PlannerCard) => {
    if (!card.imported) return;
    const lineId = card.lineId || card.id;
    let group = groups.get(lineId);
    if (!group) {
      group = { lineId, taskId: card.taskId, traceid: "", question: "", time: "", plan: null, summary: null };
      groups.set(lineId, group);
      order.push(lineId);
    }
    if (card.section === "plan") group.plan = card;
    else group.summary = card;
    if (!group.traceid && card.traceid) group.traceid = card.traceid;
    if (!group.question) group.question = textOf(card.fields.question);
    if (!group.time) group.time = textOf(card.fields.time);
  };
  for (const card of plan) add(card);
  for (const card of summary) add(card);
  return order.map((lineId) => groups.get(lineId)!);
}

function normalizeTask(value: unknown): ImportTask | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  return {
    id: value.id,
    title: typeof value.title === "string" && value.title.trim() ? value.title : "任务",
    fileName: typeof value.fileName === "string" ? value.fileName : "",
    createdAt: typeof value.createdAt === "string" ? value.createdAt : "",
  };
}

export function normalizeWorkspace(value: unknown): WorkspaceState {
  const empty = emptyWorkspace();
  if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
  const record = value as Record<string, unknown>;
  const plan = Array.isArray(record.plan) ? record.plan.map((item) => normalizeCard(item, "plan")).filter((item): item is PlannerCard => Boolean(item)) : [];
  const summary = Array.isArray(record.summary)
    ? record.summary.map((item) => normalizeCard(item, "summary")).filter((item): item is PlannerCard => Boolean(item))
    : [];
  const tasks = Array.isArray(record.tasks) ? record.tasks.map(normalizeTask).filter((item): item is ImportTask => Boolean(item)) : [];
  return groupCardsIntoTasks(plan, summary, tasks);
}

function groupCardsIntoTasks(plan: PlannerCard[], summary: PlannerCard[], tasks: ImportTask[]): WorkspaceState {
  const known = new Set(tasks.map((task) => task.id));
  const imported = [...plan, ...summary].filter((card) => card.imported);
  const loose = imported.filter((card) => !card.taskId || !known.has(card.taskId));
  if (loose.length) {
    const legacyId = loose.find((card) => card.taskId && !known.has(card.taskId))?.taskId || "task-legacy";
    for (const card of loose) card.taskId = legacyId;
    if (!known.has(legacyId)) {
      tasks.unshift({ id: legacyId, title: "任务 1", fileName: "", createdAt: "" });
      known.add(legacyId);
    }
  }
  const used = new Set(imported.map((card) => card.taskId).filter(Boolean));
  return { plan, summary, tasks: tasks.filter((task) => used.has(task.id)) };
}
