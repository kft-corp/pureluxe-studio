import { findClientHealth } from "@pureluxe/db";
import { mcpMessages } from "@pureluxe/shared";

import { expandClientWording, toClientLine } from "./client-wording";
import type { OptionsQuoteDocument } from "./options-quote-document";
import { quoteLineBlocked } from "./options-quote-lines";
import type { TripDetail } from "../trip/trip-detail";

export type QuotePdfHealthNote = {
  diets: string[];
  mobility: string | null;
  shareWithHotels: boolean;
};

/** True until the first options PDF file exists. Later clears stay empty. */
export function isFirstQuotePdf(detail: TripDetail): boolean {
  return !detail.options_quote.document?.has_file;
}

/** Saved title for the first PDF when the advisor has not set one. */
export function firstQuoteTitle(detail: TripDetail): string | null {
  if (detail.options_quote.title?.trim()) return null;
  return detail.trip.title?.trim() || mcpMessages.quotePdf.defaultTitle;
}

/** Party diet and mobility used on the first client note. */
export async function loadQuotePdfHealth(detail: TripDetail): Promise<QuotePdfHealthNote[]> {
  const clientIds = [
    ...new Set(
      (detail.travellers.length > 0
        ? detail.travellers.map((person) => person.client_id)
        : detail.client
          ? [detail.client.id]
          : []
      ).filter((id): id is string => Boolean(id?.trim())),
    ),
  ];
  if (clientIds.length === 0) return [];
  const rows = await Promise.all(
    clientIds.map(async (clientId) => {
      try {
        return await findClientHealth(clientId);
      } catch {
        return null;
      }
    }),
  );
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

function shareableDiets(health: QuotePdfHealthNote[]): string[] {
  return [...new Set(health.flatMap((row) => (row.shareWithHotels ? row.diets : [])))];
}

function shareableMobility(health: QuotePdfHealthNote[]): string[] {
  return [
    ...new Set(
      health.flatMap((row) => (row.shareWithHotels && row.mobility ? [row.mobility] : [])),
    ),
  ];
}

function clientFact(text: string | null | undefined): string {
  const raw = text?.trim() ?? "";
  if (!raw) return "";
  const next = toClientLine(raw);
  if (!next || quoteLineBlocked(next)) return "";
  return next;
}

function sentence(text: string): string {
  const clean = text.trim();
  if (!clean) return "";
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

function guestName(detail: TripDetail): string {
  const client = detail.client?.display_name?.trim();
  if (client) return client;
  return detail.travellers
    .map((person) => person.display_name.trim())
    .filter(Boolean)
    .join(", ");
}

function hasTravelDates(detail: TripDetail): boolean {
  if (detail.trip.starts_on?.trim() || detail.trip.ends_on?.trim()) return true;
  return detail.stays.some((stay) => Boolean(stay.check_in?.trim() || stay.check_out?.trim()));
}

/**
 * Client note from stored trip facts. Does not invent sell, markup, pending
 * stay pricing, offer hotel checks, passport, or visa.
 */
export function firstQuoteNote(
  detail: TripDetail,
  document: OptionsQuoteDocument,
  health: QuotePdfHealthNote[],
): string | null {
  if (detail.options_quote.notes?.trim()) return null;
  const parts: string[] = [];
  const name = guestName(detail);
  parts.push(name ? mcpMessages.quotePdf.greeting(name) : mcpMessages.quotePdf.greetingGeneric);
  parts.push(
    hasTravelDates(detail) && document.dates.trim()
      ? mcpMessages.quotePdf.intro(document.dates.trim())
      : mcpMessages.quotePdf.introGeneric,
  );
  for (const stay of document.stays) {
    const city = stay.city.trim();
    for (const hotel of stay.hotels) {
      const hotelName = hotel.name.trim();
      if (!hotelName) continue;
      for (const room of hotel.rooms) {
        const roomName = room.name.trim();
        if (!roomName) continue;
        parts.push(sentence(mcpMessages.quotePdf.stayLine(city, hotelName, roomName)));
        const meal = clientFact(room.detail);
        if (meal) parts.push(sentence(mcpMessages.quotePdf.mealLine(meal)));
        const cancel = clientFact(room.terms ?? room.cancellation);
        if (cancel) parts.push(sentence(mcpMessages.quotePdf.cancelLine(cancel)));
      }
    }
  }
  const diets = shareableDiets(health);
  if (diets.length > 0) {
    parts.push(sentence(mcpMessages.quotePdf.dietLine(diets.join(", "))));
  }
  const mobility = shareableMobility(health);
  if (mobility.length > 0) {
    parts.push(sentence(mcpMessages.quotePdf.mobilityLine(mobility.join("; "))));
  }
  parts.push(mcpMessages.quotePdf.close);
  const note = parts
    .filter((part) => part.trim() && !quoteLineBlocked(part))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
  if (!note) return mcpMessages.quotePdf.close;
  return note;
}

function pushWording(
  edits: { id: string; text: string }[],
  existing: Record<string, string>,
  id: string,
  text: string | null | undefined,
) {
  if (Object.prototype.hasOwnProperty.call(existing, id)) return;
  const raw = text?.trim() ?? "";
  if (!raw) return;
  const next = expandClientWording(raw);
  if (!next || next === raw || quoteLineBlocked(next)) return;
  edits.push({ id, text: next });
}

/** First-PDF client wording for lines the advisor has not already rewritten. */
export function firstQuoteWordingEdits(
  document: OptionsQuoteDocument,
  existing: Record<string, string>,
): { id: string; text: string }[] {
  const edits: { id: string; text: string }[] = [];
  pushWording(edits, existing, "notice", document.notice);
  document.stays.forEach((stay, stayIndex) => {
    stay.hotels.forEach((hotel, hotelIndex) => {
      const hotelId = `stay:${stayIndex}:hotel:${hotelIndex}`;
      hotel.arrival.forEach((item, index) =>
        pushWording(edits, existing, `${hotelId}:arrival:${index}`, item),
      );
      hotel.transfers.forEach((item, index) =>
        pushWording(edits, existing, `${hotelId}:transfer:${index}`, item),
      );
      hotel.shared.forEach((item, index) =>
        pushWording(edits, existing, `${hotelId}:shared:${index}`, item),
      );
      for (const room of hotel.rooms) {
        pushWording(edits, existing, `room:${room.id}:detail`, room.detail);
        room.inclusions.forEach((item, index) =>
          pushWording(edits, existing, `room:${room.id}:inclusion:${index}`, item),
        );
        room.extras.forEach((item, index) =>
          pushWording(edits, existing, `room:${room.id}:extra:${index}`, item),
        );
        const term =
          room.terms?.trim() ||
          [room.cancellation, room.payment].filter(Boolean).join(" ");
        pushWording(edits, existing, `room:${room.id}:terms`, term);
      }
    });
  });
  return edits;
}
