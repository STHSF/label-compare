import { stripSectionHeading } from "./text";

export type ReferSection = {
  id: string;
  title: string;
  body: string;
};

export type HistoryTurn = {
  n: string;
  time: string;
  question: string;
  answer: string;
};

export type ReferencePart = {
  label: string;
  text: string;
};

export type ReferenceItem = {
  index: string;
  title: string;
  source: string;
  publishedAt: string;
  parts: ReferencePart[];
};

export type ParsedRefer = {
  sections: ReferSection[];
  history: HistoryTurn[];
  references: ReferenceItem[];
};

const SECTION_RE = /\[START_([A-Z0-9_]+)\]([\s\S]*?)\[END_\1\]/g;
const TURN_RE =
  /\[TURN\s*(\d+)\]\s*(?:提问时间：\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}))?\s*Q:\s*([\s\S]*?)\s+A:\s*([\s\S]*?)(?=\[TURN\s*\d+\]|$)/g;
const REFERENCE_RE =
  /index:(\d+)\s+title：\s*([\s\S]*?)\s+content：\s*([\s\S]*?)(?=\s*index:\d+\s+title：|$)/g;

export function parseRefer(refer: string): ParsedRefer {
  const sections: ReferSection[] = [];
  for (const match of refer.matchAll(SECTION_RE)) {
    const id = match[1] ?? "";
    const raw = match[2] ?? "";
    const title = sectionTitle(raw) || id;
    const body = stripSectionHeading(raw);
    if (!body && id !== "HISTORY" && id !== "REFERENCE") continue;
    sections.push({ id, title, body });
  }

  const historySection = sections.find((section) => section.id === "HISTORY");
  const referenceSection = sections.find((section) => section.id === "REFERENCE");

  return {
    sections,
    history: historySection ? parseHistory(historySection.body) : [],
    references: referenceSection ? parseReferences(referenceSection.body) : [],
  };
}

function sectionTitle(body: string): string {
  const match = body.match(/^\s*#?\s*\*([^*]+)\*/);
  return match?.[1]?.trim() ?? "";
}

function parseHistory(body: string): HistoryTurn[] {
  return [...body.matchAll(TURN_RE)].map((match) => ({
    n: match[1] ?? "",
    time: (match[2] ?? "").trim(),
    question: (match[3] ?? "").trim(),
    answer: (match[4] ?? "").trim(),
  }));
}

function parseReferences(body: string): ReferenceItem[] {
  return [...body.matchAll(REFERENCE_RE)].map((match) => {
    const content = (match[3] ?? "").trim();
    const meta = content.match(
      /^\s*来源：\s*(.*?)\s*发布时间：\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s*/,
    );
    const rest = meta ? content.slice(meta[0].length).trim() : content;
    return {
      index: match[1] ?? "",
      title: (match[2] ?? "").trim(),
      source: meta?.[1]?.trim() ?? "",
      publishedAt: meta?.[2]?.trim() ?? "",
      parts: splitParts(rest),
    };
  });
}

function splitParts(content: string): ReferencePart[] {
  const pieces = content.split(/\s*正文(\d+)：\s*/);
  if (pieces.length < 3) {
    return content ? [{ label: "", text: content }] : [];
  }
  const parts: ReferencePart[] = [];
  if (pieces[0]?.trim()) parts.push({ label: "", text: pieces[0].trim() });
  for (let index = 1; index < pieces.length; index += 2) {
    const text = pieces[index + 1]?.trim() ?? "";
    if (text) parts.push({ label: `正文${pieces[index]}`, text });
  }
  return parts;
}
