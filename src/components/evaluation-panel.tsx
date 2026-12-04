"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { buildEvaluation, formatAverage, type ConclusionShift, type LabelCount } from "@/lib/evaluation";
import type { AlignedPair, SummaryRow } from "@/lib/types";

export function EvaluationPanel({
  pairs,
  leftSummaries,
  rightSummaries,
  onJump,
}: {
  pairs: AlignedPair[];
  leftSummaries: SummaryRow[];
  rightSummaries: SummaryRow[];
  onJump: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const report = buildEvaluation(pairs, leftSummaries, rightSummaries);
  if (!pairs.length) return null;

  return (
    <section className="shrink-0 border-t border-[#e4d9c8] bg-[#fbf7f0]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 md:px-5">
        <h2 className="text-sm font-semibold">对比评测</h2>
        <p className="text-xs text-[#6d665c]">
          结论不同 {report.conclusionDiff} · 评分更高 {report.scoreHigher} / 更低 {report.scoreLower} · 平均{" "}
          {formatAverage(report.leftAverage)} → {formatAverage(report.rightAverage)}
        </p>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => setOpen((value) => !value)}>
          {open ? "收起" : "展开"}
        </Button>
      </div>
      {open ? (
        <div className="max-h-[42vh] space-y-3 overflow-auto px-3 pb-3 md:px-5">
          <div className="grid gap-2 sm:grid-cols-2">
            <SummaryLine title="生产汇总" text={report.leftSummary} />
            <SummaryLine title="测试汇总" text={report.rightSummary} />
          </div>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Metric label="两侧都有" value={String(report.both)} />
            <Metric label="仅生产 / 仅测试" value={`${report.onlyLeft} / ${report.onlyRight}`} />
            <Metric label="业务结论不同" value={String(report.conclusionDiff)} />
            <Metric label="业务原因不同" value={String(report.reasonDiff)} />
            <Metric label="业务评分不同" value={String(report.scoreDiff)} />
            <Metric label="合规结论不同" value={String(report.complianceDiff)} />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <CountCompare
              title="业务结论"
              left={report.leftConclusion}
              right={report.rightConclusion}
            />
            <CountCompare
              title="合规结论"
              left={report.leftCompliance}
              right={report.rightCompliance}
            />
          </div>
          <div className="grid gap-3 lg:grid-cols-[16rem_1fr]">
            <div className="rounded-xl border border-[#e7e0d4] bg-white p-3">
              <h3 className="text-sm font-medium">业务评分</h3>
              <p className="mt-1 text-sm text-[#3f3a33]">
                生产平均 {formatAverage(report.leftAverage)}
                <span className="mx-1 text-[#a3988b]">→</span>
                测试平均 {formatAverage(report.rightAverage)}
              </p>
              <ul className="mt-2 space-y-1 text-sm text-[#3f3a33]">
                <li>测试更高 {report.scoreHigher}</li>
                <li>相同 {report.scoreSame}</li>
                <li>测试更低 {report.scoreLower}</li>
              </ul>
            </div>
            <ShiftList shifts={report.shifts} onJump={onJump} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SummaryLine({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <p className="rounded-lg bg-white px-3 py-2 text-xs leading-5 text-[#5c564e]">
      <span className="mr-2 font-medium text-[#1c1915]">{title}</span>
      {text}
    </p>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white px-3 py-2">
      <div className="text-xs text-[#8a8175]">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

function CountCompare({
  title,
  left,
  right,
}: {
  title: string;
  left: LabelCount[];
  right: LabelCount[];
}) {
  const labels = mergeLabels(left, right).slice(0, 8);
  return (
    <div className="rounded-xl border border-[#e7e0d4] bg-white p-3">
      <div className="mb-2 flex items-center justify-between text-sm">
        <h3 className="font-medium">{title}</h3>
        <span className="text-xs text-[#8a8175]">生产 / 测试</span>
      </div>
      <ul className="space-y-1.5">
        {labels.map((item) => (
          <li key={item.label} className="grid grid-cols-[1fr_auto] gap-3 text-sm">
            <span className="truncate text-[#3f3a33]" title={item.label}>
              {item.label}
            </span>
            <span className="font-mono text-xs text-[#1c1915]">
              {item.left} / {item.right}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function mergeLabels(left: LabelCount[], right: LabelCount[]) {
  const names = new Set([...left.map((item) => item.label), ...right.map((item) => item.label)]);
  return [...names]
    .map((name) => ({
      label: name,
      left: left.find((item) => item.label === name)?.count ?? 0,
      right: right.find((item) => item.label === name)?.count ?? 0,
    }))
    .sort((a, b) => b.left + b.right - (a.left + a.right));
}

function ShiftList({
  shifts,
  onJump,
}: {
  shifts: ConclusionShift[];
  onJump: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? shifts : shifts.slice(0, 6);
  return (
    <div className="rounded-xl border border-[#e7e0d4] bg-white p-3">
      <h3 className="text-sm font-medium">业务结论变化</h3>
      <p className="mt-1 text-xs text-[#8a8175]">生产 → 测试。点序号打开那一条。</p>
      {!shifts.length ? (
        <p className="mt-2 text-sm text-[#8a8175]">两侧业务结论没有不同。</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {visible.map((shift) => (
            <li key={`${shift.from}-${shift.to}`}>
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <span>{shift.from}</span>
                <span className="text-[#a3988b]">→</span>
                <span>{shift.to}</span>
                <span className="text-xs text-[#8a8175]">{shift.ids.length} 条</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {shift.ids.slice(0, 12).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="rounded bg-[#f7f3ec] px-1.5 py-0.5 font-mono text-xs text-[#1e3a5f] hover:bg-[#efe4d2]"
                    onClick={() => onJump(id)}
                  >
                    {id}
                  </button>
                ))}
                {shift.ids.length > 12 ? (
                  <span className="text-xs text-[#a3988b]">等 {shift.ids.length} 条</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {shifts.length > 6 ? (
        <Button variant="ghost" size="sm" className="mt-1" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "收起变化" : `其余 ${shifts.length - 6} 组`}
        </Button>
      ) : null}
    </div>
  );
}
