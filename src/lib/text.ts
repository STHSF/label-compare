import type { QuestionView, SideRecord } from "./types";

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function cleanCell(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(/\uFEFF/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

/** Excel often turns 12 into 12.0. Keep integer-looking ids stable. */
export function canonicalId(raw: string): string {
  const trimmed = raw.trim();
  if (/^-?\d+(?:\.0+)?$/.test(trimmed)) return String(parseInt(trimmed, 10));
  return trimmed;
}

export function normalizeCompare(value: string): string {
  return cleanCell(value).trim();
}

export function sameText(a: string, b: string): boolean {
  return normalizeCompare(a) === normalizeCompare(b);
}

export function extractQuestion(
  questionField: string,
  refer: string,
): { text: string; source: "column" | "marker" | "turn" | "none" } {
  const marked = questionBetweenMarkers(refer);
  if (marked) return { text: marked, source: "marker" };
  const fromColumn = questionField.trim();
  if (fromColumn) return { text: fromColumn, source: "column" };
  const fromTurn = questionFromTurns(refer);
  if (fromTurn) return { text: fromTurn, source: "turn" };
  return { text: "", source: "none" };
}

const MARKED_QUESTION_RE = /\[START_QUESTION\]([\s\S]*?)\[END_QUESTION\]/;

function questionBetweenMarkers(refer: string): string {
  const match = refer.match(MARKED_QUESTION_RE);
  if (!match) return "";
  return tidyQuestion(stripSectionHeading(match[1] ?? ""));
}

export function stripSectionHeading(body: string): string {
  return body.replace(/^\s*#?\s*\*[^*]+\*\s*[:：]\s*/, "").trim();
}

const TURN_RE = /\[TURN\s*(\d+)\s*\]/gi;
const QUESTION_RE =
  /(?<![A-Za-z])Q\s*[:：]\s*([\s\S]*?)(?=\s+A\s*[:：]|(?<![A-Za-z])Q\s*[:：]|\[TURN\s*\d+\s*\]|$)/gi;

export function questionFromRefer(refer: string): string {
  return questionBetweenMarkers(refer) || questionFromTurns(refer);
}

function questionFromTurns(refer: string): string {
  if (!refer.trim()) return "";
  const turns = splitTurns(refer);
  const scope = turns.length ? turns[turns.length - 1].body : refer;
  const found = lastQuestion(scope) || (turns.length ? lastQuestion(refer) : "");
  return tidyQuestion(found);
}

function splitTurns(refer: string): { body: string }[] {
  const matches = [...refer.matchAll(TURN_RE)];
  if (!matches.length) return [];
  return matches.map((match, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end =
      index + 1 < matches.length
        ? (matches[index + 1].index ?? refer.length)
        : refer.length;
    return { body: refer.slice(start, end) };
  });
}

function lastQuestion(scope: string): string {
  const found = [...scope.matchAll(QUESTION_RE)];
  if (!found.length) return "";
  return found[found.length - 1][1] ?? "";
}

function tidyQuestion(raw: string): string {
  const text = raw.replace(/[ \t]+\n/g, "\n").trim();
  if (!text) return "";
  if (text.length <= 800) return text;
  const paragraph = text.split(/\n\s*\n/)[0]?.trim() ?? text;
  if (paragraph.length <= 800) return paragraph;
  return `${paragraph.slice(0, 800).trimEnd()}…`;
}

export function resolveQuestion(
  left: SideRecord | null,
  right: SideRecord | null,
): QuestionView {
  const leftQuestion = left
    ? extractQuestion(left.question, left.refer)
    : { text: "", source: "none" as const };
  const rightQuestion = right
    ? extractQuestion(right.question, right.refer)
    : { text: "", source: "none" as const };

  if (
    leftQuestion.text &&
    rightQuestion.text &&
    sameText(leftQuestion.text, rightQuestion.text)
  ) {
    return {
      shared: leftQuestion.text,
      left: leftQuestion.text,
      right: rightQuestion.text,
      note: noteFor(leftQuestion.source, rightQuestion.source),
    };
  }

  if (leftQuestion.text && rightQuestion.text) {
    return {
      shared: null,
      left: leftQuestion.text,
      right: rightQuestion.text,
      note: "两侧提取出的问题不一致",
    };
  }

  const only = leftQuestion.text || rightQuestion.text;
  if (!only) {
    return {
      shared: null,
      left: "",
      right: "",
      note: "没有找到 START_QUESTION，question 列也为空",
    };
  }

  const source = leftQuestion.text ? leftQuestion.source : rightQuestion.source;
  return {
    shared: only,
    left: leftQuestion.text,
    right: rightQuestion.text,
    note: noteFor(source),
  };
}

function noteFor(
  ...sources: Array<"column" | "marker" | "turn" | "none">
): string {
  if (sources.includes("marker")) return "从 START_QUESTION 提取";
  if (sources.includes("column")) return "来自 question 列";
  return "从参考记录的最近一轮提问提取";
}

export type DiffPiece = { type: "same" | "diff"; text: string };

export function clauseDiff(
  left: string,
  right: string,
): { left: DiffPiece[]; right: DiffPiece[] } | null {
  if (left.length > 8000 || right.length > 8000) return null;
  const leftParts = splitClauses(left);
  const rightParts = splitClauses(right);
  if (!leftParts.length && !rightParts.length) return null;
  if (leftParts.length > 80 || rightParts.length > 80) return null;
  const matched = lcsMatch(leftParts, rightParts);
  return {
    left: paint(leftParts, matched.left),
    right: paint(rightParts, matched.right),
  };
}

function splitClauses(value: string): string[] {
  if (!value) return [];
  const parts = value.split(/(?<=[。！？；\n])/);
  return parts.filter((part) => part.length > 0);
}

function lcsMatch(left: string[], right: string[]) {
  const rows = left.length;
  const cols = right.length;
  const table: number[][] = Array.from({ length: rows + 1 }, () =>
    Array(cols + 1).fill(0),
  );
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[i][j] =
        left[i] === right[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const leftMatched = new Set<number>();
  const rightMatched = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (left[i] === right[j]) {
      leftMatched.add(i);
      rightMatched.add(j);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  return { left: leftMatched, right: rightMatched };
}

function paint(parts: string[], matched: Set<number>): DiffPiece[] {
  const pieces: DiffPiece[] = [];
  parts.forEach((part, index) => {
    const type = matched.has(index) ? "same" : "diff";
    const previous = pieces[pieces.length - 1];
    if (previous && previous.type === type) previous.text += part;
    else pieces.push({ type, text: part });
  });
  return pieces;
}

export function compareIds(a: string, b: string): number {
  const [aBase, aOcc = "1"] = a.split("#");
  const [bBase, bOcc = "1"] = b.split("#");
  const byBase = aBase.localeCompare(bBase, "zh-Hans-CN", { numeric: true });
  if (byBase !== 0) return byBase;
  return Number(aOcc) - Number(bOcc);
}
