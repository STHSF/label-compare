import Papa from "papaparse";
import { uid } from "./id";
import type { Row } from "./types";

export const TABLE_HEADERS = ["traceid", "用户问", "系统提示词", "用户提示词", "思考过程", "output"] as const;

const FIELD_ALIASES: Record<keyof ImportedFields, string[]> = {
  traceid: ["traceid", "trace id", "trace_id"],
  question: ["用户问", "用户问题", "问题", "question", "query", "user question", "user_question"],
  system: ["系统提示词", "系统提示", "system", "system prompt", "system_prompt"],
  user: ["用户提示词", "用户提示", "user prompt", "user_prompt", "prompt", "user"],
  thinking: ["思考过程", "思考", "thinking", "reasoning", "reasoning content", "reasoning_content", "思维链", "cot"],
  output: ["output", "输出", "回答", "answer", "response", "assistant"],
};

type FieldKey = keyof typeof FIELD_ALIASES;

export type ImportedFields = {
  traceid: string;
  question: string;
  system: string;
  user: string;
  thinking: string;
  output: string;
};

const MAX_ROWS = 2000;

export function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

export function mapHeaders(headers: string[]): Partial<Record<FieldKey, string>> {
  const remaining = headers.filter((header) => header.trim());
  const used = new Set<string>();
  const mapping: Partial<Record<FieldKey, string>> = {};
  const fields = Object.keys(FIELD_ALIASES) as FieldKey[];
  for (const field of fields) {
    const aliases = new Set(FIELD_ALIASES[field].map((alias) => normalizeHeader(alias)));
    const found = remaining.find((header) => !used.has(header) && aliases.has(normalizeHeader(header)));
    if (found) {
      mapping[field] = found;
      used.add(found);
    }
  }
  return mapping;
}

function cell(value: unknown): string {
  if (value == null) return "";
  return String(value).replace(/\r\n/g, "\n").trim();
}

export function rowsFromRecords(records: Record<string, unknown>[]): ImportedFields[] {
  const withKeys = records.filter((record) => Object.keys(record).some((key) => key.trim()));
  if (!withKeys.length) throw new Error("表格没有数据行");
  const headers = [...new Set(withKeys.flatMap((record) => Object.keys(record)))];
  const mapping = mapHeaders(headers);
  if (!mapping.user) {
    const shown = headers.map((header) => header.trim()).filter(Boolean).join("、") || "（空）";
    throw new Error(`没有找到「用户提示词」列。当前表头：${shown}`);
  }
  const rows: ImportedFields[] = [];
  for (const record of withKeys) {
    const item: ImportedFields = {
      traceid: mapping.traceid ? cell(record[mapping.traceid]) : "",
      question: mapping.question ? cell(record[mapping.question]) : "",
      system: mapping.system ? cell(record[mapping.system]) : "",
      user: cell(record[mapping.user]),
      thinking: mapping.thinking ? cell(record[mapping.thinking]) : "",
      output: mapping.output ? cell(record[mapping.output]) : "",
    };
    if (!item.traceid && !item.question && !item.system && !item.user && !item.thinking && !item.output) {
      continue;
    }
    rows.push(item);
  }
  if (!rows.length) throw new Error("表格里没有可用的数据行");
  if (rows.length > MAX_ROWS) {
    throw new Error(`一次最多导入 ${MAX_ROWS} 行，当前有 ${rows.length} 行`);
  }
  return rows.map((row, index) => ({
    ...row,
    traceid: row.traceid || `行${index + 1}`,
  }));
}

export function parseCsv(text: string): ImportedFields[] {
  const clean = text.replace(/^\uFEFF/, "");
  const parsed = Papa.parse<Record<string, unknown>>(clean, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.replace(/^\uFEFF/, "").trim(),
  });
  if (parsed.errors.length && parsed.data.length === 0) {
    throw new Error(`CSV 解析失败：${parsed.errors[0]?.message || "未知错误"}`);
  }
  return rowsFromRecords(parsed.data);
}

type XlsxModule = {
  read: (data: ArrayBuffer | Buffer, opts: { type: "array" | "buffer" }) => {
    SheetNames: string[];
    Sheets: Record<string, unknown>;
  };
  utils: {
    sheet_to_json: (sheet: unknown, opts: { defval: string; raw: boolean }) => Record<string, unknown>[];
  };
};

async function loadXlsx(): Promise<XlsxModule> {
  const mod = (await import("xlsx")) as unknown as {
    read?: XlsxModule["read"];
    utils?: XlsxModule["utils"];
    default?: XlsxModule;
  };
  if (typeof mod.read === "function" && mod.utils) return mod as XlsxModule;
  if (mod.default && typeof mod.default.read === "function") return mod.default;
  throw new Error("无法加载 Excel 解析库");
}

export async function parseXlsxBuffer(data: ArrayBuffer): Promise<ImportedFields[]> {
  const xlsx = await loadXlsx();
  const workbook = xlsx.read(data, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("Excel 里没有工作表");
  const sheet = workbook.Sheets[sheetName];
  const records = xlsx.utils.sheet_to_json(sheet, { defval: "", raw: false });
  return rowsFromRecords(records);
}

export async function parseTableFile(file: File): Promise<ImportedFields[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    return parseCsv(await file.text());
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    return parseXlsxBuffer(await file.arrayBuffer());
  }
  throw new Error("请上传 .csv 或 .xlsx 文件");
}

export function importedToRows(items: ImportedFields[]): Row[] {
  return items.map((item) => ({
    id: uid(),
    traceid: item.traceid,
    question: item.question,
    system: item.system,
    user: item.user,
    thinking: item.thinking,
    output: item.output,
    status: item.output.trim() ? "ok" : "idle",
    error: "",
  }));
}

export function rowsToCsv(rows: Array<Pick<Row, "traceid" | "question" | "system" | "user" | "thinking" | "output">>): string {
  const matrix = [
    [...TABLE_HEADERS],
    ...rows.map((row) => [row.traceid, row.question, row.system, row.user, row.thinking, row.output]),
  ];
  return `\uFEFF${Papa.unparse(matrix)}`;
}

export function templateCsv(): string {
  return rowsToCsv([
    {
      traceid: "demo-1",
      question: "示例问题",
      system: "你是一个简洁的助手。",
      user: "请用一句话介绍你自己。",
      thinking: "",
      output: "",
    },
  ]);
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
