"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppSwitch } from "@/components/app-switch";
import ConfigDrawer from "@/components/prompt/config-drawer";
import { PlannerWorkspace } from "@/components/prompt/planner-workspace";
import { btnPrimary, btnQuiet, btnSecondary, inputClass, textareaClass } from "@/components/prompt/ui";
import { uid } from "@/lib/prompt/id";
import { buildChatBody, executeChat, headersToRecord, isAbortError, resolveEndpoint, streamBodyValue } from "@/lib/prompt/request";
import { loadState, saveState, type PersistedState } from "@/lib/prompt/storage";
import { formatTaskTitle, parsePlannerJsonl, templateJsonl, type ImportTask, type PlannerCard, type PromptTurn, type SectionKind } from "@/lib/prompt/planner";
import { downloadText, importedToRows, parseTableFile, rowsToCsv, templateCsv } from "@/lib/prompt/table";
import {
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
  const [tasks, setTasks] = useState<ImportTask[]>([]);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [runningTurnId, setRunningTurnId] = useState<string | null>(null);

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
      setTasks(loaded.workspace.tasks);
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
      workspace: { plan: planCards, summary: summaryCards, tasks },
    };
    const timer = window.setTimeout(() => {
      const result = saveState(snapshot);
      setPersistWarn(
        result === "quota" ? "浏览器本地存储空间不足。当前内容还在页面里，刷新后可能丢失，请先导出 CSV。" : "",
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, profiles, activeProfileId, activeProfile, draft, rows, selectedId, fileName, concurrency, stopOnError, planCards, summaryCards, tasks]);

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
  const output = active ? active.output : draft.output;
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

  function renameTask(taskId: string, title: string) {
    const next = title.trim();
    if (!next) return;
    setTasks((current) => current.map((task) => (task.id === taskId ? { ...task, title: next } : task)));
  }

  function deleteTask(taskId: string) {
    setPlanCards((current) => current.filter((card) => card.taskId !== taskId));
    setSummaryCards((current) => current.filter((card) => card.taskId !== taskId));
    setTasks((current) => current.filter((task) => task.id !== taskId));
    setNotice("已删除该任务");
  }

  function applyPlannerText(text: string, sourceName = "") {
    let parsed: ReturnType<typeof parsePlannerJsonl>;
    try {
      parsed = parsePlannerJsonl(text);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "JSONL 无法解析");
      return;
    }
    const task = newImportTask(tasks, sourceName);
    const stamp = (card: PlannerCard): PlannerCard => ({ ...card, taskId: task.id });
    const plan = parsed.records.filter((record) => record.section === "plan").map(stamp);
    const summary = parsed.records.filter((record) => record.section === "summary").map(stamp);
    setPlanCards((current) => [...current, ...plan]);
    setSummaryCards((current) => [...current, ...summary]);
    setTasks((current) => [...current, task]);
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
    const lineCount = new Set(parsed.records.map((record) => record.lineId)).size;
    setJsonOpen(false);
    setJsonText("");
    setBanner("");
    setNotice(
      parsed.authStripped
        ? `已新建${task.title}，${lineCount} 条，文件中的 Authorization 已清空`
        : `已新建${task.title}，${lineCount} 条`,
    );
  }

  async function importJsonFile(file: File) {
    try {
      applyPlannerText(await file.text(), file.name);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "无法读取 JSONL");
    }
  }

  function stageFile(file: File | undefined) {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (name.endsWith(".jsonl") || name.endsWith(".txt")) {
      void importJsonFile(file);
      return;
    }
    setBanner("请上传 JSONL 文件，每行一条记录");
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
        body: buildChatBody(profile.settings, card.sysPrompt, turn.prompt, { stagePair: true }),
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
      if (event.key === "Escape" && configOpen) setConfigOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!hydrated) {
    return (
      <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#f3efe6] text-[#1c1915]">
        <header className="flex shrink-0 items-center gap-3 border-b border-[#e4d9c8] bg-[#fbf7f0] px-4 py-2.5">
          <h1 className="text-base font-medium leading-5">提示词测试</h1>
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

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden bg-[#f3efe6] text-[#1c1915]"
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
          <h1 className="min-w-0 text-base font-medium leading-5">提示词测试</h1>
          <AppSwitch current="prompt" />
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => jsonRef.current?.click()}>
            导入 JSONL
          </button>
          <button type="button" className={btnSecondary} onClick={() => setJsonOpen(true)}>
            粘贴 JSONL
          </button>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => downloadText("提示词测试-模板.jsonl", templateJsonl(), "application/x-ndjson;charset=utf-8")}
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
          accept=".jsonl,.txt,application/x-ndjson,text/plain"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importJsonFile(file);
          }}
        />
      </header>

      {persistWarn && <div className="bg-amber-50 px-4 py-1.5 text-xs text-amber-900">{persistWarn}</div>}


      <main className="min-h-0 flex-1 overflow-hidden">
          <PlannerWorkspace
            section={section}
            plan={planCards}
            summary={summaryCards}
            tasks={tasks}
            onDeleteTask={deleteTask}
            onRenameTask={renameTask}
            profiles={profiles}
            activeProfileId={activeProfile?.id ?? activeProfileId}
            runningTurnId={runningTurnId}
            onSection={setSection}
            onChange={(kind, cards) => (kind === "plan" ? setPlanCards(cards) : setSummaryCards(cards))}
            onRun={(kind, cardId, turnId) => void runTurn(kind, cardId, turnId)}
            onCancel={cancel}
          />
        </main>

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-30 grid place-items-center bg-[#1c1915]/20">
          <div className="rounded-lg bg-[#fbf7f0] px-6 py-4 text-sm shadow">松开以导入 JSONL，每行一条记录</div>
        </div>
      )}

      {configOpen && (
        <ConfigDrawer
          open
          profiles={profiles}
          activeId={activeProfile?.id ?? ""}
          settings={settings}
          systemPrompt={(section === "plan" ? planCards : summaryCards)[0]?.sysPrompt ?? ""}
          userPrompt={(section === "plan" ? planCards : summaryCards)[0]?.turns[0]?.prompt ?? ""}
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
            <h2 className="text-base font-medium">粘贴 JSONL</h2>
            <p className="text-sm text-[#6d665c]">每行一条。一行里的 plan 进规划，summary 进总结。系统提示词用 system_program 或 system_prompt，每一轮 turn1、turn2… 里的用户提示词用 user_program 或 user_prompt。</p>
            <textarea
              className={`${textareaClass} min-h-48 font-mono text-xs`}
              value={jsonText}
              placeholder={'{"traceid":"demo-1","plan":{"system_program":"...","turn1":{"user_program":"..."}},"summary":{"system_program":"...","turn1":{"user_program":"..."}}}'}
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

function newImportTask(existing: ImportTask[], fileName: string): ImportTask {
  const createdAt = new Date().toISOString();
  return {
    id: uid(),
    title: formatTaskTitle(new Date(createdAt), existing.map((task) => task.title)),
    fileName: fileName.trim(),
    createdAt,
  };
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
