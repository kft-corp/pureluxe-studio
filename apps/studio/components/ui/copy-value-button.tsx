"use client";

import { useEffect, useState } from "react";
import { LuCheck, LuCopy } from "react-icons/lu";
import { commonMessages } from "@pureluxe/shared";

import { showWarningToast } from "@/lib/feedback/toast";
import { cn } from "@/lib/utils/cn";

import { studioFocusRing } from "./studio-control";

type CopyValueButtonProps = {
  value: string;
  /** Used in aria-label, e.g. field name. */
  label?: string;
  className?: string;
};

/** Quiet icon control for pasting IDs, codes, emails, phones, addresses. */
export function CopyValueButton({
  value,
  label,
  className,
}: CopyValueButtonProps) {
  const [copied, setCopied] = useState(false);
  const trimmed = value.trim();

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!trimmed) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(trimmed);
      setCopied(true);
    } catch {
      showWarningToast(commonMessages.error.copyFailed);
    }
  }

  const aria = copied
    ? commonMessages.ui.copiedAria
    : label
      ? commonMessages.ui.copyAria.replace("{label}", label)
      : commonMessages.ui.copy;

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={aria}
      title={copied ? commonMessages.ui.copied : commonMessages.ui.copy}
      className={cn(
        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-subtle transition-colors",
        "hover:bg-surface-hover hover:text-ink",
        studioFocusRing,
        className,
      )}
    >
      {copied ? (
        <LuCheck className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <LuCopy className="h-3.5 w-3.5" aria-hidden />
      )}
    </button>
  );
}
