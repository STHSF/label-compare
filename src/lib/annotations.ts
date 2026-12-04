import { displayId } from "./align";
import { compareIds } from "./text";
import type { AlignedPair } from "./types";

export const JUDGMENTS = ["生产更好", "测试更好", "都对", "都不好"] as const;

export type Judgment = (typeof JUDGMENTS)[number];

export type Annotation = {
  judgment: Judgment | "";
  remark: string;
};

export const EMPTY_ANNOTATION: Annotation = { judgment: "", remark: "" };

const STORAGE_KEY = "jiping-compare-annotations-v1";

export function isAnnotated(annotation: Annotation | undefined): boolean {
  return Boolean(annotation && (annotation.judgment || annotation.remark.trim()));
}

export function loadAnnotations(): Record<string, Annotation> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Annotation>;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

export function saveAnnotations(annotations: Record<string, Annotation>): void {
  if (typeof window === "undefined") return;
  const kept = Object.fromEntries(
    Object.entries(annotations).filter(([, annotation]) => isAnnotated(annotation)),
  );
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
}

export type AnnotationRow = {
  序号: string;
  问题: string;
  人工判断: string;
  备注: string;
  生产业务结论: string;
  测试业务结论: string;
  生产业务原因: string;
  测试业务原因: string;
  生产业务评分: string;
  测试业务评分: string;
  生产合规结论: string;
  测试合规结论: string;
};

export function buildAnnotationRows(
  pairs: AlignedPair[],
  annotations: Record<string, Annotation>,
): AnnotationRow[] {
  return pairs
    .filter((pair) => isAnnotated(annotations[pair.id]))
    .sort((a, b) => compareIds(a.id, b.id))
    .map((pair) => {
      const annotation = annotations[pair.id] ?? EMPTY_ANNOTATION;
      const question = pair.question.shared || pair.question.left || pair.question.right;
      return {
        序号: displayId(pair),
        问题: question,
        人工判断: annotation.judgment,
        备注: annotation.remark.trim(),
        生产业务结论: pair.left?.businessConclusion ?? "",
        测试业务结论: pair.right?.businessConclusion ?? "",
        生产业务原因: pair.left?.businessReason ?? "",
        测试业务原因: pair.right?.businessReason ?? "",
        生产业务评分: pair.left?.businessScore ?? "",
        测试业务评分: pair.right?.businessScore ?? "",
        生产合规结论: pair.left?.complianceConclusion ?? "",
        测试合规结论: pair.right?.complianceConclusion ?? "",
      };
    });
}
