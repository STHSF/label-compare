import { displayId } from "./align";
import { compareIds } from "./text";
import type { AlignedPair } from "./types";

export const CORRECTNESS = ["对", "错"] as const;
export const BETTER = ["版本一更好", "版本二更好", "一样"] as const;

export type Correctness = (typeof CORRECTNESS)[number];
export type Better = (typeof BETTER)[number];

export type Annotation = {
  prodCorrect: Correctness | "";
  testCorrect: Correctness | "";
  better: Better | "";
  remark: string;
};

export const EMPTY_ANNOTATION: Annotation = {
  prodCorrect: "",
  testCorrect: "",
  better: "",
  remark: "",
};

const STORAGE_KEY = "jiping-compare-annotations-v2";
const LEGACY_STORAGE_KEY = "jiping-compare-annotations-v1";

export function isAnnotated(annotation: Annotation | undefined): boolean {
  return Boolean(
    annotation &&
      (annotation.prodCorrect ||
        annotation.testCorrect ||
        annotation.better ||
        annotation.remark.trim()),
  );
}

export function loadAnnotations(): Record<string, Annotation> {
  if (typeof window === "undefined") return {};
  try {
    const current = window.localStorage.getItem(STORAGE_KEY);
    if (current) return parseStored(current);
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacy) return {};
    return parseStored(legacy);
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

function parseStored(raw: string): Record<string, Annotation> {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object") return {};
  return Object.fromEntries(
    Object.entries(parsed).map(([id, value]) => [id, normalizeAnnotation(value)]),
  );
}

function normalizeAnnotation(value: unknown): Annotation {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const annotation: Annotation = {
    prodCorrect: asCorrectness(raw.prodCorrect),
    testCorrect: asCorrectness(raw.testCorrect),
    better: asBetter(raw.better),
    remark: typeof raw.remark === "string" ? raw.remark : "",
  };
  if (annotation.prodCorrect || annotation.testCorrect || annotation.better) return annotation;
  const legacy = typeof raw.judgment === "string" ? raw.judgment : "";
  if (legacy === "都对") {
    annotation.prodCorrect = "对";
    annotation.testCorrect = "对";
  } else if (legacy === "都不好") {
    annotation.prodCorrect = "错";
    annotation.testCorrect = "错";
  } else if (legacy === "生产更好" || legacy === "版本一更好") {
    annotation.better = "版本一更好";
  } else if (legacy === "测试更好" || legacy === "版本二更好") {
    annotation.better = "版本二更好";
  }
  return annotation;
}

function asCorrectness(value: unknown): Correctness | "" {
  return value === "对" || value === "错" ? value : "";
}

function asBetter(value: unknown): Better | "" {
  if (value === "生产更好" || value === "版本一更好") return "版本一更好";
  if (value === "测试更好" || value === "版本二更好") return "版本二更好";
  return value === "一样" ? value : "";
}

export type AnnotationRow = {
  序号: string;
  问题: string;
  版本一准确性判断: string;
  版本二准确性判断: string;
  优劣判断: string;
  备注: string;
  版本一业务结论: string;
  版本二业务结论: string;
  版本一业务原因: string;
  版本二业务原因: string;
  版本一业务评分: string;
  版本二业务评分: string;
  版本一合规结论: string;
  版本二合规结论: string;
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
        版本一准确性判断: annotation.prodCorrect,
        版本二准确性判断: annotation.testCorrect,
        优劣判断: annotation.better,
        备注: annotation.remark.trim(),
        版本一业务结论: pair.left?.businessConclusion ?? "",
        版本二业务结论: pair.right?.businessConclusion ?? "",
        版本一业务原因: pair.left?.businessReason ?? "",
        版本二业务原因: pair.right?.businessReason ?? "",
        版本一业务评分: pair.left?.businessScore ?? "",
        版本二业务评分: pair.right?.businessScore ?? "",
        版本一合规结论: pair.left?.complianceConclusion ?? "",
        版本二合规结论: pair.right?.complianceConclusion ?? "",
      };
    });
}
