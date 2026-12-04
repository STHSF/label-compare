import type { AlignedPair, SummaryRow } from "./types";

export type LabelCount = { label: string; count: number };

export type ConclusionShift = {
  from: string;
  to: string;
  ids: string[];
};

export type EvaluationReport = {
  both: number;
  conclusionDiff: number;
  reasonDiff: number;
  scoreDiff: number;
  complianceDiff: number;
  answerDiff: number;
  onlyLeft: number;
  onlyRight: number;
  leftConclusion: LabelCount[];
  rightConclusion: LabelCount[];
  leftCompliance: LabelCount[];
  rightCompliance: LabelCount[];
  leftAverage: number | null;
  rightAverage: number | null;
  scoreHigher: number;
  scoreSame: number;
  scoreLower: number;
  shifts: ConclusionShift[];
  leftSummary: string;
  rightSummary: string;
};

export function buildEvaluation(
  pairs: AlignedPair[],
  leftSummaries: SummaryRow[] = [],
  rightSummaries: SummaryRow[] = [],
): EvaluationReport {
  const both = pairs.filter((pair) => pair.left && pair.right);
  const shifts = new Map<string, ConclusionShift>();
  let scoreHigher = 0;
  let scoreSame = 0;
  let scoreLower = 0;
  const leftScores: number[] = [];
  const rightScores: number[] = [];

  for (const pair of both) {
    const leftScore = numericScore(pair.left?.businessScore);
    const rightScore = numericScore(pair.right?.businessScore);
    if (leftScore != null) leftScores.push(leftScore);
    if (rightScore != null) rightScores.push(rightScore);
    if (leftScore != null && rightScore != null) {
      if (rightScore > leftScore) scoreHigher += 1;
      else if (rightScore < leftScore) scoreLower += 1;
      else scoreSame += 1;
    }
    if (!pair.conclusionDiff) continue;
    const from = label(pair.left?.businessConclusion);
    const to = label(pair.right?.businessConclusion);
    const key = `${from}\0${to}`;
    const existing = shifts.get(key);
    if (existing) existing.ids.push(pair.id);
    else shifts.set(key, { from, to, ids: [pair.id] });
  }

  return {
    both: both.length,
    conclusionDiff: pairs.filter((pair) => pair.conclusionDiff).length,
    reasonDiff: pairs.filter((pair) => pair.reasonDiff).length,
    scoreDiff: pairs.filter((pair) => pair.scoreDiff).length,
    complianceDiff: pairs.filter((pair) => pair.complianceConclusionDiff).length,
    answerDiff: pairs.filter((pair) => pair.answerDiff).length,
    onlyLeft: pairs.filter((pair) => pair.oneSided === "left").length,
    onlyRight: pairs.filter((pair) => pair.oneSided === "right").length,
    leftConclusion: countLabels(pairs.map((pair) => pair.left?.businessConclusion)),
    rightConclusion: countLabels(pairs.map((pair) => pair.right?.businessConclusion)),
    leftCompliance: countLabels(pairs.map((pair) => pair.left?.complianceConclusion)),
    rightCompliance: countLabels(pairs.map((pair) => pair.right?.complianceConclusion)),
    leftAverage: average(leftScores),
    rightAverage: average(rightScores),
    scoreHigher,
    scoreSame,
    scoreLower,
    shifts: [...shifts.values()].sort((a, b) => b.ids.length - a.ids.length),
    leftSummary: summaryText(leftSummaries),
    rightSummary: summaryText(rightSummaries),
  };
}

function label(value: string | undefined): string {
  const text = value?.trim() ?? "";
  return text || "（空）";
}

function countLabels(values: Array<string | undefined>): LabelCount[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (value == null) continue;
    const key = label(value);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ label: name, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-Hans-CN"));
}

function numericScore(value: string | undefined): number | null {
  const text = value?.trim() ?? "";
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function average(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function summaryText(rows: SummaryRow[]): string {
  const summary = rows.find((row) => row.kind === "summary");
  if (!summary) return "";
  return Object.entries(summary.cells)
    .filter(([key, value]) => value.trim() && key !== "序号" && value.trim() !== "统计汇总")
    .map(([, value]) => value.trim())
    .join(" ");
}

export function formatAverage(value: number | null): string {
  if (value == null) return "—";
  return value.toFixed(2);
}
