"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { parseRefer, type HistoryTurn, type ReferenceItem, type ReferSection } from "@/lib/refer";

const INLINE_SECTIONS = new Set([
  "QUESTION",
  "TIME",
  "PERSONA_NAME",
  "CHANNEL",
  "PLANNER",
  "USER_TAG",
]);

export function ReferView({ text }: { text: string }) {
  const [raw, setRaw] = useState(false);
  if (!text.trim()) return <p className="text-sm text-[#8a8175]">（空）</p>;

  const parsed = parseRefer(text);
  if (!parsed.sections.length) {
    return <p className="whitespace-pre-wrap text-sm leading-6 text-[#3f3a33]">{text}</p>;
  }

  return (
    <div className="space-y-2">
      {parsed.sections.map((section) => (
        <SectionBlock
          key={section.id}
          section={section}
          history={section.id === "HISTORY" ? parsed.history : []}
          references={section.id === "REFERENCE" ? parsed.references : []}
        />
      ))}
      <Button variant="ghost" size="sm" onClick={() => setRaw((open) => !open)}>
        {raw ? "收起原文" : "查看原文"}
      </Button>
      {raw ? (
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-[#f7f3ec] p-3 font-sans text-xs leading-5 text-[#3f3a33]">
          {text}
        </pre>
      ) : null}
    </div>
  );
}

function SectionBlock({
  section,
  history,
  references,
}: {
  section: ReferSection;
  history: HistoryTurn[];
  references: ReferenceItem[];
}) {
  if (section.id === "HISTORY" && history.length) {
    return (
      <details className="rounded-lg border border-[#efe6d8] bg-[#fffcf8] px-3 py-2">
        <summary className="cursor-pointer text-sm text-[#3f3a33]">
          {section.title}
          <span className="ml-2 text-xs text-[#a3988b]">{history.length} 轮</span>
        </summary>
        <div className="mt-2 space-y-2">
          {history.map((turn) => (
            <article key={turn.n} className="rounded-md bg-white px-2.5 py-2">
              <p className="text-xs text-[#8a8175]">
                第 {turn.n} 轮{turn.time ? ` · ${turn.time}` : ""}
              </p>
              <p className="mt-1 text-sm leading-6 text-[#1c1915]">{turn.question}</p>
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-[#1e3a5f]">回答</summary>
                <p className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap text-sm leading-6 text-[#3f3a33]">
                  {turn.answer}
                </p>
              </details>
            </article>
          ))}
        </div>
      </details>
    );
  }

  if (section.id === "REFERENCE" && references.length) {
    return (
      <details className="rounded-lg border border-[#efe6d8] bg-[#fffcf8] px-3 py-2">
        <summary className="cursor-pointer text-sm text-[#3f3a33]">
          {section.title}
          <span className="ml-2 text-xs text-[#a3988b]">{references.length} 条</span>
        </summary>
        <div className="mt-2 space-y-1.5">
          {references.map((item) => (
            <details key={item.index} className="rounded-md bg-white px-2.5 py-2">
              <summary className="cursor-pointer text-sm leading-6 text-[#1c1915]">
                <span className="mr-2 font-mono text-xs text-[#8a8175]">{item.index}</span>
                {item.title}
              </summary>
              <p className="mt-1 text-xs text-[#8a8175]">
                {[item.source, item.publishedAt].filter(Boolean).join(" · ") || "无来源信息"}
              </p>
              <div className="mt-1 max-h-56 space-y-2 overflow-auto">
                {item.parts.map((part, index) => (
                  <div key={`${item.index}-${index}`}>
                    {part.label ? (
                      <p className="text-xs font-medium text-[#5c564e]">{part.label}</p>
                    ) : null}
                    <p className="whitespace-pre-wrap text-sm leading-6 text-[#3f3a33]">{part.text}</p>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      </details>
    );
  }

  const inline = INLINE_SECTIONS.has(section.id) && section.body.length <= 280;
  if (inline) {
    return (
      <div className="rounded-lg border border-[#efe6d8] bg-[#fffcf8] px-3 py-2">
        <p className="text-xs text-[#8a8175]">{section.title}</p>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-[#1c1915]">{section.body}</p>
      </div>
    );
  }

  return (
    <details className="rounded-lg border border-[#efe6d8] bg-[#fffcf8] px-3 py-2">
      <summary className="cursor-pointer text-sm text-[#3f3a33]">
        {section.title}
        <span className="ml-2 text-xs text-[#a3988b]">{section.body.length.toLocaleString("zh-CN")} 字</span>
      </summary>
      <p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-sm leading-6 text-[#3f3a33]">
        {section.body}
      </p>
    </details>
  );
}
