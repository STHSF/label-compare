"use client";

import { useEffect, useRef, useState } from "react";
import {
  buildChatBody,
  executeChat,
  headersFromSettings,
  isAbortError,
  messagesSample,
  parseModelConfig,
  probeChatBody,
  resolveEndpoint,
} from "@/lib/prompt/request";
import type { ModelProfile, Settings } from "@/lib/prompt/types";
import { btnPrimary, btnQuiet, btnSecondary, inputClass, textareaClass } from "@/components/prompt/ui";

const hasProxy = process.env.NEXT_PUBLIC_HAS_PROXY === "1";

type ProbeResult =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "stopped" }
  | { kind: "ok"; text: string }
  | { kind: "error"; text: string };

function brief(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 240) return trimmed;
  return `${trimmed.slice(0, 240)}…`;
}

export default function ConfigDrawer({
  open,
  profiles,
  activeId,
  settings,
  onClose,
  onSelect,
  onRename,
  onAdd,
  onDelete,
  onChange,
}: {
  open: boolean;
  profiles: ModelProfile[];
  activeId: string;
  settings: Settings;
  onClose: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onChange: (settings: Settings) => void;
}) {
  const [probe, setProbe] = useState<{ profileId: string; result: ProbeResult }>({
    profileId: activeId,
    result: { kind: "idle" },
  });
  const runningRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const active = profiles.find((profile) => profile.id === activeId) ?? profiles[0];
  const shown: ProbeResult = probe.profileId === activeId ? probe.result : { kind: "idle" };
  const testing = shown.kind === "running";
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });

  let urlError = "";
  try {
    resolveEndpoint(settings.url);
  } catch (error) {
    urlError = error instanceof Error ? error.message : "地址不完整";
  }
  let configError = "";
  try {
    parseModelConfig(settings.configJson);
  } catch (error) {
    configError = error instanceof Error ? error.message : "配置 JSON 无法解析";
  }

  function stopProbe() {
    abortRef.current?.abort();
    setProbe({ profileId: activeId, result: { kind: "stopped" } });
  }

  async function runProbe() {
    if (runningRef.current) {
      stopProbe();
      return;
    }
    const profileId = activeId;
    const current = settings;
    runningRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setProbe({ profileId, result: { kind: "running" } });
    try {
      const view = await executeChat({
        url: resolveEndpoint(current.url),
        headers: headersFromSettings(current),
        body: probeChatBody(current),
        useProxy: current.useProxy && hasProxy,
        signal: controller.signal,
        onUpdate: () => {},
      });
      if (!mountedRef.current) return;
      if (controller.signal.aborted) {
        setProbe({ profileId, result: { kind: "stopped" } });
        return;
      }
      const text = brief(view.output) || brief(view.thinking);
      setProbe({ profileId, result: { kind: "ok", text: text ? `成功：${text}` : "成功" } });
    } catch (error) {
      if (!mountedRef.current) return;
      if (isAbortError(error) || controller.signal.aborted) {
        setProbe({ profileId, result: { kind: "stopped" } });
        return;
      }
      const message = error instanceof Error ? error.message : "测试失败";
      setProbe({ profileId, result: { kind: "error", text: brief(message) } });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      runningRef.current = false;
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#1c1915]/30" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="模型配置"
        className="flex h-full w-full max-w-[680px] flex-col bg-[#fbf7f0] shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e4d9c8] px-4 py-3">
          <div>
            <h2 className="text-base font-medium">模型配置</h2>
            <p className="text-xs text-[#6d665c]">密钥只保存在这台浏览器里</p>
          </div>
          <button type="button" className={btnQuiet} onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-auto px-4 py-4">
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">模型版本</h3>
              <button type="button" className={btnSecondary} onClick={onAdd}>
                新增
              </button>
            </div>
            <p className="text-xs leading-5 text-[#6d665c]">
              每个版本保存自己的地址和这份 JSON。模型调用和批量调用都使用当前选中的版本。
            </p>
            <ul className="overflow-hidden rounded-md border border-[#e4d9c8]" data-testid="profile-list">
              {profiles.map((profile) => {
                const selected = profile.id === active?.id;
                return (
                  <li key={profile.id} className="border-b border-[#e4d9c8] last:border-b-0">
                    <button
                      type="button"
                      aria-current={selected ? "true" : undefined}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                        selected ? "bg-[#e7f3f1] font-medium text-[#1c1915]" : "bg-white hover:bg-[#f3efe6]"
                      }`}
                      onClick={() => onSelect(profile.id)}
                    >
                      <span className="min-w-0 truncate">{profile.name.trim() || "未命名"}</span>
                      {selected && <span className="shrink-0 text-xs text-[#115e59]">当前</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {active && (
              <label className="block text-xs text-[#6d665c]">
                名称
                <input
                  className={`${inputClass} mt-1`}
                  value={active.name}
                  aria-label="模型版本名称"
                  onChange={(event) => onRename(active.id, event.target.value)}
                />
              </label>
            )}
            <button
              type="button"
              className={btnSecondary}
              disabled={profiles.length <= 1}
              onClick={() => active && onDelete(active.id)}
            >
              删除当前版本
            </button>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium">接口</h3>
            <label className="block text-xs text-[#6d665c]">
              Chat Completions 地址
              <input
                className={`${inputClass} mt-1 font-mono text-[13px]`}
                value={settings.url}
                aria-label="Chat Completions 地址"
                onChange={(event) => set("url", event.target.value)}
                placeholder="http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions"
                spellCheck={false}
              />
            </label>
            {urlError && (
              <p className="text-xs text-[#9b2c2c]" role="alert">
                {urlError}
              </p>
            )}
            {hasProxy ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={settings.useProxy}
                  onChange={(event) => set("useProxy", event.target.checked)}
                />
                <span>
                  通过本地代理调用
                  <span className="mt-0.5 block text-xs text-[#6d665c]">仅 npm run dev 可用。由本机把请求转到目标接口，用来绕过浏览器 CORS。</span>
                </span>
              </label>
            ) : (
              <p className="text-xs text-[#6d665c]">当前是静态页面，请求由浏览器直接发出，接口需要允许 CORS。</p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium">请求头和超参数</h3>
            <p className="text-xs leading-5 text-[#6d665c]">
              headers 里的键是请求头，Authorization 为空则不发送。其余键是请求体超参；messages 由当前系统提示词和用户提示词生成，写在 JSON 里也不会覆盖。
            </p>
            <textarea
              className={`${textareaClass} min-h-[26rem] resize-y font-mono text-[13px] leading-5`}
              value={settings.configJson}
              aria-label="请求头和超参数"
              spellCheck={false}
              onChange={(event) => set("configJson", event.target.value)}
            />
            {configError && (
              <p className="text-xs text-[#9b2c2c]" role="alert">
                {configError}
              </p>
            )}
            <div className="space-y-2 pt-1">
              <h4 className="text-xs font-medium text-[#1c1915]">messages 样例</h4>
              <p className="text-xs leading-5 text-[#6d665c]">只读，不会写入上面的 JSON。模型调用发出的 messages 是系统提示词加用户提示词。</p>
              <pre
                aria-label="messages 样例"
                className="overflow-auto whitespace-pre-wrap break-all rounded-md border border-[#e4d9c8] bg-white px-3 py-2 font-mono text-[13px] leading-5 text-[#1c1915]"
              >
                {JSON.stringify(messagesSample(), null, 2)}
              </pre>
            </div>
          </section>
        </div>
        <div className="shrink-0 border-t border-[#e4d9c8] bg-[#fbf7f0] px-4 py-3">
          <div className="flex items-start gap-3">
            <button type="button" className={`${btnPrimary} shrink-0`} onClick={() => void runProbe()}>
              {testing ? "停止" : "测试"}
            </button>
            <p
              className={`min-w-0 flex-1 whitespace-pre-wrap break-all text-xs leading-5 ${
                shown.kind === "error" ? "text-[#9b2c2c]" : shown.kind === "ok" ? "text-[#115e59]" : "text-[#6d665c]"
              }`}
              aria-live="polite"
            >
              {shown.kind === "idle" && "用当前地址、JSON 和上面的 messages 样例发送，不改页面上的提示词和调用结果。"}
              {shown.kind === "running" && "请求中"}
              {shown.kind === "stopped" && "已停止"}
              {shown.kind === "ok" && shown.text}
              {shown.kind === "error" && shown.text}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
