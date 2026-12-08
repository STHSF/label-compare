"use client";

import { useState } from "react";

import { btnPrimary, btnQuiet, btnSecondary, inputClass, textareaClass } from "@/components/prompt/ui";
import {
  FIELD_LABELS,
  blankCard,
  blankTurn,
  displayField,
  nextTurnKey,
  orderedFieldKeys,
  turnLabel,
  turnNumber,
  type PlannerCard,
  type PromptTurn,
  type SectionKind,
} from "@/lib/prompt/planner";
import { NO_THINKING_NOTE, type ModelProfile } from "@/lib/prompt/types";

export function PlannerWorkspace({
  section,
  plan,
  summary,
  profiles,
  activeProfileId,
  runningTurnId,
  onSection,
  onChange,
  onRun,
  onCancel,
}: {
  section: SectionKind;
  plan: PlannerCard[];
  summary: PlannerCard[];
  profiles: ModelProfile[];
  activeProfileId: string;
  runningTurnId: string | null;
  onSection: (section: SectionKind) => void;
  onChange: (section: SectionKind, cards: PlannerCard[]) => void;
  onRun: (section: SectionKind, cardId: string, turnId: string) => void;
  onCancel: () => void;
}) {
  const cards = section === "plan" ? plan : summary;
  const [placeholders, setPlaceholders] = useState(() => ({ plan: blankCard("plan"), summary: blankCard("summary") }));
  const shown = cards.length ? cards : [placeholders[section]];

  function updateCard(cardId: string, patch: (card: PlannerCard) => PlannerCard) {
    const base = cards.length ? cards : [placeholders[section]];
    const next = base.map((card) => (card.id === cardId ? patch(card) : card));
    if (!cards.length) setPlaceholders((current) => ({ ...current, [section]: next[0] ?? current[section] }));
    onChange(section, next);
  }

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="配置类型">
        <TabButton active={section === "plan"} label="规划" count={plan.length} onClick={() => onSection("plan")} />
        <TabButton active={section === "summary"} label="总结" count={summary.length} onClick={() => onSection("summary")} />
        <span className="text-xs text-[#6d665c]">每行 JSONL 的 plan 在规划，summary 在总结。</span>
      </div>

      {shown.map((card) => (
        <article key={card.id} className="flex flex-col gap-3 rounded-xl border border-[#e4d9c8] bg-[#fbf7f0] p-3">
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-medium">{section === "plan" ? "规划" : "总结"}</h2>
            <span className="text-xs text-[#6d665c]">
              {card.imported
                ? [card.traceid && `trace_id ${card.traceid}`, textOf(card.fields.question) && `问题 ${textOf(card.fields.question)}`, textOf(card.fields.time) && String(card.fields.time)]
                    .filter(Boolean)
                    .join(" · ") || "已导入"
                : "尚未导入"}
            </span>
          </header>

          {card.imported && Object.keys(card.fields).length > 0 ? (
            <details className="rounded-md border border-[#e4d9c8] bg-white px-3 py-2">
              <summary className="cursor-pointer text-sm text-[#6d665c]">其他字段</summary>
              <div className="mt-2">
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

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            系统提示词
            <span className="text-xs font-normal text-[#6d665c]">{card.systemField}</span>
            <textarea
              className={`${textareaClass} min-h-40`}
              value={card.sysPrompt}
              disabled={runningTurnId !== null}
              placeholder="system_program 或 system_prompt"
              onChange={(event) => updateCard(card.id, (current) => ({ ...current, sysPrompt: event.target.value }))}
            />
          </label>

          {card.turns.map((turn, index) => (
            <TurnBlock
              key={turn.id}
              index={index}
              turn={turn}
              profiles={profiles}
              activeProfileId={activeProfileId}
              running={runningTurnId === turn.id}
              busy={runningTurnId !== null}
              onChange={(patch) =>
                updateCard(card.id, (current) => ({
                  ...current,
                  turns: current.turns.map((item) => (item.id === turn.id ? { ...item, ...patch } : item)),
                }))
              }
              onRun={() => onRun(section, card.id, turn.id)}
              onCancel={onCancel}
              onRemove={
                card.turns.length > 1
                  ? () =>
                      updateCard(card.id, (current) => ({
                        ...current,
                        turns: current.turns.filter((item) => item.id !== turn.id),
                      }))
                  : undefined
              }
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
  );
}

function TabButton({ active, label, count, onClick }: { active: boolean; label: string; count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={active ? btnPrimary : btnSecondary}
      onClick={onClick}
    >
      {label}
      <span className="text-xs opacity-80">{count ? `${count} 条` : "空"}</span>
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
  onChange,
  onRun,
  onCancel,
  onRemove,
}: {
  index: number;
  turn: PromptTurn;
  profiles: ModelProfile[];
  activeProfileId: string;
  running: boolean;
  busy: boolean;
  onChange: (patch: Partial<PromptTurn>) => void;
  onRun: () => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const note = !running && turn.status === "ok" && !turn.thinking.trim() ? NO_THINKING_NOTE : "";
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-[#e4d9c8] bg-[#f3efe6] p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {turnLabel(turn.key, index)}
          <span className="ml-2 text-xs font-normal text-[#6d665c]">
            {turnNumber(turn.key) == null ? "user_program / user_prompt" : `${turn.key} · user_program / user_prompt`}
          </span>
        </h3>
        {onRemove && (
          <button type="button" className={btnQuiet} disabled={busy} onClick={onRemove}>
            删除这条
          </button>
        )}
      </div>
      <textarea
        className={`${textareaClass} min-h-28 bg-white`}
        value={turn.prompt}
        disabled={busy}
        placeholder="发给模型的 user 消息。可以改模板，并填上用户问题。"
        onChange={(event) => onChange({ prompt: event.target.value, error: "", status: turn.status === "error" ? "idle" : turn.status })}
      />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-sm text-[#6d665c]">
          模型版本
          <select
            aria-label={`${turnLabel(turn.key, index)} 的模型版本`}
            className={`${inputClass} h-10 w-56`}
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
        <button type="button" className={btnPrimary} disabled={busy} onClick={onRun}>
          {running && <span className="prompt-spinner" aria-hidden />}
          {running ? "生成中" : "模型调用"}
        </button>
        <span className="text-xs text-[#6d665c]">只发送本段系统提示词和本轮用户提示词</span>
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
      <div className="grid gap-3 lg:grid-cols-2">
        <ResultColumn
          title="原始"
          thinking={turn.originalThinking}
          output={turn.originalOutput}
          readOnly
          thinkingPlaceholder="导入的 JSONL 里没有原始思考过程。"
          outputPlaceholder="导入的 JSONL 里没有原始 output。"
        />
        <ResultColumn
          title="重新调用"
          thinking={turn.thinking}
          output={turn.output}
          note={note}
          thinkingPlaceholder="本次模型调用的思考过程。"
          outputPlaceholder="本次模型调用的 output。"
          onThinking={(value) => onChange({ thinking: value })}
          onOutput={(value) => onChange({ output: value })}
        />
      </div>
    </section>
  );
}

function ResultColumn({
  title,
  thinking,
  output,
  readOnly,
  note,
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
  thinkingPlaceholder: string;
  outputPlaceholder: string;
  onThinking?: (value: string) => void;
  onOutput?: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-[#e4d9c8] bg-white p-2">
      <h4 className="text-sm font-medium">{title}</h4>
      <label className="flex flex-col gap-1 text-sm font-medium">
        思考过程
        {note && <span className="text-xs font-normal text-[#6d665c]">{note}</span>}
        <textarea
          className={`${textareaClass} min-h-28 ${readOnly ? "bg-[#f7f3ec]" : "bg-white"}`}
          value={thinking}
          readOnly={readOnly}
          placeholder={thinkingPlaceholder}
          onChange={(event) => onThinking?.(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        output
        <span className="text-xs font-normal text-[#6d665c]">{readOnly ? "导入原文" : "本次调用"}</span>
        <textarea
          className={`${textareaClass} min-h-28 ${readOnly ? "bg-[#f7f3ec]" : "bg-white"}`}
          value={output}
          readOnly={readOnly}
          placeholder={outputPlaceholder}
          onChange={(event) => onOutput?.(event.target.value)}
        />
      </label>
    </div>
  );
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}
