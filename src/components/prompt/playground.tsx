"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppSwitch } from "@/components/app-switch";
import BatchRail from "@/components/prompt/batch-rail";
import ConfigDrawer from "@/components/prompt/config-drawer";
import { PlannerWorkspace } from "@/components/prompt/planner-workspace";
import { btnPrimary, btnQuiet, btnSecondary, inputClass, textareaClass } from "@/components/prompt/ui";
import { uid } from "@/lib/prompt/id";
import { buildChatBody, executeChat, headersToRecord, isAbortError, resolveEndpoint, streamBodyValue } from "@/lib/prompt/request";
import { loadState, saveState, type PersistedState } from "@/lib/prompt/storage";
import { parsePlannerEnvelope, type PlannerCard, type PromptTurn, type SectionKind } from "@/lib/prompt/planner";
import { downloadText, importedToRows, parseTableFile, rowsToCsv, templateCsv } from "@/lib/prompt/table";
import {
  NO_THINKING_NOTE,
  defaultProfiles,
  defaultSettings,
  emptyDraft,
  nextProfileName,
  type Draft,
  type ModelProfile,
  type Row,
  type Settings,
} from "@/lib/prompt/types";

type RunningState = null | { mode: "single" } | { mode: "batch"; done: number; total: number };
type DialogState = null | { type: "replace"; file: File } | { type: "exit" };
type CallResult = { kind: "ok" } | { kind: "cancelled" } | { kind: "error"; message: string };

const hasProxy = process.env.NEXT_PUBLIC_HAS_PROXY === "1";

function rowsReducer(state: Row[], action: { type: "set"; rows: Row[] } | { type: "patch"; id: string; patch: Partial<Row> }): Row[] {
  if (action.type === "set") return action.rows;
  return state.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row));
}

