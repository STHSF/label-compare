"use client";

import { useMemo, useState } from "react";
import { uid } from "@/lib/prompt/id";
import { buildChatBody, resolveEndpoint, streamBodyValue } from "@/lib/prompt/request";
import type { HeaderRow, ModelProfile, Settings } from "@/lib/prompt/types";
import { btnQuiet, btnSecondary, inputClass, textareaClass } from "@/components/prompt/ui";

const hasProxy = process.env.NEXT_PUBLIC_HAS_PROXY === "1";

export default function ConfigDrawer({
  open,
  profiles,
  activeId,
  settings,
  systemPrompt,
  userPrompt,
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
  systemPrompt: string;
  userPrompt: string;
  onClose: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onChange: (settings: Settings) => void;
}) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const active = profiles.find((profile) => profile.id === activeId) ?? profiles[0];
  const preview = useMemo(() => {
    try {
      return resolveEndpoint(settings.baseUrl, settings.path);
    } catch (error) {
      return error instanceof Error ? error.message : "地址不完整";
    }
  }, [settings.baseUrl, settings.path]);
  const bodyPreview = useMemo(() => {
    try {
      return JSON.stringify(buildChatBody(settings, systemPrompt, userPrompt), null, 2);
    } catch (error) {
      return error instanceof Error ? error.message : "请求体还不能生成";
    }
  }, [settings, systemPrompt, userPrompt]);

  if (!open) return null;

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });
  const updateHeader = (id: string, patch: Partial<HeaderRow>) =>
    set(
      "headers",
      settings.headers.map((header) => (header.id === id ? { ...header, ...patch } : header)),
    );

  let extrasHint = "";
  if (settings.extrasJson.trim()) {
    try {
      const parsed = JSON.parse(settings.extrasJson) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) extrasHint = "额外 JSON 必须是对象";
    } catch {
      extrasHint = "额外 JSON 暂时无法解析";
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#1c1915]/30" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="模型配置"
        className="flex h-full w-full max-w-[520px] flex-col bg-[#fbf7f0] shadow-xl"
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
              每个版本保存自己的地址、请求头、模型和参数。模型调用和批量调用都使用当前选中的版本。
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
              API Base URL
              <input
                className={`${inputClass} mt-1`}
                value={settings.baseUrl}
                onChange={(event) => set("baseUrl", event.target.value)}
                placeholder="http://10.184.131.15/youfu/ds_v41_flash_test/v1"
                spellCheck={false}
              />
            </label>
            <label className="block text-xs text-[#6d665c]">
              路径或完整 Chat Completions URL
              <input
                className={`${inputClass} mt-1`}
                value={settings.path}
                onChange={(event) => set("path", event.target.value)}
                placeholder="/chat/completions"
                spellCheck={false}
              />
            </label>
            <p className="break-all text-xs text-[#6d665c]">实际请求：{preview}</p>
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
            <h3 className="text-sm font-medium">请求头</h3>
            <p className="text-xs leading-5 text-[#6d665c]">
              Authorization 留空则不发送。密钥只保存在这台浏览器。biz 按你填写的字符串原样发送，不会再解析。
            </p>
            {settings.headers.map((header) => {
              const secret = /authorization|api[-_]?key|token/i.test(header.key);
              const auth = header.key.trim().toLowerCase() === "authorization";
              return (
                <div key={header.id} className="rounded-md border border-[#e4d9c8] bg-white p-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="shrink-0"
                      checked={header.enabled}
                      aria-label={`启用 ${header.key || "请求头"}`}
                      onChange={(event) => updateHeader(header.id, { enabled: event.target.checked })}
                    />
                    <input
                      className={`${inputClass} min-w-0 flex-1`}
                      value={header.key}
                      placeholder="名称"
                      spellCheck={false}
                      onChange={(event) => updateHeader(header.id, { key: event.target.value })}
                    />
                    {secret && (
                      <button
                        type="button"
                        className={`${btnQuiet} shrink-0 whitespace-nowrap`}
                        onClick={() => setShown((prev) => ({ ...prev, [header.id]: !prev[header.id] }))}
                      >
                        {shown[header.id] ? "隐藏" : "显示"}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${btnQuiet} shrink-0 whitespace-nowrap`}
                      onClick={() =>
                        set(
                          "headers",
                          settings.headers.filter((item) => item.id !== header.id),
                        )
                      }
                    >
                      删除
                    </button>
                  </div>
                  <input
                    className={`${inputClass} mt-1.5`}
                    type={secret && !shown[header.id] ? "password" : "text"}
                    value={header.value}
                    placeholder={auth ? "Bearer 你的密钥，留空则不发送" : "值"}
                    spellCheck={false}
                    onChange={(event) => updateHeader(header.id, { value: event.target.value })}
                  />
                </div>
              );
            })}
            <button
              type="button"
              className={btnSecondary}
              onClick={() => set("headers", [...settings.headers, { id: uid(), key: "", value: "", enabled: true }])}
            >
              添加请求头
            </button>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium">超参数</h3>
            <label className="block text-xs text-[#6d665c]">
              模型名 model
              <input
                className={`${inputClass} mt-1`}
                value={settings.model}
                onChange={(event) => set("model", event.target.value)}
                placeholder="ds41-flash"
                spellCheck={false}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={settings.enableThinking}
                onChange={(event) => set("enableThinking", event.target.checked)}
              />
              enable_thinking
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-[#6d665c]">
                temperature
                <input
                  className={`${inputClass} mt-1`}
                  value={settings.temperature}
                  inputMode="decimal"
                  placeholder="留空则不传"
                  onChange={(event) => set("temperature", event.target.value)}
                />
              </label>
              <label className="block text-xs text-[#6d665c]">
                top_p
                <input
                  className={`${inputClass} mt-1`}
                  value={settings.topP}
                  inputMode="decimal"
                  placeholder="留空则不传"
                  onChange={(event) => set("topP", event.target.value)}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={settings.stream} onChange={(event) => set("stream", event.target.checked)} />
                流式输出
              </label>
              <label className="block text-xs text-[#6d665c]">
                stream 传值
                <select
                  className={`${inputClass} mt-1`}
                  value={settings.streamKind}
                  onChange={(event) => set("streamKind", event.target.value === "boolean" ? "boolean" : "string")}
                >
                  <option value="string">字符串 True / False</option>
                  <option value="boolean">布尔 true / false</option>
                </select>
              </label>
            </div>
            <p className="text-xs text-[#6d665c]">请求体里的 stream 为 {JSON.stringify(streamBodyValue(settings))}。</p>
            <label className="block text-xs text-[#6d665c]">
              chat_template_kwargs
              <textarea
                className={`${textareaClass} mt-1 min-h-24 font-mono text-[13px]`}
                value={settings.chatTemplateKwargs}
                spellCheck={false}
                placeholder={'{\n  "thinking": false,\n  "reasoning_effort": "high"\n}'}
                onChange={(event) => set("chatTemplateKwargs", event.target.value)}
              />
            </label>
            <div className="grid grid-cols-[1fr_1.2fr] gap-2">
              <label className="block text-xs text-[#6d665c]">
                生成长度
                <input
                  className={`${inputClass} mt-1`}
                  value={settings.maxTokens}
                  inputMode="numeric"
                  placeholder="留空则不传"
                  onChange={(event) => set("maxTokens", event.target.value)}
                />
              </label>
              <label className="block text-xs text-[#6d665c]">
                字段名
                <select
                  className={`${inputClass} mt-1`}
                  value={settings.maxTokensField}
                  onChange={(event) => set("maxTokensField", event.target.value === "max_completion_tokens" ? "max_completion_tokens" : "max_tokens")}
                >
                  <option value="max_tokens">max_tokens</option>
                  <option value="max_completion_tokens">max_completion_tokens</option>
                </select>
              </label>
            </div>
            <label className="block text-xs text-[#6d665c]">
              额外请求体 JSON
              <textarea
                className={`${textareaClass} mt-1 min-h-24 font-mono text-[13px]`}
                value={settings.extrasJson}
                spellCheck={false}
                placeholder={'{\n  "top_k": 20\n}'}
                onChange={(event) => set("extrasJson", event.target.value)}
              />
            </label>
            <p className="text-xs text-[#6d665c]">
              {extrasHint ||
                "会合并进请求体，可覆盖 temperature 等参数，但不能改 model、messages、stream、enable_thinking、chat_template_kwargs。"}
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium">将发送的请求体</h3>
            <p className="text-xs leading-5 text-[#6d665c]">
              messages 用当前的系统提示词和用户提示词生成。系统提示词为空时不传 system。用户问只在批量列表里展示，不会单独发给模型。
            </p>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md border border-[#e4d9c8] bg-white p-2 font-mono text-[12px] leading-5">
              {bodyPreview}
            </pre>
          </section>

        </div>
      </div>
    </div>
  );
}
