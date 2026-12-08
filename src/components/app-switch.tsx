"use client";

import Link from "next/link";

export function AppSwitch({ current }: { current: "review" | "prompt" }) {
  return (
    <nav aria-label="页面" className="flex items-center gap-1">
      <SwitchLink href="/" label="机评对照" active={current === "review"} />
      <SwitchLink href="/prompt/" label="提示词测试" active={current === "prompt"} />
    </nav>
  );
}

function SwitchLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "rounded-md bg-[#1e3a5f] px-2 py-1 text-xs font-medium text-white"
          : "rounded-md px-2 py-1 text-xs font-medium text-[#1e3a5f] hover:bg-[#e7f3f1]"
      }
    >
      {label}
    </Link>
  );
}
