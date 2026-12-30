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

type CancelRule = NonNullable<ReturnType<typeof readContractPolicies>["cancellation"]>[number];

const SEASON_PREFIX = /^(peak|high|low|shoulder|festive|other)\s*:/i;

function ruleSeason(rule: CancelRule): string | null {
  const season = rule.season?.trim() || rule.text.trim().match(SEASON_PREFIX)?.[1];
  return season ? season.toLowerCase() : null;
}

/**
 * Cancel rules for the seasons this stay is priced in. Rules with no season always
 * apply. Every rule is kept when none names one of the stay's seasons.
 */
function cancelRulesForStay(policies: unknown, seasons: string[]): CancelRule[] {
  const rules = readContractPolicies(policies).cancellation ?? [];
  const wanted = new Set(seasons.map((season) => season.trim().toLowerCase()));
  const forStay = rules.filter((rule) => {
    const season = ruleSeason(rule);
    return season == null || wanted.has(season);
  });
  return forStay.length > 0 ? forStay : rules;
}

/** Client-facing cancel text for this stay only, not for every season in the contract. */
export function cancellationSummaryForStay(
  policies: unknown,
  seasons: string[],
): string | null {
  const lines = cancellationLinesFromPoliciesV2({
    schema_version: 2,
    cancellation: cancelRulesForStay(policies, seasons),
  });
  return lines.length > 0 ? lines.join(" ") : null;
}

/**
 * Day free cancellation ends for this stay: the longest cancel_days rule that applies.
 * Null when no rule applies, or when the stay's season is not in the contract and the
 * seasons differ.
 */
export function contractCancelDeadline(
  policies: unknown,
  checkIn: string,
  seasons: string[] = [],
): string | null {
  const rules = cancelRulesForStay(policies, seasons).filter(
    (rule) => typeof rule.cancel_days === "number",
  );
  if (rules.length === 0) return null;
  const wanted = new Set(seasons.map((season) => season.trim().toLowerCase()));
  const unknownSeasons = new Set(
    rules.map(ruleSeason).filter((season) => season != null && !wanted.has(season)),
  );
  if (unknownSeasons.size > 1 && new Set(rules.map((rule) => rule.cancel_days)).size > 1) {
    return null;
  }
  return isoDateMinusDays(checkIn, Math.max(...rules.map((rule) => rule.cancel_days!)));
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
