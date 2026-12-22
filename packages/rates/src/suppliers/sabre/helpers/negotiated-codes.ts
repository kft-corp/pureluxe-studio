import type { NegotiatedRateCode } from "@pureluxe/db";

/** Sabre GetHotelAvail / GetHotelDetails allow at most 8 RatePlanCode items. */
export const SABRE_MAX_RATE_PLAN_CODES = 8;

/**
 * Active Sabre negotiated / consortia rate-plan codes for RatePlanCandidates.
 * Never invents codes — only trims DB rows.
 */
export function sabreRatePlanCodesFromRows(
  rows: NegotiatedRateCode[] | null | undefined,
): string[] {
  if (!rows || rows.length === 0) return [];

  const seen = new Set<string>();
  const codes: string[] = [];

  for (const row of rows) {
    const supplier = (row.supplier_key ?? "").trim().toLowerCase();
    if (supplier && supplier !== "sabre") continue;

    const code = (row.code ?? "").trim();
    if (!code) continue;

    const key = code.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    codes.push(code);
  }

  return codes;
}

/** Split negotiated codes into Sabre-legal RatePlanCandidate batches. */
export function sabreRatePlanCodeChunks(codes: string[]): string[][] {
  if (codes.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < codes.length; i += SABRE_MAX_RATE_PLAN_CODES) {
    chunks.push(codes.slice(i, i + SABRE_MAX_RATE_PLAN_CODES));
  }
  return chunks;
}

/** True when a returned rate_plan_code matches a requested negotiated code. */
export function ratePlanMatchesRequested(
  ratePlanCode: string | null | undefined,
  requested: string[],
): boolean {
  if (!ratePlanCode?.trim() || requested.length === 0) return false;
  const needle = ratePlanCode.trim().toUpperCase();
  return requested.some((code) => code.trim().toUpperCase() === needle);
}

/** Programme label for a returned plan code. Never returns the access code. */
export function sabreProgrammeLabelFromRows(
  ratePlanCode: string | null | undefined,
  rows: NegotiatedRateCode[] | null | undefined,
): string | null {
  if (!ratePlanCode?.trim() || !rows || rows.length === 0) return null;
  const needle = ratePlanCode.trim().toUpperCase();
  for (const row of rows) {
    const supplier = (row.supplier_key ?? "").trim().toLowerCase();
    if (supplier && supplier !== "sabre") continue;
    const code = (row.code ?? "").trim();
    const label = (row.label ?? "").trim();
    if (!code || !label) continue;
    if (code.toUpperCase() === needle) return label;
  }
  return null;
}

/** True when the plan code is a configured access code and must stay off MCP. */
export function sabreRatePlanCodeIsAccessCode(
  ratePlanCode: string | null | undefined,
  rows: NegotiatedRateCode[] | null | undefined,
): boolean {
  return sabreProgrammeLabelFromRows(ratePlanCode, rows) != null;
}
