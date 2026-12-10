import { uid } from "./id";
import { joinEndpoint, modelName } from "./request";
import { normalizeWorkspace, type WorkspaceState } from "./planner";
import {
  DEFAULT_CHAT_URL,
  defaultConfig,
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

function migratedScalar(raw: string): number | string | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : text;
}

/** Old profiles stored baseUrl, path, header rows, and separate hyperparameter fields. */
function settingsFromLegacy(value: Record<string, unknown>): Settings {
  const config = defaultConfig();
  if (typeof value.model === "string") config.model = value.model;
  if (typeof value.temperature === "string") {
    const temperature = migratedScalar(value.temperature);
    if (temperature === undefined) delete config.temperature;
    else config.temperature = temperature;
  }
  if (typeof value.topP === "string") {
    const topP = migratedScalar(value.topP);
    if (topP !== undefined) config.top_p = topP;
  }
  if (typeof value.maxTokens === "string") {
    const maxTokens = migratedScalar(value.maxTokens);
    if (maxTokens !== undefined) {
      const field = value.maxTokensField === "max_completion_tokens" ? "max_completion_tokens" : "max_tokens";
      config[field] = maxTokens;
    }
  }
  config.enable_thinking = value.enableThinking !== false;
  config.stream = value.streamKind === "boolean" ? value.stream === true : value.stream === true ? "True" : "False";
  if (typeof value.chatTemplateKwargs === "string") {
    const text = value.chatTemplateKwargs.trim();
    if (!text) delete config.chat_template_kwargs;
    else {
      try {
        const parsed = JSON.parse(text) as unknown;
        config.chat_template_kwargs =
          parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : text;
      } catch {
        config.chat_template_kwargs = text;
      }
    }
  }
  if (typeof value.extrasJson === "string" && value.extrasJson.trim()) {
    try {
      const extras = JSON.parse(value.extrasJson) as unknown;
      if (extras && typeof extras === "object" && !Array.isArray(extras)) {
        for (const [key, extra] of Object.entries(extras)) {
          if (
            key === "model" ||
            key === "messages" ||
            key === "stream" ||
            key === "enable_thinking" ||
            key === "chat_template_kwargs" ||
            key === "headers"
          ) {
            continue;
          }
          config[key] = extra;
        }
      }
    } catch {
      // Invalid extras could not be sent before; keep the rest of the profile.
    }
  }
  if (Array.isArray(value.headers) && value.headers.length) {
    const headers: Record<string, string> = {};
    for (const header of value.headers) {
      if (!isRecord(header) || header.enabled === false) continue;
      const key = typeof header.key === "string" ? header.key.trim() : "";
      if (!key) continue;
      headers[key] = typeof header.value === "string" ? header.value : "";
    }
    config.headers = headers;
  }
  const baseUrl = typeof value.baseUrl === "string" ? value.baseUrl : "";
  const path = typeof value.path === "string" ? value.path : "/chat/completions";
  let url = DEFAULT_CHAT_URL;
  if (typeof value.baseUrl === "string" || typeof value.path === "string") {
    try {
      url = joinEndpoint(baseUrl, path);
    } catch {
      const target = path.trim();
      const joined = /^https?:\/\//i.test(target)
        ? target
        : `${baseUrl.trim().replace(/\/+$/, "")}${target ? (target.startsWith("/") ? target : `/${target}`) : ""}`;
      url = joined.trim() || DEFAULT_CHAT_URL;
    }
  }
  return {
    url,
    configJson: JSON.stringify(config, null, 2),
    useProxy: value.useProxy === true,
  };
}

function normalizeSettings(value: unknown): Settings {
  const defaults = defaultSettings();
  if (!isRecord(value)) return defaults;
  if (typeof value.url === "string" && typeof value.configJson === "string") {
    return {
      url: value.url,
      configJson: value.configJson,
      useProxy: value.useProxy === true,
    };
  }
  return settingsFromLegacy(value);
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
  const baseName = modelName(settings) || "当前配置";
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
