import Papa from "papaparse";

import type { ParsedSheet, SideRecord, SummaryRow } from "./types";
import { canonicalId, cleanCell, stripBom } from "./text";

const REQUIRED = ["序号", "answer", "refer", "业务结论", "业务原因"] as const;

const HEADER_TO_FIELD = {
  序号: "id",
  question: "question",
  answer: "answer",
  refer: "refer",
  合规结论: "complianceConclusion",
  合规原因: "complianceReason",
  业务结论: "businessConclusion",
  业务原因: "businessReason",
  业务评分: "businessScore",
} as const;

type FieldName = (typeof HEADER_TO_FIELD)[keyof typeof HEADER_TO_FIELD];

export async function parseArrayBuffer(
  buffer: ArrayBuffer,
  filename: string,
): Promise<ParsedSheet> {
  const bytes = new Uint8Array(buffer);
  const lower = filename.toLowerCase();
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || isZip || isOle) {
    return parseWorkbook(buffer);
  }
  const text = stripBom(new TextDecoder("utf-8").decode(buffer));
  return parseCsvText(text);
}

export function parseCsvText(text: string): ParsedSheet {
  const parsed = Papa.parse<string[]>(stripBom(text), {
    header: false,
    skipEmptyLines: false,
  });
  const matrix = (parsed.data ?? []).map((row) =>
    (Array.isArray(row) ? row : [String(row ?? "")]).map((cell) => cleanCell(cell)),
  );
  const sheet = matrixToSheet(matrix);
  if (!sheet) {
    const detail = parsed.errors[0]?.message;
    throw new Error(
      detail
        ? `没有找到表头行（需要列：序号、answer、refer、业务结论、业务原因）。${detail}`
        : "没有找到表头行（需要列：序号、answer、refer、业务结论、业务原因）",
    );
  }
  return sheet;
}

async function parseWorkbook(buffer: ArrayBuffer): Promise<ParsedSheet> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(buffer, { type: "array" });
  const checked: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    checked.push(sheetName);
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      raw: false,
      defval: "",
      blankrows: false,
    });
    const matrix = rows.map((row) =>
      (Array.isArray(row) ? row : []).map((cell) => cleanCell(cell)),
    );
    const parsed = matrixToSheet(matrix);
    if (parsed) return parsed;
  }
  throw new Error(
    `没有找到包含「序号、answer、refer、业务结论、业务原因」的工作表。已检查：${checked.join("、") || "（空文件）"}`,
  );
}

export function matrixToSheet(matrix: string[][]): ParsedSheet | null {
  const headerIndex = findHeaderRow(matrix);
  if (headerIndex < 0) return null;

  const headers = matrix[headerIndex].map((cell) => cell.trim());
  const columns = new Map<FieldName, number>();
  headers.forEach((header, index) => {
    const key = normalizeHeader(header);
    const field = HEADER_TO_FIELD[key as keyof typeof HEADER_TO_FIELD];
    if (field && !columns.has(field)) columns.set(field, index);
  });

  const missing = REQUIRED.filter((header) => {
    const field = HEADER_TO_FIELD[header];
    return !columns.has(field);
  });
  if (missing.length) return null;

  const records: SideRecord[] = [];
  const summaries: SummaryRow[] = [];
  const seen = new Map<string, number>();
  let skippedBlank = 0;
  const warnings: string[] = [];

  for (const row of matrix.slice(headerIndex + 1)) {
    const cells = headers.map((_, index) => cleanCell(row[index] ?? ""));
    if (cells.every((cell) => !cell.trim())) continue;

    const idRaw = cellAt(cells, columns.get("id"));
    const kind = classifyRow(idRaw, cells);
    if (kind === "summary" || kind === "metadata") {
      const record: Record<string, string> = {};
      headers.forEach((header, index) => {
        const value = cells[index]?.trim() ?? "";
        if (header && value) record[header] = value;
      });
      summaries.push({ kind, cells: record });
      continue;
    }

    if (!idRaw.trim()) {
      skippedBlank += 1;
      continue;
    }

    const baseId = canonicalId(idRaw);
    const occurrence = (seen.get(baseId) ?? 0) + 1;
    seen.set(baseId, occurrence);
    records.push({
      id: occurrence === 1 ? baseId : `${baseId}#${occurrence}`,
      rawId: idRaw.trim(),
      occurrence,
      question: cellAt(cells, columns.get("question")),
      answer: cellAt(cells, columns.get("answer")),
      refer: cellAt(cells, columns.get("refer")),
      complianceConclusion: cellAt(cells, columns.get("complianceConclusion")),
      complianceReason: cellAt(cells, columns.get("complianceReason")),
      businessConclusion: cellAt(cells, columns.get("businessConclusion")),
      businessReason: cellAt(cells, columns.get("businessReason")),
      businessScore: cellAt(cells, columns.get("businessScore")),
    });
  }

  if (skippedBlank) warnings.push(`跳过 ${skippedBlank} 行空序号`);
  for (const [id, count] of seen) {
    if (count > 1) warnings.push(`序号 ${id} 重复 ${count} 次，已按出现顺序分别对齐`);
  }

  return { headers, records, summaries, warnings };
}

function findHeaderRow(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 30);
  for (let index = 0; index < limit; index += 1) {
    const cells = matrix[index].map((cell) => normalizeHeader(cell));
    const hits = REQUIRED.filter((header) => cells.includes(header)).length;
    if (cells.includes("序号") && hits >= REQUIRED.length) return index;
  }
  return -1;
}

function normalizeHeader(header: string): string {
  const trimmed = header.trim().replace(/\uFEFF/g, "").replace(/\u3000/g, "");
  if (/^[A-Za-z]+$/.test(trimmed)) return trimmed.toLowerCase();
  return trimmed;
}

function cellAt(cells: string[], index: number | undefined): string {
  if (index == null) return "";
  return cells[index] ?? "";
}

function classifyRow(
  idRaw: string,
  cells: string[],
): "data" | "summary" | "metadata" {
  const id = idRaw.trim();
  const markers = [id, ...cells.map((cell) => cell.trim())];
  if (markers.some((cell) => cell.toUpperCase() === "METADATA")) return "metadata";
  if (
    id === "统计汇总" ||
    id === "汇总" ||
    id.startsWith("统计汇总") ||
    markers.some((cell) => cell === "统计汇总")
  ) {
    return "summary";
  }
  return "data";
}
