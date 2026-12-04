"use client";

import { useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MarkdownBody } from "@/components/markdown-body";
import { ReferView } from "@/components/refer-view";
import { displayId } from "@/lib/align";
import { parseRefer } from "@/lib/refer";
import { clauseDiff, type DiffPiece } from "@/lib/text";
import type { AlignedPair, SideRecord } from "@/lib/types";

export function RecordView({ pair }: { pair: AlignedPair }) {
  const [answerOpen, setAnswerOpen] = useState(false);
  const [referOpen, setReferOpen] = useState(false);
  const reasonDiff =
    pair.reasonDiff && pair.left && pair.right
      ? clauseDiff(pair.left.businessReason, pair.right.businessReason)
      : null;
  const complianceReasonDiff =
    pair.complianceReasonDiff && pair.left && pair.right
      ? clauseDiff(pair.left.complianceReason, pair.right.complianceReason)
      : null;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-3 px-3 py-3 pb-8 md:px-5">
      <QuestionBanner pair={pair} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <ColumnHead
          tone="prod"
          title="生产"
          record={pair.left}
          missing={pair.oneSided === "right"}
        />
        <ColumnHead
          tone="test"
          title="测试"
          record={pair.right}
          missing={pair.oneSided === "left"}
        />

        <Field
          label="业务结论"
          diff={pair.conclusionDiff}
          left={pair.left?.businessConclusion ?? ""}
          right={pair.right?.businessConclusion ?? ""}
          leftMissing={!pair.left}
          rightMissing={!pair.right}
          extraLeft={pair.left ? <Score value={pair.left.businessScore} diff={pair.scoreDiff} /> : null}
          extraRight={pair.right ? <Score value={pair.right.businessScore} diff={pair.scoreDiff} /> : null}
          emphasize
        />
        <Field
          label="业务原因"
          diff={pair.reasonDiff}
          left={pair.left?.businessReason ?? ""}
          right={pair.right?.businessReason ?? ""}
          leftMissing={!pair.left}
          rightMissing={!pair.right}
          leftPieces={reasonDiff?.left}
          rightPieces={reasonDiff?.right}
        />
        <LongBlock
          label="回答"
          diff={pair.answerDiff}
          collapsible={isLong(pair.left?.answer) || isLong(pair.right?.answer)}
          open={answerOpen}
          onToggle={() => setAnswerOpen((open) => !open)}
          openLabel="展开回答"
          closeLabel="收起回答"
          left={pair.left}
          right={pair.right}
          render={(record) => <MarkdownBody text={record.answer} />}
        />
        <LongBlock
          label="参考"
          diff={pair.referDiff}
          collapsible={referNeedsClip(pair.left?.refer) || referNeedsClip(pair.right?.refer)}
          open={referOpen}
          onToggle={() => setReferOpen((open) => !open)}
          openLabel="展开参考"
          closeLabel="收起参考"
          left={pair.left}
          right={pair.right}
          meta={(record) => referMeta(record.refer)}
          render={(record) => <ReferView text={record.refer} />}
        />
      </div>
      <ComplianceBlock pair={pair} reasonPieces={complianceReasonDiff} />
    </div>
  );
}