export default function Playground() {
  const initialProfiles = defaultProfiles();
  const [hydrated, setHydrated] = useState(false);
  const [profiles, setProfiles] = useState<ModelProfile[]>(initialProfiles);
  const [activeProfileId, setActiveProfileId] = useState(initialProfiles[0].id);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [rows, dispatchRows] = useReducerState();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const [concurrency, setConcurrency] = useState(1);
  const [stopOnError, setStopOnError] = useState(true);
  const [running, setRunning] = useState<RunningState>(null);
  const [banner, setBanner] = useState("");
  const [notice, setNotice] = useState("");
  const [persistWarn, setPersistWarn] = useState("");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dragOver, setDragOver] = useState(false);
  const [section, setSection] = useState<SectionKind>("plan");
  const [planCards, setPlanCards] = useState<PlannerCard[]>([]);
  const [summaryCards, setSummaryCards] = useState<PlannerCard[]>([]);
  const [showBatch, setShowBatch] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [runningTurnId, setRunningTurnId] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null);
  const planRef = useRef(planCards);
  const summaryRef = useRef(summaryCards);
  planRef.current = planCards;
  summaryRef.current = summaryCards;
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const rowsRef = useRef(rows);
  const draftRef = useRef(draft);
  const selectedIdRef = useRef(selectedId);
  rowsRef.current = rows;
  draftRef.current = draft;
  selectedIdRef.current = selectedId;

  const patch = useCallback((id: string | null, partial: Partial<Draft>) => {
    if (id) dispatchRows({ type: "patch", id, patch: partial });
    else setDraft((current) => ({ ...current, ...partial }));
  }, []);

  const activeProfile = profiles.find((profile) => profile.id === activeProfileId) ?? profiles[0];
  const settings = activeProfile?.settings ?? defaultSettings();

  function updateSettings(next: Settings) {
    if (!activeProfile) return;
    const id = activeProfile.id;
    setProfiles((list) => list.map((profile) => (profile.id === id ? { ...profile, settings: next } : profile)));
  }

  function selectProfile(id: string) {
    if (profiles.some((profile) => profile.id === id)) setActiveProfileId(id);
  }

  function renameProfile(id: string, name: string) {
    setProfiles((list) => list.map((profile) => (profile.id === id ? { ...profile, name } : profile)));
  }

  function addProfile() {
    const profile: ModelProfile = {
      id: uid(),
      name: nextProfileName(profiles),
      settings: {
        ...defaultSettings(),
        headers: defaultSettings().headers.map((header) => ({ ...header, id: uid() })),
      },
    };
    setProfiles((list) => [...list, profile]);
    setActiveProfileId(profile.id);
    setConfigOpen(true);
    setNotice(`已新增「${profile.name}」`);
  }

  function deleteProfile(id: string) {
    if (profiles.length <= 1) {
      setNotice("至少保留一个模型版本");
      return;
    }
    const next = profiles.filter((profile) => profile.id !== id);
    setProfiles(next);
    if (activeProfileId === id) setActiveProfileId(next[0].id);
    setNotice("已删除模型版本");
  }

  useEffect(() => {
    const loaded = loadState();
    if (loaded) {
      setProfiles(loaded.profiles);
      setActiveProfileId(loaded.activeProfileId);
      setDraft(loaded.draft);
      dispatchRows({ type: "set", rows: loaded.rows });
      setSelectedId(loaded.selectedId);
      setFileName(loaded.fileName);
      setPlanCards(loaded.workspace.plan);
      setSummaryCards(loaded.workspace.summary);
      setConcurrency(loaded.concurrency);
      setStopOnError(loaded.stopOnError);
      const active = loaded.profiles.find((profile) => profile.id === loaded.activeProfileId) ?? loaded.profiles[0];
      setConfigOpen(!active?.settings.model.trim());
    } else {
      setConfigOpen(true);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const snapshot: PersistedState = {
      version: 3,
      profiles,
      activeProfileId: activeProfile?.id ?? activeProfileId,
      draft,
      rows,
      selectedId,
      fileName,
      concurrency,
      stopOnError,
      workspace: { plan: planCards, summary: summaryCards },
    };
    const timer = window.setTimeout(() => {
      const result = saveState(snapshot);
      setPersistWarn(
        result === "quota" ? "浏览器本地存储空间不足。当前内容还在页面里，刷新后可能丢失，请先导出 CSV。" : "",
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, profiles, activeProfileId, activeProfile, draft, rows, selectedId, fileName, concurrency, stopOnError, planCards, summaryCards]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const active = rows.length ? selected : null;
  const system = active ? active.system : draft.system;
  const user = active ? active.user : draft.user;
  const thinking = active ? active.thinking : draft.thinking;
  const output = active ? active.output : draft.output;
  const status = active ? active.status : draft.status;
  const rowError = active ? active.error : draft.error;
  const shownError = banner || rowError;

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (row) => row.traceid.toLowerCase().includes(needle) || row.question.toLowerCase().includes(needle),
    );
  }, [rows, query]);

  const remaining = rows.filter((row) => !row.output.trim()).length;

  useEffect(() => {
    if (!rows.length) return;
    if (!rows.some((row) => row.id === selectedId)) setSelectedId(rows[0]?.id ?? null);
  }, [rows, selectedId]);

  const editActive = (partial: Partial<Draft & Pick<Row, "traceid" | "question">>) => {
    if (active) {
      const next: Partial<Row> = { ...partial };
      if (active.status === "error") {
        next.status = "idle";
        next.error = "";
      }
      dispatchRows({ type: "patch", id: active.id, patch: next });
      setBanner("");
      return;
    }
    setDraft((current) => ({
      ...current,
      ...partial,
      ...(current.status === "error" ? { status: "idle" as const, error: "" } : {}),
    }));
    setBanner("");
  };

  async function runCall(args: {
    id: string | null;
    system: string;
    user: string;
    settings: Settings;
    signal: AbortSignal;
  }): Promise<CallResult> {
    if (!args.user.trim()) {
      patch(args.id, { status: "error", error: "请填写用户提示词" });
      return { kind: "error", message: "请填写用户提示词" };
    }
    let request: { url: string; headers: Record<string, string>; body: Record<string, unknown> };
    try {
      request = {
        url: resolveEndpoint(args.settings.baseUrl, args.settings.path),
        headers: headersToRecord(args.settings.headers),
        body: buildChatBody(args.settings, args.system, args.user),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "配置无效";
      patch(args.id, { status: "error", error: message });
      return { kind: "error", message };
    }
    patch(args.id, { status: "running", error: "", thinking: "", output: "" });
    try {
      await executeChat({
        url: request.url,
        headers: request.headers,
        body: request.body,
        useProxy: args.settings.useProxy && hasProxy,
        signal: args.signal,
        onUpdate: (view) => patch(args.id, { thinking: view.thinking, output: view.output }),
      });
      patch(args.id, { status: "ok", error: "" });
      return { kind: "ok" };
    } catch (error) {
      if (isAbortError(error) || args.signal.aborted) {
        patch(args.id, { status: "cancelled", error: "" });
        return { kind: "cancelled" };
      }
      const message = error instanceof Error ? error.message : "调用失败";
      patch(args.id, { status: "error", error: message });
      return { kind: "error", message };
    }
  }

  async function runCurrent() {
    if (busyRef.current) return;
    const id = rowsRef.current.length ? selectedIdRef.current : null;
    const source = id ? rowsRef.current.find((row) => row.id === id) : draftRef.current;
    if (!source) return;
    busyRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning({ mode: "single" });
    setBanner("");
    try {
      const result = await runCall({
        id,
        system: source.system,
        user: source.user,
        settings,
        signal: controller.signal,
      });
      if (result.kind === "error") setBanner("");
    } finally {
      busyRef.current = false;
      abortRef.current = null;
      setRunning(null);
    }
  }

  async function runBatch() {
    if (busyRef.current) return;
    try {
      resolveEndpoint(settings.baseUrl, settings.path);
      buildChatBody(settings, "检查", "检查");
      headersToRecord(settings.headers);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "配置无效");
      setConfigOpen(true);
      return;
    }
    const targets = rowsRef.current.filter((row) => !row.output.trim());
    if (!targets.length) {
      setNotice("没有 output 为空的行");
      return;
    }
    busyRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    const settingsSnap = settings;
    const stopSnap = stopOnError;
    let cursor = 0;
    let done = 0;
    let halt = false;
    setRunning({ mode: "batch", done: 0, total: targets.length });
    setBanner("");
    const worker = async () => {
      while (!halt && !controller.signal.aborted) {
        const index = cursor;
        cursor += 1;
        if (index >= targets.length) return;
        const target = targets[index];
        if (!target) return;
        const latest = rowsRef.current.find((row) => row.id === target.id) ?? target;
        const result = await runCall({
          id: latest.id,
          system: latest.system,
          user: latest.user,
          settings: settingsSnap,
          signal: controller.signal,
        });
        done += 1;
        setRunning({ mode: "batch", done, total: targets.length });
        if (result.kind === "cancelled") halt = true;
        if (result.kind === "error" && stopSnap) {
          halt = true;
          setBanner(result.message);
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
    } finally {
      busyRef.current = false;
      abortRef.current = null;
      setRunning(null);
    }
  }

  function cancel() {
    abortRef.current?.abort();
  }

  async function importFile(file: File) {
    try {
      const imported = await parseTableFile(file);
      const next = importedToRows(imported);
      dispatchRows({ type: "set", rows: next });
      setSelectedId(next[0]?.id ?? null);
      setFileName(file.name);
      setQuery("");
      setBanner("");
      setShowBatch(true);
      setNotice(`已导入 ${next.length} 条`);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "导入失败");
    }
  }

  function profileUrl(profile: ModelProfile): string {
    try {
      return resolveEndpoint(profile.settings.baseUrl, profile.settings.path);
    } catch {
      return profile.id;
    }
  }

  function applyPlannerText(text: string) {
    let parsed: ReturnType<typeof parsePlannerEnvelope>;
    try {
      parsed = parsePlannerEnvelope(JSON.parse(text) as unknown);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "JSON 无法解析");
      return;
    }
    const plan = parsed.records.filter((record) => record.section === "plan");
    const summary = parsed.records.filter((record) => record.section === "summary");
    if (plan.length) setPlanCards(plan);
    if (summary.length) setSummaryCards(summary);
    setSection(plan.length ? "plan" : "summary");
    setProfiles((current) => {
      const seen = new Set(current.map(profileUrl));
      const next = [...current];
      for (const profile of parsed.profiles) {
        const url = profileUrl(profile);
        if (seen.has(url)) continue;
        seen.add(url);
        next.push(profile);
      }
      return next;
    });
    if (parsed.primaryProfileId) setActiveProfileId(parsed.primaryProfileId);
    setShowBatch(false);
    setJsonOpen(false);
    setJsonText("");
    setBanner("");
    setNotice(
      parsed.authStripped
        ? `已导入 ${parsed.records.length} 条，文件中的 Authorization 已清空`
        : `已导入 ${parsed.records.length} 条`,
    );
  }

  async function importJsonFile(file: File) {
    try {
      applyPlannerText(await file.text());
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "无法读取 JSON");
    }
  }

  function stageFile(file: File | undefined) {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (name.endsWith(".json")) {
      void importJsonFile(file);
      return;
    }
    if (!name.endsWith(".csv") && !name.endsWith(".txt") && !name.endsWith(".xlsx") && !name.endsWith(".xls")) {
      setBanner("请上传 JSON、CSV 或 Excel");
      return;
    }
    if (rows.length) setDialog({ type: "replace", file });
    else void importFile(file);
  }

  function patchTurn(kind: SectionKind, cardId: string, turnId: string, partial: Partial<PromptTurn>) {
    const setCards = kind === "plan" ? setPlanCards : setSummaryCards;
    setCards((list) =>
      list.map((card) =>
        card.id === cardId
          ? { ...card, turns: card.turns.map((turn) => (turn.id === turnId ? { ...turn, ...partial } : turn)) }
          : card,
      ),
    );
  }

  async function runTurn(kind: SectionKind, cardId: string, turnId: string) {
    if (busyRef.current) return;
    const cards = kind === "plan" ? planRef.current : summaryRef.current;
    const card = cards.find((item) => item.id === cardId);
    const turn = card?.turns.find((item) => item.id === turnId);
    if (!card || !turn) return;
    if (!turn.prompt.trim()) {
      patchTurn(kind, cardId, turnId, { status: "error", error: "请填写用户提示词" });
      return;
    }
    const profile = profiles.find((item) => item.id === (turn.profileId || activeProfileId)) ?? activeProfile;
    if (!profile) return;
    let request: { url: string; headers: Record<string, string>; body: Record<string, unknown> };
    try {
      request = {
        url: resolveEndpoint(profile.settings.baseUrl, profile.settings.path),
        headers: headersToRecord(profile.settings.headers),
        body: buildChatBody(profile.settings, card.sysPrompt, turn.prompt),
      };
    } catch (error) {
      patchTurn(kind, cardId, turnId, { status: "error", error: error instanceof Error ? error.message : "配置无效" });
      return;
    }
    busyRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning({ mode: "single" });
    setRunningTurnId(turnId);
    patchTurn(kind, cardId, turnId, { status: "running", error: "", thinking: "", output: "" });
    try {
      await executeChat({
        url: request.url,
        headers: request.headers,
        body: request.body,
        useProxy: profile.settings.useProxy && hasProxy,
        signal: controller.signal,
        onUpdate: (view) => patchTurn(kind, cardId, turnId, { thinking: view.thinking, output: view.output }),
      });
      patchTurn(kind, cardId, turnId, { status: "ok", error: "" });
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        patchTurn(kind, cardId, turnId, { status: "cancelled", error: "" });
      } else {
        patchTurn(kind, cardId, turnId, { status: "error", error: error instanceof Error ? error.message : "调用失败" });
      }
    } finally {
      busyRef.current = false;
      abortRef.current = null;
      setRunningTurnId(null);
      setRunning(null);
    }
  }

  function exportCsv() {
    if (!rows.length) return;
    const stamp = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    const name = `prompt-call-${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}.csv`;
    downloadText(name, rowsToCsv(rows), "text/csv;charset=utf-8");
    setNotice("已导出 CSV");
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        if (!dialog) void runCurrent();
      }
      if (event.key === "Escape" && configOpen) setConfigOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!hydrated) {
    return (
      <div className="flex h-screen flex-col bg-[#f3efe6] text-[#1c1915]">
        <header className="flex shrink-0 items-center gap-3 border-b border-[#e4d9c8] bg-[#fbf7f0] px-4 py-2.5">
          <h1 className="text-base font-medium leading-5">提示词调用</h1>
          <AppSwitch current="prompt" />
        </header>
        <div className="grid flex-1 place-items-center text-sm text-[#6d665c]">正在打开本地会话…</div>
      </div>
    );
  }

  let endpoint = settings.baseUrl.trim();
  try {
    endpoint = resolveEndpoint(settings.baseUrl, settings.path);
  } catch {
    endpoint = "地址未完成";
  }

  const thinkingNote = !running && status === "ok" && !thinking.trim() ? NO_THINKING_NOTE : "";

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-[#f3efe6] text-[#1c1915] max-[960px]:h-auto max-[960px]:min-h-screen max-[960px]:overflow-auto"
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        stageFile(event.dataTransfer.files?.[0]);
      }}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-[#e4d9c8] bg-[#fbf7f0] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-medium leading-5">提示词调用</h1>
            <p className="truncate text-xs text-[#6d665c]">规划与总结分开，每条用户提示词自带思考过程和 output</p>
          </div>
          <AppSwitch current="prompt" />
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => jsonRef.current?.click()}>
            导入 JSON
          </button>
          <button type="button" className={btnSecondary} onClick={() => setJsonOpen(true)}>
            粘贴 JSON
          </button>
          <button type="button" className={btnSecondary} onClick={() => setShowBatch((current) => !current)}>
            {showBatch ? "返回规划/总结" : "批量表格"}
          </button>
          <button type="button" className={btnSecondary} onClick={() => fileRef.current?.click()}>
            导入表格
          </button>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => downloadText("提示词调用-模板.csv", templateCsv(), "text/csv;charset=utf-8")}
          >
            下载模板
          </button>
          <button type="button" className={btnSecondary} onClick={() => setConfigOpen(true)}>
            模型配置
          </button>
        </div>
        <input
          ref={jsonRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importJsonFile(file);
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt,.xlsx,.xls,text/csv"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            stageFile(file);
          }}
        />
      </header>

      {persistWarn && <div className="bg-amber-50 px-4 py-1.5 text-xs text-amber-900">{persistWarn}</div>}

      {rows.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#e4d9c8] bg-[#fbf7f0]/70 px-4 py-2">
          <span className="text-sm text-[#6d665c]">{fileName || "未命名表格"}</span>
          <label className="ml-auto flex items-center gap-1.5 text-sm text-[#6d665c]">
            并发
            <select
              className="h-8 rounded-md border border-[#e4d9c8] bg-white px-2 text-sm text-[#1c1915]"
              value={concurrency}
              disabled={Boolean(running)}
              onChange={(event) => setConcurrency(Number(event.target.value))}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={3}>3</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-sm text-[#6d665c]">
            <input
              type="checkbox"
              checked={stopOnError}
              disabled={Boolean(running)}
              onChange={(event) => setStopOnError(event.target.checked)}
            />
            遇错即停
          </label>
          <button type="button" className={btnSecondary} disabled={Boolean(running) || remaining === 0} onClick={() => void runBatch()}>
            {running?.mode === "batch" ? `批量进行中 ${running.done}/${running.total}` : `批量调用（剩余 ${remaining}）`}
          </button>
          <button type="button" className={btnSecondary} disabled={!rows.length} onClick={exportCsv}>
            导出 CSV
          </button>
          <button type="button" className={btnSecondary} disabled={Boolean(running)} onClick={() => setDialog({ type: "exit" })}>
            退出批量
          </button>
        </div>
      )}

      {!showBatch && (
        <main className="min-h-0 flex-1 overflow-auto">
          <PlannerWorkspace
            section={section}
            plan={planCards}
            summary={summaryCards}
            profiles={profiles}
            activeProfileId={activeProfile?.id ?? activeProfileId}
            runningTurnId={runningTurnId}
            onSection={setSection}
            onChange={(kind, cards) => (kind === "plan" ? setPlanCards(cards) : setSummaryCards(cards))}
            onRun={(kind, cardId, turnId) => void runTurn(kind, cardId, turnId)}
            onCancel={cancel}
          />
        </main>
      )}
      {showBatch && (
      <div className="flex min-h-0 flex-1 max-[960px]:flex-col">
        {rows.length > 0 && (
          <BatchRail
            rows={rows}
            visible={visibleRows}
            selectedId={selectedId}
            query={query}
            fileName={fileName}
            onQuery={setQuery}
            onSelect={setSelectedId}
          />
        )}
        <main className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-3 px-4 py-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[#e4d9c8] bg-[#fbf7f0] px-3 py-2 text-sm">
              <span className="min-w-0 truncate text-[#6d665c]" title={endpoint}>
                接口 <span className="text-[#1c1915]">{endpoint}</span>
              </span>
              <span className={settings.model.trim() ? "text-[#1c1915]" : "text-[#9f2d20]"}>
                模型 {settings.model.trim() || "未填写"}
              </span>
              <span className="text-[#6d665c]">流式 {JSON.stringify(streamBodyValue(settings))}</span>
              <span className="text-[#6d665c]">enable_thinking {settings.enableThinking ? "true" : "false"}</span>
              {hasProxy && <span className="text-[#6d665c]">代理 {settings.useProxy ? "开" : "关"}</span>}
              <button type="button" className={`${btnQuiet} ml-auto`} onClick={() => setConfigOpen(true)}>
                编辑配置
              </button>
            </div>

            {active && (
              <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
                <label className="block text-xs text-[#6d665c]">
                  traceid
                  <input
                    className={`${inputClass} mt-1`}
                    value={active.traceid}
                    onChange={(event) => editActive({ traceid: event.target.value })}
                  />
                </label>
                <label className="block text-xs text-[#6d665c]">
                  用户问
                  <input
                    className={`${inputClass} mt-1`}
                    value={active.question}
                    placeholder="列表里显示的短问题，不发给模型"
                    onChange={(event) => editActive({ question: event.target.value })}
                  />
                </label>
              </div>
            )}

            <div className="grid gap-3 lg:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                系统提示词
                <textarea
                  data-testid="system-prompt"
                  className={`${textareaClass} min-h-[148px]`}
                  value={system}
                  disabled={Boolean(running)}
                  placeholder="可选。留空则不传 system 消息。"
                  onChange={(event) => editActive({ system: event.target.value })}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                用户提示词
                <textarea
                  data-testid="user-prompt"
                  className={`${textareaClass} min-h-[148px]`}
                  value={user}
                  disabled={Boolean(running)}
                  placeholder="发给模型的 user 消息。"
                  onChange={(event) => editActive({ user: event.target.value })}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-sm text-[#6d665c]">
                模型版本
                <select
                  aria-label="模型版本"
                  data-testid="model-version"
                  className="h-10 max-w-56 rounded-md border border-[#e4d9c8] bg-white px-2 text-sm text-[#1c1915]"
                  value={activeProfile?.id ?? ""}
                  disabled={Boolean(running)}
                  onChange={(event) => selectProfile(event.target.value)}
                >
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name.trim() || "未命名"}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className={btnPrimary} data-testid="run" disabled={Boolean(running)} onClick={() => void runCurrent()}>
                {running?.mode === "single" && <span className="prompt-spinner" aria-hidden />}
                {running?.mode === "single" ? "生成中" : "模型调用"}
              </button>
              {running && (
                <button type="button" className={btnSecondary} onClick={cancel}>
                  取消
                </button>
              )}
              {active && (active.output || active.thinking) && !running && (
                <button
                  type="button"
                  className={btnQuiet}
                  onClick={() => dispatchRows({ type: "patch", id: active.id, patch: { thinking: "", output: "", status: "idle", error: "" } })}
                >
                  清空本条结果
                </button>
              )}
              <span className="text-sm text-[#6d665c]">
                {running?.mode === "single" && "正在生成…"}
                {running?.mode === "batch" && `批量进行中 ${running.done}/${running.total}。已发出的请求会跑完。`}
                {!running && status === "cancelled" && "已取消，已生成的片段仍保留。"}
                {!running && status === "ok" && active && "已写回当前行。"}
                {!running && status === "ok" && !active && "完成。"}
                {!running && !statusNote(status) && <span className="text-[#6d665c]">Ctrl+Enter 也可调用</span>}
              </span>
            </div>

            {shownError && (
              <div role="alert" className="rounded-md border border-rose-200 bg-[#f8e8e4] px-3 py-2 text-sm text-[#9f2d20]">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <strong className="font-medium">调用失败</strong>
                  <button
                    type="button"
                    className={btnQuiet}
                    onClick={() => {
                      setBanner("");
                      if (rowError) editActive({ error: "", status: "idle" });
                    }}
                  >
                    关闭
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans">{shownError}</pre>
              </div>
            )}

            <div className="grid gap-3 lg:grid-cols-2">
              <ResultBox
                label="思考过程"
                testId="thinking"
                value={thinking}
                note={thinkingNote}
                placeholder="若接口返回推理字段，或正文含 <think> 标签，会显示在这里。"
                disabled={Boolean(running)}
                onChange={(value) => editActive({ thinking: value })}
                onCopy={() => copyText(thinking, setNotice)}
              />
              <ResultBox
                label="output"
                hint="最终回答"
                testId="output"
                value={output}
                placeholder="模型的最终回答会显示在这里。"
                disabled={Boolean(running)}
                onChange={(value) => editActive({ output: value })}
                onCopy={() => copyText(output, setNotice)}
              />
            </div>
          </div>
        </main>
      </div>
      )}

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-30 grid place-items-center bg-[#1c1915]/20">
          <div className="rounded-lg bg-[#fbf7f0] px-6 py-4 text-sm shadow">松开以导入 JSON、CSV 或 Excel</div>
        </div>
      )}

      {configOpen && (
        <ConfigDrawer
          open
          profiles={profiles}
          activeId={activeProfile?.id ?? ""}
          settings={settings}
          systemPrompt={showBatch ? system : (section === "plan" ? planCards : summaryCards)[0]?.sysPrompt ?? ""}
          userPrompt={showBatch ? user : (section === "plan" ? planCards : summaryCards)[0]?.turns[0]?.prompt ?? ""}
          onClose={() => setConfigOpen(false)}
          onSelect={selectProfile}
          onRename={renameProfile}
          onAdd={addProfile}
          onDelete={deleteProfile}
          onChange={updateSettings}
        />
      )}

      {jsonOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#1c1915]/40 p-4">
          <div className="flex max-h-[80vh] w-full max-w-xl flex-col gap-3 rounded-lg border border-[#e4d9c8] bg-[#fbf7f0] p-5 shadow-xl">
            <h2 className="text-base font-medium">粘贴配置 JSON</h2>
            <p className="text-sm text-[#6d665c]">粘贴包含 data 数组的接口响应。Authorization 会被清空，不会保存密钥。</p>
            <textarea
              className={`${textareaClass} min-h-48 font-mono text-xs`}
              value={jsonText}
              placeholder='{"success":true,"data":[...]}'
              onChange={(event) => setJsonText(event.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={() => setJsonOpen(false)}>
                取消
              </button>
              <button type="button" className={btnPrimary} onClick={() => applyPlannerText(jsonText)}>
                导入
              </button>
            </div>
          </div>
        </div>
      )}

      {dialog && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#1c1915]/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#e4d9c8] bg-[#fbf7f0] p-5 shadow-xl">
            {dialog.type === "replace" ? (
              <>
                <h2 className="text-base font-medium">替换当前批量记录？</h2>
                <p className="mt-2 text-sm leading-6 text-[#6d665c]">
                  当前有 {rows.length} 条。导入「{dialog.file.name}」会替换它们。还没导出的调用结果会从这批记录里消失。
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" className={btnSecondary} onClick={() => setDialog(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className={btnPrimary}
                    onClick={() => {
                      const file = dialog.file;
                      setDialog(null);
                      void importFile(file);
                    }}
                  >
                    替换并导入
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-base font-medium">退出批量？</h2>
                <p className="mt-2 text-sm leading-6 text-[#6d665c]">
                  这批记录会从本页移除。当前这一条的提示词和结果会留在单条工作区里，其余行需要先导出 CSV 才能保住。
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" className={btnSecondary} onClick={() => setDialog(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className={btnPrimary}
                    onClick={() => {
                      if (active) {
                        setDraft({
                          system: active.system,
                          user: active.user,
                          thinking: active.thinking,
                          output: active.output,
                          status: active.status === "running" ? "idle" : active.status,
                          error: active.error,
                        });
                      }
                      dispatchRows({ type: "set", rows: [] });
                      setSelectedId(null);
                      setFileName(null);
                      setQuery("");
                      setDialog(null);
                    }}
                  >
                    退出批量
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-[#1c1915] px-3 py-1.5 text-sm text-white shadow">{notice}</div>
      )}
    </div>
  );
}

function statusNote(status: Draft["status"]): boolean {
  return status === "cancelled" || status === "ok" || status === "running";
}

function ResultBox({
  label,
  hint,
  testId,
  value,
  note,
  placeholder,
  disabled,
  onChange,
  onCopy,
}: {
  label: string;
  hint?: string;
  testId: string;
  value: string;
  note?: string;
  placeholder: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onCopy: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">
          {label}
          {hint && <span className="ml-2 text-xs font-normal text-[#6d665c]">{hint}</span>}
        </span>
        <button type="button" className={btnQuiet} onClick={onCopy} disabled={!value}>
          复制
        </button>
      </div>
      {note && <p className="text-xs leading-5 text-[#6d665c]">{note}</p>}
      <textarea
        data-testid={testId}
        className={`${textareaClass} min-h-[168px] ${label === "思考过程" ? "bg-[#f7f3ec]" : "bg-white"}`}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function useReducerState(): [Row[], (action: { type: "set"; rows: Row[] } | { type: "patch"; id: string; patch: Partial<Row> }) => void] {
  const [rows, setRows] = useState<Row[]>([]);
  const dispatch = useCallback((action: { type: "set"; rows: Row[] } | { type: "patch"; id: string; patch: Partial<Row> }) => {
    setRows((current) => rowsReducer(current, action));
  }, []);
  return [rows, dispatch];
}

async function copyText(text: string, notify: (message: string) => void) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notify("已复制");
  } catch {
    notify("复制失败，请手动选择文本");
  }
}
