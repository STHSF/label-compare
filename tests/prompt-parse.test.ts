import assert from "node:assert/strict";
import { test } from "node:test";
import { extractPiece, present, pullSseEvents, readCompletion, splitThinkTags } from "../src/lib/prompt/parseResponse";

test("reads content and reasoning_content", () => {
  const piece = extractPiece({
    choices: [{ message: { role: "assistant", content: "最终回答", reasoning_content: "先想清楚" } }],
  });
  const view = present(piece.content, piece.reasoning, piece.explicit, true);
  assert.equal(view.output, "最终回答");
  assert.equal(view.thinking, "先想清楚");
  assert.equal(view.hasThinking, true);
});

test("reads message.reasoning and content arrays", () => {
  const piece = extractPiece({
    choices: [
      {
        message: {
          reasoning: "推理",
          content: [
            { type: "thinking", thinking: "不应重复进正文" },
            { type: "text", text: "可见回答" },
          ],
        },
      },
    ],
  });
  const view = present(piece.content, piece.reasoning, piece.explicit, true);
  assert.equal(view.output, "可见回答");
  assert.match(view.thinking, /推理/);
  assert.match(view.thinking, /不应重复进正文/);
  assert.doesNotMatch(view.output, /不应重复/);
});

test("splits think tags out of the answer", () => {
  const split = splitThinkTags("前文<think>内部</think>后文<thinking>第二段</thinking>");
  assert.equal(split.content, "前文后文");
  assert.match(split.reasoning, /内部/);
  assert.match(split.reasoning, /第二段/);
  const partial = splitThinkTags("答案<think>还在想");
  assert.equal(partial.content, "答案");
  assert.equal(partial.reasoning, "还在想");
});

test("parses SSE deltas then DONE", () => {
  const text = [
    'data: {"choices":[{"delta":{"reasoning_content":"想"}}]}',
    "",
    'data: {"choices":[{"delta":{"reasoning_content":"一想"}}]}',
    "",
    'data: {"choices":[{"delta":{"content":"好"}}]}',
    "",
    'data: {"choices":[{"delta":{"content":"的"}}]}',
    "",
    "data: [DONE]",
    "",
  ].join("\n");
  const pulled = pullSseEvents(text, true);
  let content = "";
  let reasoning = "";
  for (const event of pulled.events) {
    if (event.done || !event.data) continue;
    const piece = extractPiece(event.data);
    content += piece.content;
    reasoning += piece.reasoning;
  }
  const view = present(content, reasoning, true, true);
  assert.equal(view.thinking, "想一想");
  assert.equal(view.output, "好的");
});

test("readCompletion streams a Response body", async () => {
  const encoder = new TextEncoder();
  const chunks = [
    'data: {"choices":[{"delta":{"reasoning_content":"因为"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"可以"}}]}\n\n',
    "data: [DONE]\n\n",
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
  const updates: string[] = [];
  const view = await readCompletion(response, true, (next) => updates.push(next.output));
  assert.equal(view.thinking, "因为");
  assert.equal(view.output, "可以");
  assert.ok(updates.length >= 1);
});

test("readCompletion accepts a non-stream JSON body", async () => {
  const response = new Response(
    JSON.stringify({ choices: [{ message: { content: "纯文本", reasoning: "念头" } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
  const view = await readCompletion(response, false, () => {});
  assert.equal(view.output, "纯文本");
  assert.equal(view.thinking, "念头");
});

test("stream error payload throws", async () => {
  const response = new Response('data: {"error":{"message":"余额不足"}}\n\n', {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
  await assert.rejects(() => readCompletion(response, true, () => {}), /余额不足/);
});
