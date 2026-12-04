"use client";

import { JUDGMENTS, type Annotation, type Judgment } from "@/lib/annotations";

export function ReviewControls({
  annotation,
  annotatedCount,
  onPatch,
  onExportCsv,
  onExportXlsx,
}: {
  annotation: Annotation;
  annotatedCount: number;
  onPatch: (patch: Partial<Annotation>) => void;
  onExportCsv: () => void;
  onExportXlsx: () => void;
}) {
  function choose(judgment: Judgment) {
    onPatch({ judgment: annotation.judgment === judgment ? "" : judgment });
  }

  return (
    <div className="shrink-0 border-t border-[#e4d9c8] bg-[#fffdf8] px-3 py-3 md:px-5">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-[#1c1915]">人工判断</span>
          {JUDGMENTS.map((judgment) => {
            const selected = annotation.judgment === judgment;
            return (
              <button
                key={judgment}
                type="button"
                aria-pressed={selected}
                onClick={() => choose(judgment)}
                className={`rounded-full border px-3 py-1 text-sm ${
                  selected
                    ? "border-[#1e3a5f] bg-[#1e3a5f] text-white"
                    : "border-[#e0d8cc] bg-white text-[#1c1915] hover:bg-[#f7f3ec]"
                }`}
              >
                {judgment}
              </button>
            );
          })}
          <span className="ml-auto text-xs text-[#8a8175]">已标注 {annotatedCount} 条</span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <label className="min-w-0 flex-1 text-sm text-[#5c564e]">
            <span className="mb-1 block text-xs text-[#8a8175]">备注</span>
            <textarea
              value={annotation.remark}
              onChange={(event) => onPatch({ remark: event.target.value })}
              rows={2}
              placeholder="写下这条对照的说明"
              className="w-full resize-y rounded-lg border border-[#e0d8cc] bg-white px-2.5 py-1.5 text-sm leading-6 text-[#1c1915] outline-none focus:border-[#1e3a5f]"
            />
          </label>
          <div className="flex shrink-0 gap-2 sm:pt-5">
            <button
              type="button"
              onClick={onExportCsv}
              disabled={annotatedCount === 0}
              className="rounded-lg border border-[#e0d8cc] bg-white px-3 py-1.5 text-sm disabled:opacity-40"
            >
              导出 CSV
            </button>
            <button
              type="button"
              onClick={onExportXlsx}
              disabled={annotatedCount === 0}
              className="rounded-lg border border-[#1e3a5f] bg-[#1e3a5f] px-3 py-1.5 text-sm text-white disabled:opacity-40"
            >
              导出 Excel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