function QuestionBanner({ pair }: { pair: AlignedPair }) {
  const { question } = pair;
  return (
    <section className="rounded-2xl border border-[#e4d9c8] bg-[#fffdf8] px-4 py-3 shadow-[0_1px_0_rgba(60,42,20,0.04)]">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-medium tracking-wide text-[#8a8175]">当前问题</p>
        <span className="text-xs text-[#a3988b]">序号 {displayId(pair)}</span>
        <span className="text-xs text-[#a3988b]">{question.note}</span>
      </div>
      {question.shared ? (
        <p className="mt-1.5 whitespace-pre-wrap text-base leading-7 text-[#1c1915]">
          {question.shared}
        </p>
      ) : question.left || question.right ? (
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <p className="whitespace-pre-wrap text-sm leading-6">
            <span className="mr-2 text-xs font-medium text-[#1e3a5f]">生产</span>
            {question.left || "（未提取到）"}
          </p>
          <p className="whitespace-pre-wrap text-sm leading-6">
            <span className="mr-2 text-xs font-medium text-[#115e59]">测试</span>
            {question.right || "（未提取到）"}
          </p>
        </div>
      ) : (
        <p className="mt-1.5 text-sm text-[#8a8175]">这一条没有可展示的问题文本。</p>
      )}
    </section>
  );
}

function ColumnHead({
  tone,
  title,
  record,
  missing,
}: {
  tone: "prod" | "test";
  title: string;
  record: SideRecord | null;
  missing: boolean;
}) {
  const bar = tone === "prod" ? "bg-[#1e3a5f]" : "bg-[#115e59]";
  return (
    <div className="overflow-hidden rounded-xl border border-[#e4d9c8] bg-white">
      <div className={`flex items-center justify-between px-4 py-2 text-white ${bar}`}>
        <h2 className="text-sm font-semibold tracking-wide">{title}</h2>
        <span className="font-mono text-xs opacity-80">
          {record ? `序号 ${record.rawId}` : "无此序号"}
        </span>
      </div>
      {missing ? (
        <p className="px-4 py-3 text-sm text-[#8a8175]">
          {title}结果里没有这个序号。
        </p>
      ) : null}
    </div>
  );
}

function Field({
  label,
  diff,
  left,
  right,
  leftMissing,
  rightMissing,
  extraLeft,
  extraRight,
  leftPieces,
  rightPieces,
  emphasize,
}: {
  label: string;
  diff: boolean;
  left: string;
  right: string;
  leftMissing: boolean;
  rightMissing: boolean;
  extraLeft?: ReactNode;
  extraRight?: ReactNode;
  leftPieces?: DiffPiece[];
  rightPieces?: DiffPiece[];
  emphasize?: boolean;
}) {
  return (
    <>
      <FieldCard
        label={label}
        diff={diff && !leftMissing}
        missing={leftMissing}
        extra={extraLeft}
        emphasize={emphasize}
        text={left}
        pieces={leftPieces}
      />
      <FieldCard
        label={label}
        diff={diff && !rightMissing}
        missing={rightMissing}
        extra={extraRight}
        emphasize={emphasize}
        text={right}
        pieces={rightPieces}
      />
    </>
  );
}

function FieldCard({
  label,
  diff,
  missing,
  extra,
  emphasize,
  text,
  pieces,
}: {
  label: string;
  diff: boolean;
  missing: boolean;
  extra?: ReactNode;
  emphasize?: boolean;
  text: string;
  pieces?: DiffPiece[];
}) {
  if (missing) {
    return (
      <div className="rounded-xl border border-dashed border-[#ddd4c6] bg-[#f7f3ec] px-4 py-3 text-sm text-[#8a8175]">
        {label} · 这一侧没有记录
      </div>
    );
  }
  return (
    <section
      className={`rounded-xl border px-4 py-3 ${
        diff ? "border-[#e2b15a] bg-[#fff8ec]" : "border-[#e7e0d4] bg-white"
      }`}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-medium tracking-wide text-[#8a8175]">{label}</h3>
        {diff ? (
          <Badge variant="outline" className="border-[#e2b15a] bg-[#fff1d6] text-[#8a4b08]">
            不一致
          </Badge>
        ) : null}
        {extra}
      </div>
      {emphasize ? (
        <p className="whitespace-pre-wrap text-[15px] leading-7 font-medium text-[#1c1915]">
          {text.trim() ? text : "（空）"}
        </p>
      ) : (
        <DiffText text={text} pieces={pieces} />
      )}
    </section>
  );
}

function Score({ value, diff }: { value: string; diff: boolean }) {
  return (
    <span className={`text-xs ${diff ? "text-[#8a4b08]" : "text-[#8a8175]"}`}>
      业务评分 {value.trim() ? value : "（空）"}
      {diff ? " · 不一致" : ""}
    </span>
  );
}

function DiffText({ text, pieces }: { text: string; pieces?: DiffPiece[] }) {
  if (!text.trim()) return <p className="text-sm text-[#8a8175]">（空）</p>;
  if (!pieces) {
    return <p className="whitespace-pre-wrap text-sm leading-6 text-[#1c1915]">{text}</p>;
  }
  return (
    <p className="whitespace-pre-wrap text-sm leading-6 text-[#1c1915]">
      {pieces.map((piece, index) =>
        piece.type === "diff" ? (
          <mark key={index} className="rounded-sm bg-[#f6d7a2] px-0.5 text-inherit">
            {piece.text}
          </mark>
        ) : (
          <span key={index}>{piece.text}</span>
        ),
      )}
    </p>
  );
}

function isLong(text: string | undefined): boolean {
  return (text?.length ?? 0) > 280 || (text?.split("\n").length ?? 0) > 8;
}

function referNeedsClip(text: string | undefined): boolean {
  if (!text) return false;
  return parseRefer(text).sections.length === 0 && isLong(text);
}

function referMeta(text: string): string {
  if (!text.trim()) return "空";
  const parsed = parseRefer(text);
  if (!parsed.sections.length) return `${text.length.toLocaleString("zh-CN")} 字`;
  const refCount = parsed.references.length;
  return refCount
    ? `${parsed.sections.length} 段 · 参考 ${refCount} 条`
    : `${parsed.sections.length} 段`;
}

function LongBlock({
  label,
  diff,
  collapsible,
  open,
  onToggle,
  openLabel,
  closeLabel,
  left,
  right,
  render,
  meta,
}: {
  label: string;
  diff: boolean;
  collapsible: boolean;
  open: boolean;
  onToggle: () => void;
  openLabel: string;
  closeLabel: string;
  left: SideRecord | null;
  right: SideRecord | null;
  render: (record: SideRecord) => ReactNode;
  meta?: (record: SideRecord) => string;
}) {
  return (
    <>
      <LongCard
        label={label}
        diff={diff && Boolean(left)}
        collapsible={collapsible}
        open={open}
        onToggle={onToggle}
        openLabel={openLabel}
        closeLabel={closeLabel}
        record={left}
        render={render}
        meta={meta}
      />
      <LongCard
        label={label}
        diff={diff && Boolean(right)}
        collapsible={collapsible}
        open={open}
        onToggle={onToggle}
        openLabel={openLabel}
        closeLabel={closeLabel}
        record={right}
        render={render}
        meta={meta}
      />
    </>
  );
}

function LongCard({
  label,
  diff,
  collapsible,
  open,
  onToggle,
  openLabel,
  closeLabel,
  record,
  render,
  meta,
}: {
  label: string;
  diff: boolean;
  collapsible: boolean;
  open: boolean;
  onToggle: () => void;
  openLabel: string;
  closeLabel: string;
  record: SideRecord | null;
  render: (record: SideRecord) => ReactNode;
  meta?: (record: SideRecord) => string;
}) {
  if (!record) {
    return (
      <div className="rounded-xl border border-dashed border-[#ddd4c6] bg-[#f7f3ec] px-4 py-3 text-sm text-[#8a8175]">
        {label} · 这一侧没有记录
      </div>
    );
  }
  const expanded = !collapsible || open;
  return (
    <section
      className={`rounded-xl border px-4 py-3 ${
        diff ? "border-[#e2b15a] bg-[#fff8ec]" : "border-[#e7e0d4] bg-white"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-medium tracking-wide text-[#8a8175]">{label}</h3>
        {diff ? (
          <Badge variant="outline" className="border-[#e2b15a] bg-[#fff1d6] text-[#8a4b08]">
            不一致
          </Badge>
        ) : null}
        {meta ? <span className="text-xs text-[#a3988b]">{meta(record)}</span> : null}
        {collapsible ? (
          <Button variant="outline" size="sm" className="ml-auto" onClick={onToggle}>
            {open ? closeLabel : openLabel}
          </Button>
        ) : null}
      </div>
      <div className={expanded ? "max-h-[50vh] overflow-auto pr-1" : "max-h-40 overflow-hidden"}>
        {render(record)}
      </div>
    </section>
  );
}

function ComplianceBlock({
  pair,
  reasonPieces,
}: {
  pair: AlignedPair;
  reasonPieces: { left: DiffPiece[]; right: DiffPiece[] } | null;
}) {
  const differs = pair.complianceConclusionDiff || pair.complianceReasonDiff;
  const [open, setOpen] = useState(differs);
  const leftEmpty =
    !pair.left?.complianceConclusion.trim() && !pair.left?.complianceReason.trim();
  const rightEmpty =
    !pair.right?.complianceConclusion.trim() && !pair.right?.complianceReason.trim();
  if (!pair.left && !pair.right) return null;

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-xl border border-[#e7e0d4] bg-white px-4 py-3"
    >
      <summary className="cursor-pointer text-sm text-[#5c564e]">
        合规结论与合规原因
        {differs ? <span className="ml-2 text-[#8a4b08]">有差异</span> : null}
        {!differs && leftEmpty && rightEmpty ? (
          <span className="ml-2 text-[#a3988b]">均为空</span>
        ) : null}
      </summary>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        <ComplianceSide
          record={pair.left}
          conclusionDiff={pair.complianceConclusionDiff}
          reasonDiff={pair.complianceReasonDiff}
          reasonPieces={reasonPieces?.left}
        />
        <ComplianceSide
          record={pair.right}
          conclusionDiff={pair.complianceConclusionDiff}
          reasonDiff={pair.complianceReasonDiff}
          reasonPieces={reasonPieces?.right}
        />
      </div>
    </details>
  );
}

function ComplianceSide({
  record,
  conclusionDiff,
  reasonDiff,
  reasonPieces,
}: {
  record: SideRecord | null;
  conclusionDiff: boolean;
  reasonDiff: boolean;
  reasonPieces?: DiffPiece[];
}) {
  if (!record) {
    return (
      <p className="rounded-lg border border-dashed border-[#ddd4c6] px-3 py-2 text-sm text-[#8a8175]">
        这一侧没有记录
      </p>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="text-xs text-[#8a8175]">合规结论</span>
        {conclusionDiff ? <span className="ml-2 text-xs text-[#8a4b08]">不一致</span> : null}
        <span className="mt-1 block whitespace-pre-wrap leading-6">
          {record.complianceConclusion.trim() || "（空）"}
        </span>
      </p>
      <div>
        <span className="text-xs text-[#8a8175]">合规原因</span>
        {reasonDiff ? <span className="ml-2 text-xs text-[#8a4b08]">不一致</span> : null}
        <div className="mt-1">
          <DiffText text={record.complianceReason} pieces={reasonPieces} />
        </div>
      </div>
    </div>
  );
}
