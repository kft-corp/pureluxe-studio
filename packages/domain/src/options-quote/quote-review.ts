import { findClientHealth } from "@pureluxe/db";
import { advisorCancelText, mcpMessages, mcpRateSourceLabel } from "@pureluxe/shared";

import type { TeamClientBrief } from "../access/team-desk";
import type { TripDetail } from "../trip/trip-detail";

import { loadOptionsQuoteDocument } from "./options-quote";
import { listQuoteLines, type QuoteLine } from "./options-quote-lines";

export type TeamQuoteReviewRoom = {
  hotel: string | null;
  room: string;
  meal: string | null;
  sell_amount: number | null;
  currency: string | null;
  rate_source_label: string;
  cancellation: string | null;
  payment: string | null;
  inclusions: string[];
};

export type TeamQuoteReview = {
  title: string | null;
  notes: string | null;
  document_status: string | null;
  has_file: boolean;
  lines: QuoteLine[];
  rooms: TeamQuoteReviewRoom[];
  review_flags: string[];
  /** Advisor-facing PDF guidance. Passport and hotel-share stay out of review_flags. */
  client_pdf_notes: string[];
};

function clientSellAmount(amount: number | null, currency: string | null): number | null {
  if (amount == null || !Number.isFinite(amount)) return amount;
  const code = currency?.trim().toUpperCase() ?? "";
  if (code === "JPY" || code === "KRW" || code === "VND") return Math.round(amount);
  return amount;
}

function textHas(haystack: string, needle: string | null | undefined): boolean {
  const value = needle?.trim().toLowerCase();
  if (!value) return true;
  return haystack.includes(value);
}

function rawText(raw: Record<string, unknown> | null, key: string): string {
  const value = raw?.[key];
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.filter((item): item is string => typeof item === "string").join(" ");
}

/** Advisor-only: family, min-stay, or book-ahead offers need a hotel check. */
function offerNeedsHotelCheck(
  raw: Record<string, unknown> | null,
  rateNote: string | null,
): boolean {
  const blob = [
    rateNote ?? "",
    rawText(raw, "rate_terms"),
    rawText(raw, "rate_plan_description"),
    rawText(raw, "room_description"),
    rawText(raw, "rate_notes"),
    rawText(raw, "benefits"),
  ].join(" ");
  return /\b(?:family moments|min(?:imum)? stay|book(?:ing)? at least|advance purchase)\b/i.test(
    blob,
  );
}

type PartyHealthNote = {
  diets: string[];
  mobility: string | null;
  shareWithHotels: boolean;
};

async function partyHealthNotes(
  detail: TripDetail,
  brief: TeamClientBrief | null,
): Promise<PartyHealthNote[]> {
  const clientIds = [
    ...new Set(
      (detail.travellers.length > 0
        ? detail.travellers.map((person) => person.client_id)
        : detail.client
          ? [detail.client.id]
          : []
      ).filter(Boolean),
    ),
  ];
  if (clientIds.length === 0 && brief?.health) {
    return [
      {
        diets: brief.health.dietary_restrictions ?? [],
        mobility: brief.health.mobility_notes,
        shareWithHotels: false,
      },
    ];
  }
  const rows = await Promise.all(clientIds.map((clientId) => findClientHealth(clientId)));
  return rows.flatMap((health) => {
    if (!health) return [];
    return [
      {
        diets: health.dietary_restrictions?.filter((item) => item.trim()) ?? [],
        mobility: health.mobility_notes?.trim() || null,
        shareWithHotels: Boolean(health.share_with_hotels),
      },
    ];
  });
}

/** Saved cancel facts of a quote room, for wording them as of today. */
export function savedCancelFacts(
  row: Pick<TripDetail["rates"]["candidates"][number], "cancellation_policy" | "extracted_raw">,
) {
  const raw = row.extracted_raw;
  return {
    summary: row.cancellation_policy,
    deadline: typeof raw?.cancel_deadline === "string" ? raw.cancel_deadline : null,
    refundable: typeof raw?.refundable === "boolean" ? raw.refundable : null,
  };
}

/** Printable quote review for the team connector after a PDF is ready. */
export async function buildTeamQuoteReview(
  detail: TripDetail,
  brief: TeamClientBrief | null,
): Promise<TeamQuoteReview> {
  const document = await loadOptionsQuoteDocument(detail);
  const lines = listQuoteLines(document);
  const lineText = lines.map((row) => row.text).join(" ").toLowerCase();
  const rooms = detail.rates.candidates.map((row) => ({
    hotel: row.property_name,
    room: row.title,
    meal: row.subtitle,
    sell_amount: clientSellAmount(row.sell_amount, row.currency),
    currency: row.currency,
    rate_source_label: mcpRateSourceLabel(row.rate_source_code),
    cancellation: advisorCancelText(savedCancelFacts(row)),
    payment: row.payment_policy,
    inclusions: row.inclusions,
  }));
  const flags: string[] = [];
  const title = detail.options_quote.title?.trim() || document.title?.trim() || null;
  const notes = detail.options_quote.notes?.trim() || null;
  if (!detail.options_quote.title?.trim()) flags.push(mcpMessages.quoteReview.missingTitle);
  if (!notes) flags.push(mcpMessages.quoteReview.missingNote);
  const status = detail.options_quote.document?.status ?? null;
  const hasFile = detail.options_quote.document?.has_file ?? false;
  if (rooms.length > 0 && (status !== "ready" || !hasFile)) {
    flags.push(mcpMessages.quoteReview.stalePdf);
  }
  if (rooms.some((room) => room.sell_amount == null)) {
    flags.push(mcpMessages.quoteReview.missingSell);
  }
  if (rooms.some((room) => !room.cancellation?.trim())) {
    flags.push(mcpMessages.quoteReview.missingCancel);
  }
  const pricedLegs = new Set(
    detail.rates.candidates
      .filter((row) => row.sell_amount != null && row.leg_id)
      .map((row) => row.leg_id as string),
  );
  if (
    detail.stays.some(
      (stay) =>
        Boolean(stay.city.trim() || stay.check_in || stay.check_out) &&
        !pricedLegs.has(stay.leg_id),
    )
  ) {
    flags.push(mcpMessages.quoteReview.pendingStay);
  }

  const health = await partyHealthNotes(detail, brief);
  const sharedDiets = health.flatMap((row) => (row.shareWithHotels ? row.diets : []));
  const sharedMobility = health.flatMap((row) =>
    row.shareWithHotels && row.mobility ? [row.mobility] : [],
  );
  if (sharedDiets.some((diet) => !textHas(lineText, diet))) {
    flags.push(mcpMessages.quoteReview.dietNotOnQuote);
  }
  if (sharedMobility.some((note) => !textHas(lineText, note))) {
    flags.push(mcpMessages.quoteReview.mobilityNotOnQuote);
  }
  if (detail.rates.candidates.some((row) => offerNeedsHotelCheck(row.extracted_raw, row.rate_note))) {
    flags.push(mcpMessages.quoteReview.offerNeedsHotelCheck);
  }

  const clientPdfNotes =
    health.some((row) => row.diets.length > 0 || row.mobility)
      ? [mcpMessages.quoteReview.dietMayAppearOnPdf]
      : [];

  return {
    title,
    notes,
    document_status: status,
    has_file: hasFile,
    lines,
    rooms,
    review_flags: flags,
    client_pdf_notes: clientPdfNotes,
  };
}
