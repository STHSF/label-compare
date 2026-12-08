import { uid } from "./id";
import { normalizeWorkspace, type WorkspaceState } from "./planner";
import {
  defaultProfiles,
  defaultSettings,
  emptyDraft,
  type Draft,
  type ModelProfile,
  type Row,
  type Settings,
} from "./types";

const KEY = "prompt-call.v2";

export type PersistedState = {
  version: 3;
  profiles: ModelProfile[];
  activeProfileId: string;
  draft: Draft;
  rows: Row[];
  selectedId: string | null;
  fileName: string | null;
  concurrency: number;
  stopOnError: boolean;
  workspace: WorkspaceState;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeSettings(value: unknown): Settings {
  const defaults = defaultSettings();
  if (!isRecord(value)) return defaults;
  const headers = Array.isArray(value.headers)
    ? value.headers
        .filter(isRecord)
        .map((header, index) => ({
          id: typeof header.id === "string" ? header.id : `h-${index}`,
          key: typeof header.key === "string" ? header.key : "",
          value: typeof header.value === "string" ? header.value : "",
          enabled: header.enabled !== false,
        }))
    : defaults.headers;
  return {
    baseUrl: typeof value.baseUrl === "string" ? value.baseUrl : defaults.baseUrl,
    path: typeof value.path === "string" ? value.path : defaults.path,
    model: typeof value.model === "string" ? value.model : "",
    temperature: typeof value.temperature === "string" ? value.temperature : defaults.temperature,
    topP: typeof value.topP === "string" ? value.topP : "",
    maxTokens: typeof value.maxTokens === "string" ? value.maxTokens : "",
    maxTokensField: value.maxTokensField === "max_completion_tokens" ? "max_completion_tokens" : "max_tokens",
    stream: value.stream === true,
    streamKind: value.streamKind === "boolean" ? "boolean" : "string",
    enableThinking: value.enableThinking !== false,
    chatTemplateKwargs:
      typeof value.chatTemplateKwargs === "string" ? value.chatTemplateKwargs : defaults.chatTemplateKwargs,
    extrasJson: typeof value.extrasJson === "string" ? value.extrasJson : "",
    useProxy: value.useProxy === true,
    headers: headers.length ? headers : defaults.headers,
  };
}

function normalizeDraft(value: unknown): Draft {
  const defaults = emptyDraft();
  if (!isRecord(value)) return defaults;
  const status = value.status;
  return {
    system: typeof value.system === "string" ? value.system : "",
    user: typeof value.user === "string" ? value.user : "",
    thinking: typeof value.thinking === "string" ? value.thinking : "",
    output: typeof value.output === "string" ? value.output : "",
    status:
      status === "running" || status === "ok" || status === "error" || status === "cancelled" || status === "idle"
        ? status === "running"
          ? "idle"
          : status
        : "idle",
    error: typeof value.error === "string" ? value.error : "",
  };
}

function normalizeRow(value: unknown): Row | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;
  return {
    ...normalizeDraft(value),
    id: value.id,
    traceid: typeof value.traceid === "string" ? value.traceid : "",
    question: typeof value.question === "string" ? value.question : "",
  };
}

function readProfiles(value: unknown): ModelProfile[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id : `profile-${index}`,
      name: typeof item.name === "string" ? item.name : "未命名",
      settings: normalizeSettings(item.settings),
    }));
}

function sameSettings(left: Settings, right: Settings): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function profilesFromLegacy(settings: Settings, saved: ModelProfile[]): { profiles: ModelProfile[]; activeProfileId: string } {
  const match = saved.find((profile) => sameSettings(profile.settings, settings));
  if (match) return { profiles: saved.length ? saved : defaultProfiles(), activeProfileId: match.id };
  const baseName = settings.model.trim() || "当前配置";
  const taken = new Set(saved.map((profile) => profile.name.trim()));
  let name = baseName;
  let index = 2;
  while (taken.has(name)) {
    name = `${baseName} ${index}`;
    index += 1;
  }
  const current: ModelProfile = { id: uid(), name, settings };
  return { profiles: [current, ...saved], activeProfileId: current.id };
}

export function normalizePersisted(data: unknown): PersistedState | null {
  if (!isRecord(data) || (data.version !== 2 && data.version !== 3)) return null;
  const rows = Array.isArray(data.rows) ? data.rows.map(normalizeRow).filter((row): row is Row => Boolean(row)) : [];
  const concurrency = data.concurrency === 2 || data.concurrency === 3 ? data.concurrency : 1;
  const migrated =
    data.version === 3
      ? {
          profiles: readProfiles(data.profiles),
          activeProfileId: typeof data.activeProfileId === "string" ? data.activeProfileId : null,
        }
      : profilesFromLegacy(normalizeSettings(data.settings), readProfiles(data.savedConfigs));
  const profiles = migrated.profiles.length ? migrated.profiles : defaultProfiles();
  const active = profiles.find((profile) => profile.id === migrated.activeProfileId) ?? profiles[0];
  return {
    version: 3,
    profiles,
    activeProfileId: active.id,
    draft: normalizeDraft(data.draft),
    rows,
    selectedId: typeof data.selectedId === "string" ? data.selectedId : rows[0]?.id ?? null,
    fileName: typeof data.fileName === "string" ? data.fileName : null,
    concurrency,
    stopOnError: data.stopOnError !== false,
    workspace: normalizeWorkspace(data.workspace),
  };
}

export function loadState(): PersistedState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    return normalizePersisted(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function saveState(state: PersistedState): "ok" | "quota" | "error" {
  if (typeof window === "undefined") return "error";
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
    return "ok";
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "QuotaExceededError") return "quota";
    return "error";
  }
}
