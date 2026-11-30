import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

type SettingsRowProps = {
  label: string;
  help?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
};

/** Label + help on the left, control on the right — for availability toggles/selects. */
export function SettingsRow({
  label,
  help,
  htmlFor,
  children,
  className,
}: SettingsRowProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
        className,
      )}
    >
      <div className="min-w-0 sm:pr-4">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
            {label}
          </label>
        ) : (
          <p className="text-sm font-medium text-ink">{label}</p>
        )}
        {help ? (
          <p className="mt-0.5 text-xs text-ink-muted">{help}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center sm:justify-end">{children}</div>
    </div>
  );
}
