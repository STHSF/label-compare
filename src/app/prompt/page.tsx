import type { Metadata } from "next";

import Playground from "@/components/prompt/playground";

export const metadata: Metadata = {
  title: "提示词调用",
  description: "用系统提示词和用户提示词调用 OpenAI 兼容的 Chat Completions",
};

export default function PromptPage() {
  return <Playground />;
}
