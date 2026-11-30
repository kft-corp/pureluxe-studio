"use client";

import { useEffect, useState } from "react";
import { LuChevronDown } from "react-icons/lu";

import { studioFocusRing } from "@/components/ui";
import type { ShellNavItem } from "@/config/navigation";
import { cn } from "@/lib/utils/cn";

import { SidebarNavLink, isNavItemActive } from "./sidebar-nav-link";

type SidebarNavFolderProps = {
  item: ShellNavItem;
  childItems: ShellNavItem[];
  pathname: string;
  compact: boolean;
  onNavigate: () => void;
};

/** Expandable sidebar parent (e.g. Inventory → Data sync / Hotels / Rates). */
export function SidebarNavFolder({
  item,
  childItems,
  pathname,
  compact,
  onNavigate,
}: SidebarNavFolderProps) {
  const liveChildren = childItems.filter((child) => child.status === "live");
  const childActive = liveChildren.some((child) =>
    isNavItemActive(pathname, child.href),
  );
  const [open, setOpen] = useState(childActive);
  const Icon = item.icon;

  useEffect(() => {
    if (childActive) setOpen(true);
  }, [childActive]);

  if (liveChildren.length === 0) {
    return (
      <SidebarNavLink
        item={item}
        active={isNavItemActive(pathname, item.href)}
        compact={compact}
        onNavigate={onNavigate}
      />
    );
  }

  if (compact) {
    // Icon rail: jump to first child (or parent href); tooltip shows folder name.
    const target = liveChildren[0] ?? item;
    return (
      <SidebarNavLink
        item={{ ...item, href: target.href, label: item.label }}
        active={childActive}
        compact
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className={cn(
          "group relative flex min-h-10 w-full items-center gap-3 rounded-md px-2.5 text-sm tracking-[0.01em] transition-colors duration-150",
          studioFocusRing,
          childActive
            ? "font-semibold text-nav-ink-strong"
            : "font-medium text-nav-ink hover:text-nav-ink-strong",
        )}
      >
        <Icon
          className={cn(
            "h-4 w-4 shrink-0 transition-colors duration-150",
            childActive
              ? "text-accent-strong"
              : "text-nav-icon group-hover:text-nav-ink-strong",
          )}
          strokeWidth={1.5}
          aria-hidden
        />
        <span className="studio-nav-reveal min-w-0 flex-1 truncate text-left">
          {item.label}
        </span>
        <LuChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-nav-muted transition-transform duration-150",
            open && "rotate-180",
          )}
          strokeWidth={1.5}
          aria-hidden
        />
      </button>

      {open ? (
        <ul className="mt-1 space-y-1 border-l border-nav-line/50 ml-4 pl-2">
          {liveChildren.map((child) => (
            <li key={child.id}>
              <SidebarNavLink
                item={child}
                active={isNavItemActive(pathname, child.href)}
                compact={false}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
