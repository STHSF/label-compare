export type SideRecord = {
  /** Alignment key. Duplicates become `12#2`. */
  id: string;
  rawId: string;
  occurrence: number;
  question: string;
  answer: string;
  refer: string;
  complianceConclusion: string;
  complianceReason: string;
  businessConclusion: string;
  businessReason: string;
  businessScore: string;
};

export type SummaryRow = {
  kind: "summary" | "metadata";
  cells: Record<string, string>;
};

export type ParsedSheet = {
  headers: string[];
  records: SideRecord[];
  summaries: SummaryRow[];
  warnings: string[];
};

export type QuestionView = {
  shared: string | null;
  left: string;
  right: string;
  note: string;
};

export type AlignedPair = {
  id: string;
  left: SideRecord | null;
  right: SideRecord | null;
  question: QuestionView;
  conclusionDiff: boolean;
  reasonDiff: boolean;
  answerDiff: boolean;
  referDiff: boolean;
  scoreDiff: boolean;
  complianceConclusionDiff: boolean;
  complianceReasonDiff: boolean;
  oneSided: "left" | "right" | null;
};

export type DiffFilter = "all" | "business" | "conclusion" | "reason" | "answer" | "oneSided";

export type VerdictFilter = "all" | "pass" | "fail";

export type FilterId = DiffFilter | "prodPass" | "prodFail" | "testPass" | "testFail";

export const DIFF_FILTERS: { id: DiffFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "business", label: "业务差异" },
  { id: "conclusion", label: "结论不同" },
  { id: "reason", label: "原因不同" },
  { id: "answer", label: "答案不同" },
  { id: "oneSided", label: "仅单侧" },
];

export const VERDICT_FILTERS: { id: VerdictFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "pass", label: "通过" },
  { id: "fail", label: "不通过" },
];
