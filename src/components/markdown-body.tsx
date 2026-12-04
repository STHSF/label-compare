"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { prepareMarkdown } from "@/lib/markdown";

export function MarkdownBody({ text }: { text: string }) {
  if (!text.trim()) {
    return <p className="text-sm text-[#8a8175]">（空）</p>;
  }

  return (
    <div className="md-body text-sm leading-6 text-[#1c1915]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {prepareMarkdown(text)}
      </ReactMarkdown>
    </div>
  );
}
