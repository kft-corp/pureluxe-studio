import { cn } from "@/lib/utils/cn";

/** Compact label / value / optional hint card — used on detail heroes. */
export function SnapshotCard({
  label,
  value,
  hint,
  className,
  wrap = false,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
  /** Show the full value and hint, for a next-step line that must be read in full. */
  wrap?: boolean;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl border border-border/80 bg-surface-subtle px-4 py-3 shadow-[0_4px_16px_rgba(22,26,31,0.03)]",
        className,
      )}
    >
      <p className="studio-type-eyebrow text-ink-subtle">{label}</p>
      <p
        className={cn(
          "studio-type-label mt-1 wrap-break-word text-ink",
          wrap ? null : "line-clamp-2",
        )}
        title={value}
      >
        {value}
      </p>
      {hint ? (
        <p
          className={cn(
            "studio-type-meta mt-0.5 wrap-break-word text-ink-muted",
            wrap ? null : "line-clamp-2",
          )}
          title={hint}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
