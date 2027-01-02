"use client";

import { useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils/cn";

import { studioFocusRing } from "./studio-control";

export type PillTabItem<T extends string> = {
  id: T;
  label: string;
  disabled?: boolean;
};

type PillTabsProps<T extends string> = {
  items: readonly PillTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  /** Prefix for tab ids. Pair with a panel `aria-labelledby`. */
  idPrefix?: string;
};

/** Horizontal pill tab list — used for page sections and role pickers. */
export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  idPrefix,
}: PillTabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") {
      return;
    }
    const enabled = items.filter((item) => !item.disabled);
    if (enabled.length === 0) return;
    const current = enabled.findIndex((item) => item.id === value);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? enabled.length - 1
          : event.key === "ArrowRight"
            ? (current + 1) % enabled.length
            : (current - 1 + enabled.length) % enabled.length;
    const next = enabled[nextIndex];
    if (!next) return;
    event.preventDefault();
    onChange(next.id);
    const tab = listRef.current?.querySelector<HTMLButtonElement>(`[data-tab-id="${next.id}"]`);
    tab?.focus();
  }

  return (
    <div
      className={cn(
        "relative min-w-0",
        /* Soft edge fades hint that the strip scrolls on narrow screens */
        "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-4 before:rounded-l-xl before:bg-linear-to-r before:from-surface before:to-transparent",
        "after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:z-10 after:w-4 after:rounded-r-xl after:bg-linear-to-l after:from-surface after:to-transparent",
        className,
      )}
    >
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={moveTab}
        className="flex gap-1 overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-surface p-1 scroll-smooth scroll-px-1 scrollbar-none [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item) => {
          const isActive = item.id === value;
          const isDisabled = Boolean(item.disabled);
          const tabId = idPrefix ? `${idPrefix}-${item.id}` : undefined;
          const panelId = idPrefix ? `${idPrefix}-panel` : undefined;

          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={tabId}
              data-tab-id={item.id}
              aria-selected={isActive}
              aria-controls={isActive ? panelId : undefined}
              aria-disabled={isDisabled}
              disabled={isDisabled}
              tabIndex={isActive ? 0 : -1}
              title={isDisabled ? "Coming soon" : undefined}
              onClick={() => {
                if (!isDisabled) onChange(item.id);
              }}
              className={cn(
                "relative inline-flex min-h-9 shrink-0 items-center rounded-lg px-3 text-sm font-medium ring-1 transition-colors sm:px-4",
                studioFocusRing,
                isDisabled &&
                  "cursor-not-allowed text-ink-faint ring-transparent",
                !isDisabled &&
                  isActive &&
                  "bg-surface-raised text-ink shadow-sm ring-border/80 after:absolute after:inset-x-3 after:bottom-0.5 after:h-0.5 after:rounded-full after:bg-accent",
                !isDisabled &&
                  !isActive &&
                  "text-ink-muted ring-transparent hover:bg-surface-raised/60 hover:text-ink",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
