import type { AlignedPair, DiffFilter, FilterId, SideRecord, VerdictFilter } from "./types";
import { compareIds, resolveQuestion, sameText } from "./text";

export function alignRecords(
  left: SideRecord[],
  right: SideRecord[],
): AlignedPair[] {
  const leftMap = new Map(left.map((record) => [record.id, record]));
  const rightMap = new Map(right.map((record) => [record.id, record]));
  const ids = [...new Set([...leftMap.keys(), ...rightMap.keys()])].sort(compareIds);

  return ids.map((id) => {
    const leftRecord = leftMap.get(id) ?? null;
    const rightRecord = rightMap.get(id) ?? null;
    const both = Boolean(leftRecord && rightRecord);
    return {
      id,
      left: leftRecord,
      right: rightRecord,
      question: resolveQuestion(leftRecord, rightRecord),
      conclusionDiff:
        both &&
        !sameText(
          leftRecord!.businessConclusion,
          rightRecord!.businessConclusion,
        ),
      reasonDiff:
        both && !sameText(leftRecord!.businessReason, rightRecord!.businessReason),
      answerDiff: both && !sameText(leftRecord!.answer, rightRecord!.answer),
      referDiff: both && !sameText(leftRecord!.refer, rightRecord!.refer),
      scoreDiff:
        both && !sameText(leftRecord!.businessScore, rightRecord!.businessScore),
      complianceConclusionDiff:
        both &&
        !sameText(
          leftRecord!.complianceConclusion,
          rightRecord!.complianceConclusion,
        ),
      complianceReasonDiff:
        both &&
        !sameText(leftRecord!.complianceReason, rightRecord!.complianceReason),
      oneSided: !leftRecord ? "right" : !rightRecord ? "left" : null,
    };
  });
}

export function matchesReview(
  pair: AlignedPair,
  diff: DiffFilter,
  prod: VerdictFilter,
  test: VerdictFilter,
  query: string,
): boolean {
  if (!matchesQuery(pair, query)) return false;
  if (!matchesDiff(pair, diff)) return false;
  if (prod === "pass" && !passed(pair.left?.businessConclusion)) return false;
  if (prod === "fail" && !failed(pair.left?.businessConclusion)) return false;
  if (test === "pass" && !passed(pair.right?.businessConclusion)) return false;
  if (test === "fail" && !failed(pair.right?.businessConclusion)) return false;
  return true;
}

export function matchesFilter(
  pair: AlignedPair,
  filter: FilterId,
  query: string,
): boolean {
  switch (filter) {
    case "prodPass":
      return matchesReview(pair, "all", "pass", "all", query);
    case "prodFail":
      return matchesReview(pair, "all", "fail", "all", query);
    case "testPass":
      return matchesReview(pair, "all", "all", "pass", query);
    case "testFail":
      return matchesReview(pair, "all", "all", "fail", query);
    default:
      return matchesReview(pair, filter, "all", "all", query);
  }
}

function matchesDiff(pair: AlignedPair, filter: DiffFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "business":
      return pair.conclusionDiff || pair.reasonDiff || pair.oneSided != null;
    case "conclusion":
      return pair.conclusionDiff;
    case "reason":
      return pair.reasonDiff;
    case "answer":
      return pair.answerDiff;
    case "oneSided":
      return pair.oneSided != null;
  }
}

function passed(conclusion: string | undefined): boolean {
  return conclusion?.trim() === "通过";
}

function failed(conclusion: string | undefined): boolean {
  return conclusion != null && conclusion.trim() !== "通过";
}

function matchesQuery(pair: AlignedPair, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    pair.id,
    pair.left?.rawId,
    pair.right?.rawId,
    pair.question.shared,
    pair.question.left,
    pair.question.right,
    pair.left?.businessConclusion,
    pair.right?.businessConclusion,
    pair.left?.businessReason,
    pair.right?.businessReason,
    pair.left?.answer,
    pair.right?.answer,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return haystack.includes(needle);
}

export function displayId(pair: AlignedPair): string {
  const record = pair.left ?? pair.right;
  if (!record) return pair.id;
  return record.occurrence > 1 ? `${record.rawId} ·${record.occurrence}` : record.rawId;
}

export type PairStats = {
  total: number;
  both: number;
  onlyLeft: number;
  onlyRight: number;
  conclusion: number;
  reason: number;
  answer: number;
  business: number;
  oneSided: number;
  prodPass: number;
  prodFail: number;
  testPass: number;
  testFail: number;
};

export function summarizePairs(pairs: AlignedPair[]): PairStats {
  return {
    total: pairs.length,
    both: pairs.filter((pair) => pair.left && pair.right).length,
    onlyLeft: pairs.filter((pair) => pair.oneSided === "left").length,
    onlyRight: pairs.filter((pair) => pair.oneSided === "right").length,
    conclusion: pairs.filter((pair) => pair.conclusionDiff).length,
    reason: pairs.filter((pair) => pair.reasonDiff).length,
    answer: pairs.filter((pair) => pair.answerDiff).length,
    business: pairs.filter(
      (pair) => pair.conclusionDiff || pair.reasonDiff || pair.oneSided != null,
    ).length,
    oneSided: pairs.filter((pair) => pair.oneSided != null).length,
    prodPass: pairs.filter((pair) => passed(pair.left?.businessConclusion)).length,
    prodFail: pairs.filter((pair) => failed(pair.left?.businessConclusion)).length,
    testPass: pairs.filter((pair) => passed(pair.right?.businessConclusion)).length,
    testFail: pairs.filter((pair) => failed(pair.right?.businessConclusion)).length,
  };
}
