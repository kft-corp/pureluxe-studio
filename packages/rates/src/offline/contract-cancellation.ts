import {
  cancellationLinesFromPoliciesV2,
  isPoliciesV2,
  readContractPolicies,
} from "./contract-policies-v2";

/** Payment lines already stored on a contract. Null when the contract has none. */
export function paymentSummaryFromPolicies(
  policies: { payment_rules?: unknown[] } | null | undefined,
): string | null {
  const lines = (readContractPolicies(policies).payment ?? [])
    .map((rule) => rule.text.trim())
    .filter((text) => text.length > 0 && !/\bcancel/i.test(text));
  return lines.length > 0 ? lines.join(" ") : null;
}

/**
 * Cancel lines already stored on a contract's policies.
 * Prefers schema_version 2 (R3); legacy payment_rules still work until clean-up.
 * Prepay text is left out. Nothing here is invented.
 */
export function cancellationLinesFromPolicies(
  policies: { payment_rules?: unknown[]; schema_version?: number } | null | undefined,
): string[] {
  if (isPoliciesV2(policies)) {
    return cancellationLinesFromPoliciesV2(policies);
  }
  const rules = Array.isArray(policies?.payment_rules) ? policies.payment_rules : [];
  const lines: string[] = [];
  for (const rule of rules) {
    const line = cancellationLine(rule);
    if (line) lines.push(line);
  }
  return lines;
}

/** One paragraph for a rate card and the saved line item. Null when no cancel rule is stored. */
export function cancellationSummaryFromPolicies(
  policies: { payment_rules?: unknown[] } | null | undefined,
): string | null {
  const lines = cancellationLinesFromPolicies(policies);
  return lines.length > 0 ? lines.join(" ") : null;
}

function isoDateMinusDays(isoDate: string, days: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || !Number.isFinite(days) || days < 0) {
    return null;
  }
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/**
 * Cancel deadline from a stored cancel_days rule.
 * Null when the contract has no single cancel_days value.
 */
export function contractCancelDeadline(
  policies: unknown,
  checkIn: string,
): string | null {
  const days = new Set<number>();
  if (isPoliciesV2(policies) || (policies && typeof policies === "object")) {
    for (const rule of readContractPolicies(policies).cancellation ?? []) {
      if (typeof rule.cancel_days === "number") days.add(rule.cancel_days);
    }
  }
  if (days.size === 0 && policies && typeof policies === "object") {
    const rules = Array.isArray((policies as { payment_rules?: unknown[] }).payment_rules)
      ? (policies as { payment_rules: unknown[] }).payment_rules
      : [];
    for (const rule of rules) {
      if (!rule || typeof rule !== "object") continue;
      const cancel = (rule as { cancel_days?: unknown }).cancel_days;
      if (typeof cancel === "number") days.add(cancel);
    }
  }
  if (days.size !== 1) return null;
  return isoDateMinusDays(checkIn, [...days][0]!);
}

function cancellationLine(rule: unknown): string | null {
  if (typeof rule === "string") {
    const text = rule.trim();
    if (!text || !/\bcancel/i.test(text)) return null;
    return text.endsWith(".") ? text : `${text}.`;
  }
  if (!rule || typeof rule !== "object") return null;
  const row = rule as Record<string, unknown>;
  const season = typeof row.season === "string" ? row.season.trim() : "";
  const cancel = typeof row.cancel_days === "number" ? row.cancel_days : null;
  const charge = typeof row.charge_pct === "number" ? row.charge_pct : null;
  if (cancel == null && charge == null) return null;
  const detail =
    cancel != null && charge != null
      ? `cancel within ${cancel} days and the charge is ${charge}%`
      : cancel != null
        ? `cancel within ${cancel} days`
        : `cancellation charge is ${charge}%`;
  if (!season) {
    return `${detail.charAt(0).toUpperCase()}${detail.slice(1)}.`;
  }
  const label = season.charAt(0).toUpperCase() + season.slice(1);
  return `${label}: ${detail}.`;
}
