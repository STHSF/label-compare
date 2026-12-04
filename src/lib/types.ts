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

export type FilterId =
  | "all"
  | "business"
  | "conclusion"
  | "reason"
  | "answer"
  | "oneSided"
  | "prodPass"
  | "prodFail"
  | "testPass"
  | "testFail";

export const FILTERS: { id: FilterId; label: string; hint: string }[] = [
  { id: "all", label: "全部", hint: "按序号看全部对照" },
  {
    id: "business",
    label: "业务差异",
    hint: "业务结论或业务原因不同，以及只在一侧出现的序号",
  },
  { id: "conclusion", label: "结论不同", hint: "两侧都有记录，且业务结论不同" },
  { id: "reason", label: "原因不同", hint: "两侧都有记录，且业务原因不同" },
  { id: "answer", label: "答案不同", hint: "两侧都有记录，且 answer 不同" },
  { id: "oneSided", label: "仅单侧", hint: "序号只出现在生产或只出现在测试" },
  { id: "prodPass", label: "生产通过", hint: "生产侧业务结论是「通过」" },
  { id: "prodFail", label: "生产不通过", hint: "生产侧有记录，且业务结论不是「通过」" },
  { id: "testPass", label: "测试通过", hint: "测试侧业务结论是「通过」" },
  { id: "testFail", label: "测试不通过", hint: "测试侧有记录，且业务结论不是「通过」" },
];
