"use client";

import type { Row } from "@/lib/prompt/types";

export default function BatchRail({
  rows,
  visible,
  selectedId,
  query,
  fileName,
  onQuery,
  onSelect,
}: {
  rows: Row[];
  visible: Row[];
  selectedId: string | null;
  query: string;
  fileName: string | null;
  onQuery: (value: string) => void;
  onSelect: (id: string) => void;
}) {
  const filled = rows.filter((row) => row.output.trim()).length;
  return (
    <aside className="flex h-full min-h-0 w-[300px] shrink-0 flex-col border-r border-[#e4d9c8] bg-[#fbf7f0] max-[960px]:h-72 max-[960px]:w-full">
      <div className="border-b border-[#e4d9c8] px-3 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">批量记录</h2>
          <span className="text-xs text-[#6d665c]">
            {rows.length} 条 · 已有 output {filled}
          </span>
        </div>
        {fileName && <p className="mt-1 truncate text-xs text-[#6d665c]">{fileName}</p>}
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="搜索 traceid 或用户问"
          aria-label="搜索 traceid 或用户问"
          className="mt-2 h-8 w-full rounded-md border border-[#e4d9c8] bg-white px-2 text-sm outline-none focus:border-[#1e3a5f]"
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-auto" data-testid="batch-list">
        {visible.length === 0 && <li className="px-3 py-6 text-sm text-[#6d665c]">没有匹配的记录</li>}
        {visible.map((row) => {
          const selected = row.id === selectedId;
          const subtitle = row.question.trim() || row.user.trim() || "（无用户问）";
          return (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => onSelect(row.id)}
                aria-current={selected ? "true" : undefined}
                title={row.error || subtitle}
                className={`flex w-full items-start gap-2 border-b border-[#e4d9c8] px-3 py-2.5 text-left ${
                  selected ? "border-l-2 border-l-[#1e3a5f] bg-[#e7f3f1]" : "border-l-2 border-l-transparent hover:bg-[#f3efe6]"
                }`}
              >
                <StatusDot status={row.status} hasOutput={Boolean(row.output.trim())} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{row.traceid}</span>
                  <span className="mt-0.5 block truncate text-xs text-[#6d665c]">{subtitle}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

function StatusDot({ status, hasOutput }: { status: Row["status"]; hasOutput: boolean }) {
  const color =
    status === "error"
      ? "bg-[#9f2d20]"
      : status === "running"
        ? "animate-pulse bg-amber-500"
        : status === "cancelled"
          ? "bg-amber-700"
          : hasOutput
            ? "bg-[#115e59]"
            : "bg-[#e4d9c8]";
  const label =
    status === "error" ? "失败" : status === "running" ? "进行中" : status === "cancelled" ? "已取消" : hasOutput ? "已有 output" : "未调用";
  return <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${color}`} aria-label={label} />;
}
