"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet } from "lucide-react";

import { AppSwitch } from "@/components/app-switch";
import { RecordView } from "@/components/record-view";
import { ReviewControls } from "@/components/review-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  alignRecords,
  displayId,
  matchesReview,
  summarizePairs,
} from "@/lib/align";
import {
  buildAnnotationRows,
  EMPTY_ANNOTATION,
  isAnnotated,
  loadAnnotations,
  saveAnnotations,
  type Annotation,
} from "@/lib/annotations";
import { parseArrayBuffer } from "@/lib/parseSheet";
import { DIFF_FILTERS, VERDICT_FILTERS, type DiffFilter, type ParsedSheet, type VerdictFilter } from "@/lib/types";

type SideName = "left" | "right";

type SideState = {
  filename: string;
  sheet: ParsedSheet | null;
  error: string | null;
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const PRESETS: Record<SideName, { url: string; filename: string }> = {
  left: { url: `${basePath}/data/prod.csv`, filename: "生产—通过跑批结果.csv" },
  right: { url: `${basePath}/data/test.csv`, filename: "测试——通过跑批结果.csv" },
};

const EMPTY_SIDE: SideState = { filename: "", sheet: null, error: null };

export function ReviewApp() {
  const [left, setLeft] = useState<SideState>({
    ...EMPTY_SIDE,
    filename: PRESETS.left.filename,
  });
  const [right, setRight] = useState<SideState>({
    ...EMPTY_SIDE,
    filename: PRESETS.right.filename,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<SideName | null>(null);
  const [diffFilter, setDiffFilter] = useState<DiffFilter>("all");
  const [prodVerdict, setProdVerdict] = useState<VerdictFilter>("all");
  const [testVerdict, setTestVerdict] = useState<VerdictFilter>("all");
  const [query, setQuery] = useState("");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [annotations, setAnnotations] = useState<Record<string, Annotation>>({});
  const [annotationsReady, setAnnotationsReady] = useState(false);
  const [datasetVersion, setDatasetVersion] = useState(0);
  const leftInput = useRef<HTMLInputElement>(null);
  const rightInput = useRef<HTMLInputElement>(null);
  const uploadedSides = useRef<Record<SideName, boolean>>({ left: false, right: false });

  useEffect(() => {
    // Read after mount so static HTML and the first client render stay in sync.
    // A file chosen before this runs replaces the dataset, so those old notes stay unused.
    if (!uploadedSides.current.left && !uploadedSides.current.right) {
      setAnnotations(loadAnnotations());
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is not available while prerendering
    setAnnotationsReady(true);
  }, []);

  useEffect(() => {
    if (!annotationsReady) return;
    saveAnnotations(annotations);
  }, [annotations, annotationsReady]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [prod, test] = await Promise.all([
        loadPreset("left"),
        loadPreset("right"),
      ]);
      if (cancelled) return;
      if (!uploadedSides.current.left) setLeft(prod);
      if (!uploadedSides.current.right) setRight(test);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const pairs = useMemo(
    () => alignRecords(left.sheet?.records ?? [], right.sheet?.records ?? []),
    [left.sheet, right.sheet],
  );
  const stats = useMemo(() => summarizePairs(pairs), [pairs]);
  const filtered = useMemo(
    () => pairs.filter((pair) => matchesReview(pair, diffFilter, prodVerdict, testVerdict, query)),
    [pairs, diffFilter, prodVerdict, testVerdict, query],
  );
  const selectedId = resolveSelectedId(filtered, currentId);
  const currentIndex = filtered.findIndex((pair) => pair.id === selectedId);
  const current = currentIndex >= 0 ? filtered[currentIndex] : null;

  useEffect(() => {
    if (!selectedId) return;
    const next = `#${encodeURIComponent(selectedId)}`;
    if (window.location.hash !== next) history.replaceState(null, "", next);
    document.getElementById(`rail-${selectedId}`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (!filtered.length || currentIndex < 0) return;
      const next = filtered[currentIndex + direction];
      if (next) setCurrentId(next.id);
    },
    [filtered, currentIndex],
  );

  const stepBusiness = useCallback(
    (direction: 1 | -1) => {
      if (!pairs.length) return;
      const start = Math.max(0, pairs.findIndex((pair) => pair.id === selectedId));
      for (let index = start + direction; index >= 0 && index < pairs.length; index += direction) {
        const pair = pairs[index];
        if (pair.conclusionDiff || pair.reasonDiff || pair.oneSided) {
          setDiffFilter("business");
          setProdVerdict("all");
          setTestVerdict("all");
          setCurrentId(pair.id);
          return;
        }
      }
    },
    [pairs, selectedId],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        step(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  async function onFile(side: SideName, file: File | undefined) {
    if (!file) return;
    setBusy(side);
    try {
      const sheet = await parseArrayBuffer(await file.arrayBuffer(), file.name);
      uploadedSides.current[side] = true;
      const next = { filename: file.name, sheet, error: null };
      if (side === "left") setLeft(next);
      else setRight(next);
      setDiffFilter("all");
      setProdVerdict("all");
      setTestVerdict("all");
      setQuery("");
      setCurrentId(sheet.records[0]?.id ?? null);
      setAnnotations({});
      setDatasetVersion((version) => version + 1);
      history.replaceState(null, "", window.location.pathname);
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法解析这个文件";
      const next = {
        filename: file.name,
        sheet: side === "left" ? left.sheet : right.sheet,
        error: message,
      };
      if (side === "left") setLeft(next);
      else setRight(next);
    } finally {
      setBusy(null);
    }
  }

  const annotatedCount = pairs.filter((pair) => isAnnotated(annotations[pair.id])).length;

  async function exportAnnotations(kind: "csv" | "xlsx") {
    const rows = buildAnnotationRows(pairs, annotations);
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.json_to_sheet(rows);
    if (kind === "csv") {
      const csv = `\uFEFF${XLSX.utils.sheet_to_csv(sheet)}`;
      downloadFile(new Blob([csv], { type: "text/csv;charset=utf-8" }), "机评人工评测.csv");
      return;
    }
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "人工评测");
    const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    downloadFile(
      new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      "机评人工评测.xlsx",
    );
  }

  const warnings = [...(left.sheet?.warnings ?? []), ...(right.sheet?.warnings ?? [])];
  const position = currentIndex >= 0 ? currentIndex + 1 : 0;

  return (
    <div className="flex h-dvh flex-col bg-[#f3efe6] text-[#1c1915]">
      <header className="shrink-0 border-b border-[#e4d9c8] bg-[#fbf7f0]">
        <div className="flex flex-wrap items-center gap-3 px-3 py-3 md:px-5">
          <div className="mr-auto flex min-w-48 flex-wrap items-center gap-3">
            <h1 className="text-lg font-semibold tracking-tight">机评对照</h1>
            <AppSwitch current="review" />
          </div>
          <FileSlot
            label="版本一"
            tone="prod"
            state={left}
            busy={busy === "left"}
            inputRef={leftInput}
            onPick={(file) => void onFile("left", file)}
          />
          <FileSlot
            label="版本二"
            tone="test"
            state={right}
            busy={busy === "right"}
            inputRef={rightInput}
            onPick={(file) => void onFile("right", file)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 md:px-5">
          <FilterSelect
            label="差异类型"
            value={diffFilter}
            onChange={(value) => setDiffFilter(value as DiffFilter)}
            options={DIFF_FILTERS.map((item) => ({
              id: item.id,
              label: `${item.label} ${diffCount(item.id, stats)}`,
            }))}
          />
          <FilterSelect
            label="版本一结论"
            value={prodVerdict}
            onChange={(value) => setProdVerdict(value as VerdictFilter)}
            options={VERDICT_FILTERS.map((item) => ({
              id: item.id,
              label: `${item.label} ${verdictCount("prod", item.id, stats)}`,
            }))}
          />
          <FilterSelect
            label="版本二结论"
            value={testVerdict}
            onChange={(value) => setTestVerdict(value as VerdictFilter)}
            options={VERDICT_FILTERS.map((item) => ({
              id: item.id,
              label: `${item.label} ${verdictCount("test", item.id, stats)}`,
            }))}
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索序号、问题、结论或回答"
            className="h-8 w-full bg-white sm:w-64"
            aria-label="搜索"
          />
          <div className="ml-auto flex items-center gap-1">
            <span className="px-1 text-xs text-[#8a8175]">
              {filtered.length ? `${position} / ${filtered.length}` : "0 条"}
            </span>
            <Button variant="outline" size="sm" onClick={() => stepBusiness(-1)}>
              上一条差异
            </Button>
            <Button variant="outline" size="icon-sm" onClick={() => step(-1)} aria-label="上一条">
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon-sm" onClick={() => step(1)} aria-label="下一条">
              <ChevronRight />
            </Button>
            <Button variant="outline" size="sm" onClick={() => stepBusiness(1)}>
              下一条差异
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setSummaryOpen(true)}>
              汇总
            </Button>
          </div>
        </div>
      </header>

      {warnings.length ? (
        <p className="shrink-0 border-b border-[#f0d7a6] bg-[#fff6e4] px-4 py-1.5 text-xs text-[#7a5410]">
          {warnings.join("；")}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="hidden h-full min-h-0 w-36 shrink-0 overflow-hidden border-r border-[#e4d9c8] bg-[#f7f3ec] md:block">
          <ScrollArea className="h-full">
            <div className="flex flex-col gap-0.5 p-2">
              {filtered.map((pair) => {
                const active = pair.id === selectedId;
                const marked = pair.conclusionDiff || pair.reasonDiff;
                return (
                  <button
                    key={pair.id}
                    id={`rail-${pair.id}`}
                    type="button"
                    onClick={() => setCurrentId(pair.id)}
                    className={`flex items-center justify-between rounded-md px-2 py-1 text-left text-xs ${
                      active
                        ? "bg-[#1e3a5f] text-white"
                        : marked
                          ? "bg-[#fff1dc] text-[#1c1915] hover:bg-[#ffe6c2]"
                          : pair.oneSided
                            ? "text-[#9f2d20] hover:bg-[#f3e4dc]"
                            : "text-[#3f3a33] hover:bg-[#efe8dc]"
                    }`}
                  >
                    <span className="font-mono">{displayId(pair)}</span>
                    <span className="opacity-80">
                      {isAnnotated(annotations[pair.id])
                        ? "评"
                        : pair.oneSided
                          ? "单"
                          : marked
                            ? "异"
                            : pair.answerDiff
                              ? "答"
                              : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-[#e4d9c8] bg-[#f3efe6]/95 px-3 py-2 backdrop-blur md:hidden">
            <label className="sr-only" htmlFor="record-jump">
              跳到序号
            </label>
            <select
              id="record-jump"
              className="h-8 min-w-0 flex-1 rounded-lg border border-[#e0d8cc] bg-white px-2 text-sm"
              value={selectedId ?? ""}
              onChange={(event) => setCurrentId(event.target.value)}
            >
              {filtered.map((pair) => (
                <option key={pair.id} value={pair.id}>
                  {displayId(pair)}
                  {pair.oneSided ? " · 仅单侧" : ""}
                  {pair.conclusionDiff || pair.reasonDiff ? " · 业务差异" : ""}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <StatusPanel title="正在载入预置的版本一与版本二结果" body="左右两侧会按序号对齐。" />
          ) : !left.sheet && !right.sheet ? (
            <StatusPanel
              title="还没有可对照的结果"
              body={[
                ...new Set([left.error, right.error].filter(Boolean)),
                "使用上方「更换」上传 CSV 或 Excel，或把文件放到 public/data/prod.csv 与 public/data/test.csv。",
              ].join(" ")}
            />
          ) : !filtered.length ? (
            <StatusPanel title="没有符合当前筛选的记录" body="换一个筛选，或清空搜索。" />
          ) : current ? (
            <div
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const file = event.dataTransfer.files?.[0];
                const rect = event.currentTarget.getBoundingClientRect();
                const side: SideName = event.clientX < rect.left + rect.width / 2 ? "left" : "right";
                void onFile(side, file);
              }}
            >
              <RecordView
                key={`${datasetVersion}-${current.id}`}
                pair={current}
                leftFilename={left.filename}
                rightFilename={right.filename}
              />
            </div>
          ) : null}
          </div>
          {current ? (
            <ReviewControls
              annotation={annotations[current.id] ?? EMPTY_ANNOTATION}
              annotatedCount={annotatedCount}
              onPatch={(patch) =>
                setAnnotations((previous) => {
                  const currentAnnotation = previous[current.id] ?? EMPTY_ANNOTATION;
                  return {
                    ...previous,
                    [current.id]: { ...currentAnnotation, ...patch },
                  };
                })
              }
              onExportCsv={() => void exportAnnotations("csv")}
              onExportXlsx={() => void exportAnnotations("xlsx")}
            />
          ) : null}
        </main>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#e4d9c8] bg-[#fbf7f0] px-4 py-1.5 text-[11px] text-[#8a8175]">
        <span>列表 {filtered.length}</span>
        <Separator orientation="vertical" className="hidden h-3 sm:block" />
        <span>仅版本一 {stats.onlyLeft}</span>
        <span>仅版本二 {stats.onlyRight}</span>
        <span>结论不同 {stats.conclusion}</span>
        <span>原因不同 {stats.reason}</span>
        <span>答案不同 {stats.answer}</span>
        <span className="ml-auto hidden md:inline">左右方向键切换记录 · 拖文件到左半或右半即可更换</span>
      </footer>

      <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
        <DialogContent className="max-h-[80vh] overflow-auto sm:max-w-3xl!">
          <DialogHeader>
            <DialogTitle>跑批汇总</DialogTitle>
            <DialogDescription>
              条目对照由当前两侧数据实时算出。文件末尾的统计汇总和 METADATA 不进入逐条列表。
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <Stat label="对齐序号" value={stats.total} />
            <Stat label="两侧都有" value={stats.both} />
            <Stat label="仅版本一" value={stats.onlyLeft} />
            <Stat label="仅版本二" value={stats.onlyRight} />
            <Stat label="结论不同" value={stats.conclusion} />
            <Stat label="原因不同" value={stats.reason} />
            <Stat label="答案不同" value={stats.answer} />
            <Stat label="业务差异" value={stats.business} />
          </div>
          <SummaryTable title="版本一" state={left} />
          <SummaryTable title="版本二" state={right} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function resolveSelectedId(
  filtered: { id: string }[],
  currentId: string | null,
): string | null {
  if (!filtered.length) return null;
  if (currentId && filtered.some((pair) => pair.id === currentId)) return currentId;
  if (typeof window !== "undefined") {
    const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    if (filtered.some((pair) => pair.id === hash)) return hash;
  }
  return filtered[0].id;
}

function diffCount(filter: DiffFilter, stats: ReturnType<typeof summarizePairs>): number {
  switch (filter) {
    case "all":
      return stats.total;
    case "business":
      return stats.business;
    case "conclusion":
      return stats.conclusion;
    case "reason":
      return stats.reason;
    case "answer":
      return stats.answer;
    case "oneSided":
      return stats.oneSided;
  }
}

function verdictCount(
  side: "prod" | "test",
  filter: VerdictFilter,
  stats: ReturnType<typeof summarizePairs>,
): number {
  if (filter === "all") return stats.total;
  if (side === "prod") return filter === "pass" ? stats.prodPass : stats.prodFail;
  return filter === "pass" ? stats.testPass : stats.testFail;
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-[#6d665c]">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 rounded-lg border border-[#e0d8cc] bg-white px-2 text-sm text-[#1c1915]"
        aria-label={label}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

async function loadPreset(side: SideName): Promise<SideState> {
  const preset = PRESETS[side];
  try {
    const response = await fetch(preset.url);
    if (!response.ok) {
      return {
        filename: preset.filename,
        sheet: null,
        error: `预置文件没有载入（${response.status}）`,
      };
    }
    const sheet = await parseArrayBuffer(await response.arrayBuffer(), preset.filename);
    return { filename: preset.filename, sheet, error: null };
  } catch (error) {
    return {
      filename: preset.filename,
      sheet: null,
      error: error instanceof Error ? error.message : "预置文件解析失败",
    };
  }
}

function FileSlot({
  label,
  tone,
  state,
  busy,
  inputRef,
  onPick,
}: {
  label: string;
  tone: "prod" | "test";
  state: SideState;
  busy: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onPick: (file: File | undefined) => void;
}) {
  const count = state.sheet?.records.length;
  return (
    <div
      className="flex items-center gap-2 rounded-xl border border-[#e4d9c8] bg-white px-2 py-1.5"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onPick(event.dataTransfer.files?.[0]);
      }}
    >
      <span
        className={`rounded-md px-1.5 py-0.5 text-xs font-medium text-white ${
          tone === "prod" ? "bg-[#1e3a5f]" : "bg-[#115e59]"
        }`}
      >
        {label}
      </span>
      <span className="max-w-40 truncate text-xs text-[#5c564e]" title={state.filename}>
        {busy ? "正在解析…" : state.filename || "未选择"}
      </span>
      {count != null ? (
        <Badge variant="secondary">{count} 条</Badge>
      ) : null}
        <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
      >
        <FileSpreadsheet />
        更换
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(event) => {
          onPick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {state.error ? (
        <span className="max-w-48 truncate text-xs text-[#9f2d20]" title={state.error}>
          {state.error}
        </span>
      ) : null}
    </div>
  );
}

function StatusPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto mt-16 max-w-lg px-6 text-center">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-[#6d665c]">{body}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-[#f7f3ec] px-3 py-2">
      <div className="text-xs text-[#8a8175]">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

function SummaryTable({ title, state }: { title: string; state: SideState }) {
  const rows = state.sheet?.summaries ?? [];
  return (
    <section className="text-sm">
      <h3 className="mb-1 font-medium">
        {title}
        <span className="ml-2 font-normal text-[#8a8175]">{state.filename}</span>
      </h3>
      {state.error ? <p className="text-[#9f2d20]">{state.error}</p> : null}
      {!rows.length ? (
        <p className="text-[#8a8175]">这份文件没有单独的统计汇总或 METADATA 行。</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, index) => (
            <div key={`${row.kind}-${index}`} className="rounded-lg border border-[#e7e0d4] p-2">
              <p className="mb-1 text-xs text-[#8a8175]">
                {row.kind === "metadata" ? "METADATA" : "统计汇总"}
              </p>
              <dl className="grid gap-1">
                {Object.entries(row.cells).map(([key, value]) => (
                  <div key={key} className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="text-[#8a8175]">{key}</dt>
                    <dd className="break-all whitespace-pre-wrap">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
