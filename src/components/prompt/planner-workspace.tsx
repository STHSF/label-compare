"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { btnPrimary, btnSecondary, textareaClass } from "@/components/prompt/ui";
import {
  FIELD_LABELS,
  blankCard,
  blankTurn,
  displayField,
  groupImportedRecords,
  nextTurnKey,
  orderedFieldKeys,
  turnLabel,
  turnNumber,
  type ImportTask,
  type PlannerCard,
  type PromptTurn,
  type SectionKind,
} from "@/lib/prompt/planner";
import { diffPieces, type DiffPiece } from "@/lib/prompt/diff";
import { NO_THINKING_NOTE, type ModelProfile } from "@/lib/prompt/types";

export function PlannerWorkspace({
  section,
  plan,
  summary,
  tasks,
  onDeleteTask,
  onRenameTask,
  profiles,
  activeProfileId,
  runningTurnId,
  onSection,
  onChange,
  onRun,
  onCancel,
  onPromptSample,
}: {
  section: SectionKind;
  plan: PlannerCard[];
  summary: PlannerCard[];
  tasks: ImportTask[];
  onDeleteTask: (taskId: string) => void;
  onRenameTask: (taskId: string, title: string) => void;
  profiles: ModelProfile[];
  activeProfileId: string;
  runningTurnId: string | null;
  onSection: (section: SectionKind) => void;
  onChange: (section: SectionKind, cards: PlannerCard[]) => void;
  onRun: (section: SectionKind, cardId: string, turnId: string) => void;
  onCancel: () => void;
  onPromptSample: (sample: {
    planSystem: string;
    planTurns: { key: string; prompt: string }[];
    summarySystem: string;
    summaryPrompt: string;
  }) => void;
}) {
  const records = useMemo(() => groupImportedRecords(plan, summary), [plan, summary]);
  const [picked, setPicked] = useState<string | null>(null);
  const [openTasks, setOpenTasks] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const skipRenameBlur = useRef(false);
  const selected = records.find((record) => record.lineId === picked) ?? records[0] ?? null;
  const newestId = tasks[tasks.length - 1]?.id ?? "";
  const [followedTask, setFollowedTask] = useState("");
  useEffect(() => {
    if (!newestId || newestId === followedTask) return;
    setFollowedTask(newestId);
    setOpenTasks((current) => (current.includes(newestId) ? current : [...current, newestId]));
    const first = records.find((record) => record.taskId === newestId);
    if (first) setPicked(first.lineId);
  }, [newestId, followedTask, records]);
  function commitTaskName(taskId: string) {
    if (skipRenameBlur.current) {
      skipRenameBlur.current = false;
      return;
    }
    const next = draftName.trim();
    if (next) onRenameTask(taskId, next);
    setRenaming(null);
  }

  const taskBuckets = tasks
    .map((task) => ({ task, rows: records.filter((record) => record.taskId === task.id) }))
    .filter((bucket) => bucket.rows.length > 0);
  const selectedCard = selected ? (section === "plan" ? selected.plan : selected.summary) : null;
  const [placeholders, setPlaceholders] = useState(() => ({ plan: blankCard("plan"), summary: blankCard("summary") }));
  const planCard = selected?.plan ?? (records.length ? null : placeholders.plan);
  const summaryCard = selected?.summary ?? (records.length ? null : placeholders.summary);
  useEffect(() => {
    onPromptSample({
      planSystem: planCard?.sysPrompt ?? "",
      planTurns: (planCard?.turns ?? []).map((turn) => ({ key: turn.key, prompt: turn.prompt })),
      summarySystem: summaryCard?.sysPrompt ?? "",
      summaryPrompt: summaryCard?.turns[0]?.prompt ?? "",
    });
  }, [onPromptSample, planCard, summaryCard]);
  const shown = selectedCard ? [selectedCard] : records.length ? [] : [placeholders[section]];
  const [expandAll, setExpandAll] = useState(0);
  const [extrasOpen, setExtrasOpen] = useState(false);

  function updateCard(cardId: string, patch: (card: PlannerCard) => PlannerCard) {
    const source = section === "plan" ? plan : summary;
    const base = source.length ? source : [placeholders[section]];
    const next = base.map((card) => (card.id === cardId ? patch(card) : card));
    if (!source.length) setPlaceholders((current) => ({ ...current, [section]: next[0] ?? current[section] }));
    onChange(section, next);
  }

  return (
    <div className="flex h-full min-h-0">
      {records.length > 0 && (
        <aside className="flex w-72 shrink-0 flex-col border-r border-[#e4d9c8] bg-[#f7f3ec]">
          <div className="flex items-center justify-between gap-3 border-b border-[#e4d9c8] px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-tight text-[#1c1915]">记录</h2>
              <p className="mt-0.5 text-[11px] leading-4 text-[#8a8175]">trace_id · 用户问</p>
            </div>
            <span className="shrink-0 rounded-full bg-[#e7e1d6] px-2 py-0.5 text-xs font-medium tabular-nums text-[#5c564e]">
              {records.length}
            </span>
          </div>
          <ul className="min-h-0 flex-1 space-y-2 overflow-auto p-2" data-testid="trace-list">
            {taskBuckets.map(({ task, rows }) => {
              const open = openTasks.includes(task.id);
              const confirming = pendingDelete === task.id;
              return (
                <li key={task.id}>
                  <div className="flex items-center gap-1 px-1">
                    <div className="flex min-w-0 flex-1 items-center gap-0.5">
                      {renaming === task.id ? (
                        <input
                          autoFocus
                          aria-label="任务名称"
                          className="min-w-0 flex-1 rounded border border-[#e4d9c8] bg-white px-1 py-0.5 text-sm text-[#1c1915]"
                          value={draftName}
                          onChange={(event) => setDraftName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") commitTaskName(task.id);
                            if (event.key === "Escape") {
                              skipRenameBlur.current = true;
                              setRenaming(null);
                            }
                          }}
                          onBlur={() => commitTaskName(task.id)}
                        />
                      ) : (
                        <button
                          type="button"
                          title="点击修改名称"
                          className="min-w-0 truncate text-left text-sm font-medium text-[#1c1915] hover:underline"
                          onClick={() => {
                            setPendingDelete(null);
                            setRenaming(task.id);
                            setDraftName(task.title);
                          }}
                        >
                          {task.title}
                        </button>
                      )}
                      {renaming !== task.id && (
                        <button
                          type="button"
                          className="shrink-0"
                          aria-expanded={open}
                          aria-label={open ? "收起任务" : "展开任务"}
                          onClick={() =>
                            setOpenTasks((current) => (current.includes(task.id) ? current.filter((id) => id !== task.id) : [...current, task.id]))
                          }
                        >
                          <TurnChevron open={open} />
                        </button>
                      )}
                    </div>
                    {!confirming && task.fileName ? <span className="min-w-0 truncate text-[11px] text-[#8a8175]">{task.fileName}</span> : null}
                    <span className="shrink-0 rounded-full bg-[#e7e1d6] px-1.5 text-[11px] font-medium tabular-nums text-[#5c564e]">{rows.length}</span>
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          className="shrink-0 text-xs font-medium text-[#9f2d20]"
                          onClick={() => {
                            onDeleteTask(task.id);
                            setPendingDelete(null);
                          }}
                        >
                          确认删除
                        </button>
                        <button type="button" className="shrink-0 text-xs text-[#6d665c]" onClick={() => setPendingDelete(null)}>
                          取消
                        </button>
                      </>
                    ) : (
                      <button type="button" className="shrink-0 text-xs text-[#6d665c] hover:text-[#9f2d20]" onClick={() => setPendingDelete(task.id)}>
                        删除
                      </button>
                    )}
                  </div>
                  {open && (
                    <ul className="mt-1 space-y-1">
                      {rows.map((record) => {
                        const active = record.lineId === selected?.lineId;
                        const traceid = record.traceid || "无 trace_id";
                        const question = record.question || "无用户问";
                        return (
                          <li key={record.lineId}>
                            <button
                              type="button"
                              aria-current={active ? "true" : undefined}
                              title={`${traceid}\n${question}`}
                              className={`flex w-full flex-col items-start gap-1 rounded-lg px-3 py-2.5 text-left transition-colors ${
                                active
                                  ? "bg-[#fbf7f0] shadow-[inset_3px_0_0_#1e3a5f] ring-1 ring-[#e0d8cc]"
                                  : "hover:bg-[#efeae0]"
                              }`}
                              onClick={() => setPicked(record.lineId)}
                            >
                              <span className="w-full truncate font-mono text-[13px] font-semibold leading-5 text-[#1c1915]">{traceid}</span>
                              <span className="w-full truncate text-[11px] leading-4 text-[#8a8175]">{question}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </aside>
      )}
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto flex w-full max-w-[1760px] flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="配置类型">
              <TabButton active={section === "plan"} label="规划" onClick={() => onSection("plan")} />
              <TabButton active={section === "summary"} label="总结" onClick={() => onSection("summary")} />
              <span className="text-xs text-[#6d665c]">左侧选一条记录，右侧只显示这一条的规划和总结。</span>
            </div>
            <button type="button" className={`${btnSecondary} ml-auto shrink-0`} onClick={() => setExpandAll((current) => current + 1)}>
              全部展开
            </button>
          </div>

          {records.length > 0 && !selectedCard && (
            <p className="text-sm text-[#6d665c]">这条记录没有{section === "plan" ? "规划" : "总结"}内容。</p>
          )}

          {shown.map((card) => (
            <article key={card.id} className="flex flex-col gap-3 rounded-xl border border-[#e4d9c8] bg-[#fbf7f0] p-3">
              {cardAbovePrompt(card) ? <CardAbovePrompt card={card} section={section} extrasOpen={extrasOpen} onExtrasToggle={setExtrasOpen} /> : null}
              <div className="sticky top-0 z-10 -mx-3 bg-[#fbf7f0] px-3 py-2 shadow-[0_8px_8px_-8px_rgba(28,25,21,0.35)]">
                <SystemPromptField
                  field={card.systemField}
                  original={card.originalSysPrompt}
                  value={card.sysPrompt}
                  disabled={runningTurnId !== null}
                  expandAll={expandAll}
                  onChange={(value) => updateCard(card.id, (current) => ({ ...current, sysPrompt: value }))}
                />
              </div>

              {card.turns.map((turn, index) => (
                <TurnBlock
                  key={turn.id}
                  index={index}
                  turn={turn}
                  profiles={profiles}
                  activeProfileId={activeProfileId}
                  running={runningTurnId === turn.id}
                  busy={runningTurnId !== null}
                  expandAll={expandAll}
                  onChange={(patch) =>
                    updateCard(card.id, (current) => ({
                      ...current,
                      turns: current.turns.map((item) => (item.id === turn.id ? { ...item, ...patch } : item)),
                    }))
                  }
                  onRun={() => onRun(section, card.id, turn.id)}
                  onCancel={onCancel}
                />
              ))}

              <button
                type="button"
                className={btnSecondary}
                disabled={runningTurnId !== null}
                onClick={() =>
                  updateCard(card.id, (current) => ({
                    ...current,
                    turns: [...current.turns, blankTurn("", activeProfileId, nextTurnKey(current.turns))],
                  }))
                }
              >
                添加用户提示词
              </button>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

function cardAbovePrompt(card: PlannerCard): boolean {
  return !card.imported || Object.keys(card.fields).length > 0;
}

function CardAbovePrompt({
  card,
  section,
  extrasOpen,
  onExtrasToggle,
}: {
  card: PlannerCard;
  section: SectionKind;
  extrasOpen: boolean;
  onExtrasToggle: (open: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {card.imported && Object.keys(card.fields).length > 0 ? (
        <details className="rounded-md border border-[#e4d9c8] bg-white px-3 py-2" open={extrasOpen} onToggle={(event) => onExtrasToggle(event.currentTarget.open)}>
          <summary className="cursor-pointer text-sm text-[#6d665c]">其他字段</summary>
          <div className="mt-2 max-h-48 overflow-auto">
            <RecordFields card={card} />
          </div>
        </details>
      ) : null}
      {card.imported ? null : (
        <p className="text-sm text-[#6d665c]">
          {section === "plan"
            ? "还没有规划内容。导入 JSONL 后，每行的 plan.system_program（或 system_prompt）和 turn1、turn2… 会显示在这里。"
            : "还没有总结内容。导入后，summary 上的 system_program 和 user_program 会显示成一段，而不是 Turn 1、Turn 2。"}
        </p>
      )}
    </div>
  );
}

function TabButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={active} className={active ? btnPrimary : btnSecondary} onClick={onClick}>
      {label}
    </button>
  );
}

function RecordFields({ card }: { card: PlannerCard }) {
  const keys = orderedFieldKeys(card.fields);
  return (
    <div className="flex flex-col gap-2">
      {card.authStripped && (
        <p className="rounded-md bg-[#fff7e8] px-3 py-2 text-xs text-[#7a5b12]">
          文件里的 Authorization 已清空，不会写入模型版本。需要密钥时在「模型配置」里自行填写，只保存在这台浏览器。
        </p>
      )}
      <dl className="grid gap-2 md:grid-cols-2">
        {keys.map((key) => (
          <div key={key} className={key === "desc" || key === "sysPrompt" || key === "userPrompt" || key === "modelParams" ? "md:col-span-2" : ""}>
            <dt className="text-xs text-[#6d665c]">
              {FIELD_LABELS[key] || key}
              <span className="ml-1 font-mono text-[10px]">{key}</span>
            </dt>
            <dd className="mt-1 rounded-md border border-[#e4d9c8] bg-white px-2 py-1.5 text-sm">
              <FieldValue value={card.fields[key]} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function FieldValue({ value }: { value: unknown }) {
  const text = displayField(value);
  if (!text) return <span className="text-[#8a8175]">空</span>;
  if (text.length > 160 || text.includes("\n")) {
    return <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-5">{text}</pre>;
  }
  return <span className="break-all">{text}</span>;
}

function TurnBlock({
  index,
  turn,
  profiles,
  activeProfileId,
  running,
  busy,
  expandAll,
  onChange,
  onRun,
  onCancel,
}: {
  index: number;
  turn: PromptTurn;
  profiles: ModelProfile[];
  activeProfileId: string;
  running: boolean;
  busy: boolean;
  expandAll: number;
  onChange: (patch: Partial<PromptTurn>) => void;
  onRun: () => void;
  onCancel: () => void;
}) {
  const note = !running && turn.status === "ok" && !turn.thinking.trim() ? NO_THINKING_NOTE : "";
  const foldable = turnNumber(turn.key) != null;
  const [open, setOpen] = useState(true);
  const [thinkingOpen, setThinkingOpen] = useState(true);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const [outputExpanded, setOutputExpanded] = useState(false);
  useEffect(() => {
    if (running) setOpen(true);
  }, [running]);
  useEffect(() => {
    if (!expandAll) return;
    setOpen(true);
    setThinkingOpen(true);
    setPromptExpanded(true);
    setThinkingExpanded(true);
    setOutputExpanded(true);
  }, [expandAll]);
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-[#e4d9c8] bg-[#f3efe6] p-3">
      <div className="flex flex-nowrap items-center gap-2">
        {foldable ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium disabled:cursor-not-allowed"
            aria-expanded={open}
            disabled={running}
            onClick={() => setOpen((current) => !current)}
          >
            <span className="inline-flex shrink-0 items-center gap-0.5">
              {turnLabel(turn.key, index)}
              <TurnChevron open={open} />
              <span className="sr-only">{open ? "收起本轮" : "展开本轮"}</span>
            </span>
            <span className="min-w-0 truncate text-xs font-normal text-[#6d665c]">
              {`${turn.key} · user_program / user_prompt`}
              {!open && <span className="ml-2 text-[#8a8175]">{turn.prompt.replace(/\s+/g, " ").slice(0, 42)}</span>}
            </span>
          </button>
        ) : (
          <h3 className="min-w-0 flex-1 text-sm font-medium">
            {turnLabel(turn.key, index)}
            <span className="ml-2 text-xs font-normal text-[#6d665c]">user_program / user_prompt</span>
          </h3>
        )}
        {open && <ContentSizeButton expanded={promptExpanded} onClick={() => setPromptExpanded((current) => !current)} />}
      </div>
      {open && (
        <>
      <UserPromptField
        original={turn.originalPrompt}
        value={turn.prompt}
        disabled={busy}
        expanded={promptExpanded}
        onChange={(next) => onChange({ prompt: next, error: "", status: turn.status === "error" ? "idle" : turn.status })}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-sm text-[#6d665c]">
          模型版本
          <select
            aria-label={`${turnLabel(turn.key, index)} 的模型版本`}
            className="h-10 w-56 shrink-0 rounded-md border border-[#e4d9c8] bg-white px-2.5 text-sm text-[#1c1915] outline-none focus:border-[#1e3a5f]"
            value={turn.profileId || activeProfileId}
            disabled={busy}
            onChange={(event) => onChange({ profileId: event.target.value })}
          >
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name.trim() || "未命名"}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={`${btnPrimary} shrink-0`} disabled={busy} onClick={onRun}>
          {running && <span className="prompt-spinner" aria-hidden />}
          {running ? "生成中" : "模型调用"}
        </button>
        <span className="min-w-0 text-xs leading-5 text-[#6d665c]">只发送本段系统提示词和本轮用户提示词</span>
        {running && (
          <button type="button" className={btnSecondary} onClick={onCancel}>
            取消
          </button>
        )}
      </div>
      {turn.error && (
        <p role="alert" className="rounded-md bg-[#f8e8e4] px-3 py-2 text-sm text-[#9f2d20]">
          {turn.error}
        </p>
      )}
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <ResultColumn
          title="原始"
          thinking={turn.originalThinking}
          output={turn.originalOutput}
          readOnly
          thinkingOpen={thinkingOpen}
          onToggleThinking={() => setThinkingOpen((current) => !current)}
          thinkingExpanded={thinkingExpanded}
          onToggleThinkingSize={() => setThinkingExpanded((current) => !current)}
          outputExpanded={outputExpanded}
          onToggleOutputSize={() => setOutputExpanded((current) => !current)}
          thinkingPlaceholder="导入的 JSONL 里没有原始思考过程。"
          outputPlaceholder="导入的 JSONL 里没有原始 output。"
        />
        <ResultColumn
          title="重新调用"
          thinking={turn.thinking}
          output={turn.output}
          note={note}
          thinkingOpen={thinkingOpen}
          onToggleThinking={() => setThinkingOpen((current) => !current)}
          thinkingExpanded={thinkingExpanded}
          onToggleThinkingSize={() => setThinkingExpanded((current) => !current)}
          outputExpanded={outputExpanded}
          onToggleOutputSize={() => setOutputExpanded((current) => !current)}
          thinkingPlaceholder="本次模型调用的思考过程。"
          outputPlaceholder="本次模型调用的 output。"
          onThinking={(value) => onChange({ thinking: value })}
          onOutput={(value) => onChange({ output: value })}
        />
      </div>
        </>
      )}
    </section>
  );
}

function ResultColumn({
  title,
  thinking,
  output,
  readOnly,
  note,
  thinkingOpen,
  onToggleThinking,
  thinkingExpanded,
  onToggleThinkingSize,
  outputExpanded,
  onToggleOutputSize,
  thinkingPlaceholder,
  outputPlaceholder,
  onThinking,
  onOutput,
}: {
  title: string;
  thinking: string;
  output: string;
  readOnly?: boolean;
  note?: string;
  thinkingOpen: boolean;
  onToggleThinking: () => void;
  thinkingExpanded: boolean;
  onToggleThinkingSize: () => void;
  outputExpanded: boolean;
  onToggleOutputSize: () => void;
  thinkingPlaceholder: string;
  outputPlaceholder: string;
  onThinking?: (value: string) => void;
  onOutput?: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-md border border-[#e4d9c8] bg-white p-2">
      <h4 className="text-sm font-medium">{title}</h4>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-0.5 text-left text-sm font-medium"
            aria-expanded={thinkingOpen}
            onClick={onToggleThinking}
          >
            <span>思考过程</span>
            <TurnChevron open={thinkingOpen} />
            <span className="sr-only">{thinkingOpen ? "收起" : "展开"}</span>
          </button>
          {thinkingOpen && (
            <div className="ml-auto">
              <ContentSizeButton expanded={thinkingExpanded} onClick={onToggleThinkingSize} />
            </div>
          )}
        </div>
        {thinkingOpen && (
          <textarea
            rows={1}
            className={`${textareaClass} resize-none overflow-y-auto ${thinkingExpanded ? "h-40 min-h-40" : "h-11 min-h-11"} ${readOnly ? "bg-[#f7f3ec]" : "bg-white"}`}
            value={thinking}
            readOnly={readOnly}
            placeholder={note || thinkingPlaceholder}
            onChange={(event) => onThinking?.(event.target.value)}
          />
        )}
      </div>
      <div className="flex flex-col gap-1 text-sm font-medium">
        <div className="flex items-center justify-between gap-2">
          <span>
            output
            <span className="ml-2 text-xs font-normal text-[#6d665c]">{readOnly ? "导入原文" : "本次调用"}</span>
          </span>
          <ContentSizeButton expanded={outputExpanded} onClick={onToggleOutputSize} />
        </div>
        <textarea
          className={`${textareaClass} overflow-y-auto ${outputExpanded ? "h-64 min-h-64" : "h-28 min-h-28"} ${readOnly ? "bg-[#f7f3ec]" : "bg-white"}`}
          value={output}
          readOnly={readOnly}
          placeholder={outputPlaceholder}
          onChange={(event) => onOutput?.(event.target.value)}
        />
      </div>
    </div>
  );
}

function UserPromptField({
  original,
  value,
  disabled,
  expanded,
  onChange,
}: {
  original: string;
  value: string;
  disabled: boolean;
  expanded: boolean;
  onChange: (value: string) => void;
}) {
  const [height, setHeight] = useState(112);
  useEffect(() => {
    setHeight(expanded ? 256 : 112);
  }, [expanded]);
  const pieces = diffPieces(original, value);
  return (
    <div className="grid min-w-0 grid-cols-2 gap-3">
      <PromptPane
        label="原始 · 不可修改"
        pieces={pieces}
        side="original"
        height={height}
        onHeight={setHeight}
        empty={original ? undefined : "导入的 JSONL 里没有用户提示词。"}
      />
      <PromptPane
        label="修改后 · 调用使用这份"
        pieces={pieces}
        side="edited"
        height={height}
        onHeight={setHeight}
        value={value}
        disabled={disabled}
        placeholder="发给模型的 user 消息。可以改模板，并填上用户问题。"
        onChange={onChange}
      />
    </div>
  );
}

function SystemPromptField({
  field,
  original,
  value,
  disabled,
  expandAll,
  onChange,
}: {
  field: string;
  original: string;
  value: string;
  disabled: boolean;
  expandAll: number;
  onChange: (value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState(160);
  useEffect(() => {
    if (!expandAll) return;
    setExpanded(true);
    setHeight(320);
  }, [expandAll]);
  const pieces = diffPieces(original, value);
  const toggleHeight = () => {
    const next = expanded ? 160 : 320;
    setExpanded((current) => !current);
    setHeight(next);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 text-sm font-medium">
          系统提示词
          <span className="ml-2 text-xs font-normal text-[#6d665c]">{field}</span>
        </div>
        <ContentSizeButton expanded={expanded} onClick={toggleHeight} />
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <PromptPane
          label="原始 · 不可修改"
          pieces={pieces}
          side="original"
          height={height}
          onHeight={setHeight}
          empty={original ? undefined : "导入的 JSONL 里没有系统提示词。"}
        />
        <PromptPane
          label="修改后 · 调用使用这份"
          pieces={pieces}
          side="edited"
          height={height}
          onHeight={setHeight}
          value={value}
          disabled={disabled}
          placeholder="system_program 或 system_prompt"
          onChange={onChange}
        />
      </div>
    </div>
  );
}

function PromptPane({
  label,
  pieces,
  side,
  height,
  onHeight,
  empty,
  value,
  disabled,
  placeholder,
  onChange,
}: {
  label: string;
  pieces: DiffPiece[];
  side: "original" | "edited";
  height: number;
  onHeight: (height: number) => void;
  empty?: string;
  value?: string;
  disabled?: boolean;
  placeholder?: string;
  onChange?: (value: string) => void;
}) {
  const lines = pieceLines(pieces, side);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [lineHeights, setLineHeights] = useState<number[]>([]);
  const drag = useRef<{ y: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const next = lineRefs.current.map((node) => node?.offsetHeight ?? 24);
    setLineHeights((current) => (current.length === next.length && current.every((item, index) => item === next[index]) ? current : next));
  }, [pieces, side, value, height]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!drag.current) return;
      onHeight(Math.min(640, Math.max(96, drag.current.height + event.clientY - drag.current.y)));
    };
    const up = () => {
      drag.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [onHeight]);
  const gutterWidth = `${Math.max(2, String(lines.length).length) + 1}ch`;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-[#6d665c]">{label}</span>
      <div className="overflow-hidden rounded-md border border-[#e4d9c8] bg-white">
        <div ref={scrollerRef} className="overflow-auto bg-white" style={{ height }}>
          <div className="flex min-h-full">
            <div aria-hidden className="shrink-0 select-none border-r border-[#e4d9c8] bg-white pt-2 text-right text-xs leading-6 text-[#8a8175]" style={{ width: gutterWidth }}>
              {lines.map((_, index) => (
                <div key={index} className="px-1" style={{ height: lineHeights[index] || 24 }}>
                  {index + 1}
                </div>
              ))}
            </div>
            <div className="relative min-w-0 flex-1">
              <div className="px-3 py-2 text-sm leading-6">
                {lines.map((line, index) => (
                  <div
                    key={index}
                    ref={(node) => {
                      lineRefs.current[index] = node;
                    }}
                    className="min-h-6 whitespace-pre-wrap break-words"
                  >
                    {line.length ? line.map((piece, pieceIndex) => <DiffSpan key={pieceIndex} piece={piece} />) : index === 0 && lines.length === 1 && empty ? <span className="text-[#6d665c]/70">{empty}</span> : "\u00a0"}
                  </div>
                ))}
              </div>
              {onChange ? (
                <textarea
                  className={`absolute inset-0 resize-none overflow-hidden whitespace-pre-wrap break-words bg-transparent px-3 py-2 text-sm leading-6 outline-none ${value ? "text-transparent caret-[#1c1915]" : "text-[#1c1915] placeholder:text-[#6d665c]/70"}`}
                  value={value}
                  disabled={disabled}
                  placeholder={placeholder}
                  onChange={(event) => onChange(event.target.value)}
                  onWheel={(event) => {
                    const scroller = scrollerRef.current;
                    if (!scroller) return;
                    scroller.scrollTop += event.deltaY;
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="调整高度"
          className="h-2 cursor-ns-resize border-t border-[#e4d9c8] bg-[#f7f3ec]"
          onPointerDown={(event) => {
            drag.current = { y: event.clientY, height };
            event.preventDefault();
          }}
        />
      </div>
    </div>
  );
}

function pieceLines(pieces: DiffPiece[], side: "original" | "edited"): DiffPiece[][] {
  const visible = pieces.filter((piece) => (side === "original" ? piece.type !== "add" : piece.type !== "del"));
  const lines: DiffPiece[][] = [[]];
  for (const piece of visible) {
    const parts = piece.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ type: piece.type, text: part });
    });
  }
  return lines.length ? lines : [[]];
}

function DiffSpan({ piece }: { piece: DiffPiece }) {
  const mark = piece.type === "del" ? "rounded-sm bg-[#f4c7c3] text-[#7a1f16] line-through" : piece.type === "add" ? "rounded-sm bg-[#cfe8d4] text-[#1d5c32]" : "";
  return <span className={mark}>{piece.text}</span>;
}

function ContentSizeButton({ expanded, onClick }: { expanded: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="shrink-0 text-xs font-medium text-[#1e3a5f] hover:underline"
      aria-expanded={expanded}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {expanded ? "收起内容" : "展开内容"}
    </button>
  );
}

function TurnChevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-4 w-4 shrink-0 text-[#5c564e] transition-transform ${open ? "rotate-90" : ""}`}>
      <path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

