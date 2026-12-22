import type { RateSourceCode } from "../types";
import type { RawRateInput } from "../results";

export type ParseOfflineQuoteInput = {
  paste_text: string;
  check_in: string;
  check_out: string;
  currency?: string;
  property_id?: string | null;
  property_name?: string | null;
  rate_source_code?: RateSourceCode;
};

export type ParseOfflineQuoteResult = {
  status: "ok" | "partial" | "empty";
  /** Ready for normalizeRate when status is ok or partial. */
  fields: RawRateInput | null;
  warnings: string[];
};

const MONEY_RE =
  /(?:USD|EUR|GBP|CHF|AED|\$|€|£)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{2})?|[0-9]+(?:\.[0-9]{2})?)/i;
const BARE_MONEY_RE =
  /(?:total|rate|cost|price|amount)[:\s]+([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{2})?)/i;
const BOARD_RE =
  /\b(BB|HB|FB|AI|RO|bed\s*&\s*breakfast|half\s*board|full\s*board|all\s*inclusive|room\s*only)\b/i;
const TAX_RE =
  /\b(?:tax|gst|vat)\b[^%\n]{0,16}(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:tax|gst|vat)\b/i;
const ROOM_RE =
  /(?:^|\n)\s*(?:room|villa|suite|category)\s*[:\-]\s*([^\n]+)/i;
const CANCEL_LINE_RE = /[^\n]*\bcancel[^\n]*/i;
const DEADLINE_RE = /\b(20\d{2}-\d{2}-\d{2})\b/;
const PAYMENT_LINE_RE =
  /[^\n]*(?:deposit|prepay|pay at(?: the)? hotel|card guarantee|credit card|pay now)[^\n]*/i;
const INCLUDES_RE =
  /(?:includes?|including|inclusions?)\s*[:\-]?\s*([^\n]+)/i;
const TAX_INCLUDED_RE = /\b(?:tax(?:es)? included|incl(?:usive)? of tax(?:es)?)\b/i;
const TAX_EXTRA_RE = /\b(?:plus|excluding|excl\.?)\s+tax(?:es)?\b/i;

function parseAmount(text: string): number | null {
  const match = text.match(MONEY_RE) ?? text.match(BARE_MONEY_RE);
  if (!match?.[1]) return null;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) ? value : null;
}

function parseBoard(text: string): string | null {
  const match = text.match(BOARD_RE);
  return match?.[1]?.trim() ?? null;
}

function detectCurrency(text: string, fallback: string): string {
  const upper = text.toUpperCase();
  for (const code of ["USD", "EUR", "GBP", "CHF", "AED"] as const) {
    if (upper.includes(code)) return code;
  }
  if (text.includes("$")) return "USD";
  if (text.includes("€")) return "EUR";
  if (text.includes("£")) return "GBP";
  return fallback;
}

/**
 * Heuristic paste → structured fields (no LLM yet).
 * Advisors can still edit before normalize / attach.
 */
export function parseOfflineQuote(
  input: ParseOfflineQuoteInput,
): ParseOfflineQuoteResult {
  const text = input.paste_text.trim();
  if (!text) {
    return { status: "empty", fields: null, warnings: ["Paste text is empty."] };
  }

  const warnings: string[] = [];
  const cost = parseAmount(text);
  if (cost == null) {
    warnings.push("Could not find a clear amount in the paste.");
  }

  const board = parseBoard(text);
  if (!board) {
    warnings.push("Board basis not detected.");
  }

  const currency = detectCurrency(text, input.currency ?? "USD");
  const taxMatch = text.match(TAX_RE);
  const taxRaw = taxMatch?.[1] ?? taxMatch?.[2];
  const taxPercentage = taxRaw == null ? null : Number(taxRaw);
  const tax =
    taxPercentage != null && Number.isFinite(taxPercentage) && taxPercentage >= 0
      ? taxPercentage
      : null;
  const roomName = text.match(ROOM_RE)?.[1]?.trim() || null;
  const cancellation = text.match(CANCEL_LINE_RE)?.[0]?.trim() || null;
  const cancelDeadline = cancellation?.match(DEADLINE_RE)?.[1] ?? null;
  const payment = text.match(PAYMENT_LINE_RE)?.[0]?.trim() || null;
  const inclusions = (text.match(INCLUDES_RE)?.[1] ?? "")
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const taxInclusive = TAX_INCLUDED_RE.test(text)
    ? true
    : TAX_EXTRA_RE.test(text)
      ? false
      : null;

  if (cost == null) {
    return { status: "empty", fields: null, warnings };
  }

  const fields: RawRateInput = {
    property_id: input.property_id ?? null,
    property_name: input.property_name ?? null,
    room_name: roomName,
    board,
    check_in: input.check_in,
    check_out: input.check_out,
    currency,
    cost_internal: cost,
    rate_source_code: input.rate_source_code ?? "offline_manual",
    inclusions,
    cancellation_summary: cancellation,
    payment_summary: payment,
    availability_status: "on_request",
    raw: {
      paste_text: text,
      benefits: inclusions,
      cancel_deadline: cancelDeadline,
      tax_inclusive: taxInclusive,
      taxes_included: taxInclusive,
      rate_terms: payment,
      ...(tax != null ? { tax_percentage: tax } : {}),
    },
  };

  return {
    status: warnings.length > 0 ? "partial" : "ok",
    fields,
    warnings,
  };
}
