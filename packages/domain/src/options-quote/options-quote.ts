import { createHash } from "node:crypto";

import {
  buildTripDocumentPath,
  completeTripDocumentReady,
  createTripDocumentDownloadUrl,
  findTripDocument,
  findTripLineItemById,
  isStayShellLineItem,
  markTripDocumentGenerating,
  updateStayOption,
  uploadTripDocumentPdf,
  upsertTripDocumentDraft,
  type TripDocumentStatus,
} from "@pureluxe/db";
import { AppError, tripMessages } from "@pureluxe/shared";

import { buildOptionsQuotePdf } from "./build-options-quote-pdf";
import {
  isGreenTaxOrSeaplaneLine,
  isPricedOrExtraTransfer,
  rateIncludesExtra,
  toClientLine,
} from "./client-wording";
import { clientQuotePolicies, type ClientQuoteFacts } from "../stays/hotel-contract-facts";
import { gdsClientQuoteFactsFromRaw } from "./gds-quote-facts";
import {
  optionsQuoteFromTrip,
  roomsForOptionsQuote,
  type OptionsQuoteDocument,
  type OptionsQuoteHotel,
} from "./options-quote-document";
import {
  applyQuoteEdits,
  isDeletableQuoteLineId,
  isValidAppendLineId,
  listQuoteLines,
  quoteLineBlocked,
} from "./options-quote-lines";
import { refreshTripAfterRateChange, syncClientPriceFromChoices } from "../pricing/sync-trip-commercials";
import { closeTripRateSearches } from "../rate-helpers/rate-search-store";
import { getTripDetail } from "../trip/get-trip-detail";
import { requireEditableTrip, requireOpenQuoteTrip } from "../access/require-assigned-trip";
import { isQuoteAccepted } from "../access/trip-status";
import { markQuoteStale, reopenSentQuote } from "../stays/stay-side-effects";
import { parseLineEdits, parseQuoteNarrative, type TripDetail } from "../trip/trip-detail";
import { requireAssignedTrip } from "../access/require-assigned-trip";
import {
  firstQuoteNote,
  firstQuoteTitle,
  firstQuoteWordingEdits,
  isFirstQuotePdf,
  loadQuotePdfHealth,
} from "./quote-pdf-defaults";


const OPTIONS_DOC_TYPE = "options" as const;

function emptyFacts(): ClientQuoteFacts {
  return { arrival: [], transfers: [], stay: [], benefits: [], charges: [] };
}

function factsAreEmpty(facts: ClientQuoteFacts): boolean {
  return (
    facts.arrival.length === 0 &&
    facts.transfers.length === 0 &&
    facts.stay.length === 0 &&
    facts.benefits.length === 0 &&
    facts.charges.length === 0
  );
}

async function fillHotelPolicies(document: OptionsQuoteDocument, detail: TripDetail) {
  const cache = new Map<string, ClientQuoteFacts>();
  const byId = new Map(detail.rates.candidates.map((row) => [row.id, row]));
  for (const stay of document.stays) {
    for (const hotel of stay.hotels) {
      const loaded: ClientQuoteFacts[] = [];
      for (const room of hotel.rooms) {
        const snapshot = byId.get(room.id) ?? null;
        let found = emptyFacts();
        if (hotel.propertyId && stay.checkIn && stay.checkOut) {
          const key = [
            hotel.propertyId,
            stay.checkIn,
            stay.checkOut,
            room.contractId ?? "",
            room.season ?? "",
          ].join("|");
          let cached = cache.get(key);
          if (!cached) {
            cached = await clientQuotePolicies({
              propertyId: hotel.propertyId,
              checkIn: stay.checkIn,
              checkOut: stay.checkOut,
              contractId: room.contractId,
              seasons: room.season ? [room.season] : [],
            });
            cache.set(key, cached);
          }
          found = cached;
        }
        // Open / Public GDS: no contract pack — use Sabre shop raw on the saved rate.
        if (factsAreEmpty(found)) {
          found = gdsClientQuoteFactsFromRaw(snapshot?.extracted_raw ?? null, {
            checkIn: stay.checkIn,
            checkOut: stay.checkOut,
          });
        }
        loaded.push(found);
      }
      placeHotelFacts(hotel, loaded);
    }
  }
}

function isFreeOrOnRequestLine(line: string): boolean {
  return (
    /:\s*free\b/i.test(line) ||
    /:\s*(USD|EUR|GBP|JPY)?\s*0(?:\.0+)?\b/i.test(line) ||
    /\b(at no (extra )?charge|no (extra )?charge)\b/i.test(line)
  );
}

function isMaybeChargeableLine(line: string): boolean {
  return /\bmay be chargeable\b/i.test(line);
}

function rewordFreeExtra(line: string): string {
  const label = line.replace(/^not included:\s*/i, "").split(":")[0]?.trim() || line.trim();
  const text = `${label} available at no extra charge`;
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function chargeTopic(line: string): string | null {
  if (/\b(internet|wifi|wi-?\s*fi)\b/i.test(line)) return "internet";
  if (/\bparking\b/i.test(line)) return "parking";
  if (/\bbreakfast\b/i.test(line)) return "breakfast";
  return null;
}

/**
 * Paid extras → "Not included: …".
 * Free / on-request → Good-to-know wording (never "Not included: Cribs: free").
 * May-be-chargeable → plain Good-to-know (dropped when the same topic is already included).
 * Returns null when the line should not appear on the client PDF.
 */
function clientChargeLine(line: string, includedText: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (isFreeOrOnRequestLine(trimmed)) return rewordFreeExtra(trimmed);

  const topic = chargeTopic(trimmed);
  const included = includedText.toLowerCase();
  if (
    isMaybeChargeableLine(trimmed) &&
    topic &&
    ((topic === "internet" && /\b(internet|wifi|wi-?\s*fi)\b/i.test(included)) ||
      (topic === "parking" && /\bparking\b/i.test(included)) ||
      (topic === "breakfast" && /\bbreakfast\b/i.test(included)))
  ) {
    return null;
  }
  if (isMaybeChargeableLine(trimmed)) {
    return /^not included:/i.test(trimmed)
      ? trimmed.replace(/^not included:\s*/i, "")
      : trimmed;
  }
  if (/^not included:/i.test(trimmed)) return trimmed;
  const alreadyInRate =
    /\bincluded\b/i.test(trimmed) ||
    (included.length > 0 && included.includes(trimmed.toLowerCase().slice(0, 24)));
  if (alreadyInRate) return trimmed;
  return `Not included: ${trimmed}`;
}

/** Layered client wording on every policy line (glossary + pass-through). */
function clientLines(lines: string[]): string[] {
  return distinct(lines.map((line) => toClientLine(line)).filter(Boolean));
}

/**
 * Founder #21: green tax / seaplane not already in the rate → Not included on the PDF.
 * Keep included transfer logistics under Getting there with one seaplane phrase.
 */
function splitTransferExtras(
  transfers: string[],
  includedText: string,
): { gettingThere: string[]; notIncluded: string[] } {
  const gettingThere: string[] = [];
  const notIncluded: string[] = [];
  for (const line of transfers) {
    if (!isGreenTaxOrSeaplaneLine(line)) {
      gettingThere.push(line);
      continue;
    }
    const covered = rateIncludesExtra(line, includedText) && !isPricedOrExtraTransfer(line);
    if (covered) {
      gettingThere.push(line);
      continue;
    }
    notIncluded.push(line);
  }
  return { gettingThere, notIncluded };
}

/** Keep a line on the hotel only when every room has that same line. */
function placeHotelFacts(hotel: OptionsQuoteHotel, loaded: ClientQuoteFacts[]) {
  const arrival = clientLines(onEveryRoom(loaded.map((row) => row.arrival)));
  const rawTransfers = clientLines(onEveryRoom(loaded.map((row) => row.transfers)));
  const stay = clientLines(onEveryRoom(loaded.map((row) => row.stay)));
  const benefits = clientLines(onEveryRoom(loaded.map((row) => row.benefits)));
  const rawCharges = clientLines(onEveryRoom(loaded.map((row) => row.charges)));
  const notes = hotel.rooms.map((room) => room.note?.trim() || "");
  const sharedNote = notes.length > 0 && notes.every((note) => note && note === notes[0]) ? notes[0]! : "";
  const sharedIncludedText = hotel.rooms.flatMap((room) => room.inclusions).join(" ");
  const { gettingThere, notIncluded: transferExtras } = splitTransferExtras(
    rawTransfers,
    sharedIncludedText,
  );
  const charges = distinct([...rawCharges, ...transferExtras]);
  const chargeLines = charges
    .map((line) => clientChargeLine(line, sharedIncludedText))
    .filter((line): line is string => Boolean(line));
  hotel.arrival = arrival;
  hotel.transfers = gettingThere;
  hotel.shared = distinct([
    ...stay,
    ...benefits,
    ...chargeLines,
    ...(sharedNote ? [sharedNote] : []),
  ]);
  hotel.rooms.forEach((room, index) => {
    const facts = loaded[index] ?? emptyFacts();
    const note = room.note?.trim() || "";
    const includedText = [...room.inclusions, sharedIncludedText].join(" ");
    const roomArrival = clientLines(facts.arrival);
    const roomTransfers = clientLines(facts.transfers);
    const roomStay = clientLines(facts.stay);
    const roomBenefits = clientLines(facts.benefits);
    const roomChargeFacts = clientLines(facts.charges);
    const roomTransferSplit = splitTransferExtras(
      onlyHere(roomTransfers, rawTransfers),
      includedText,
    );
    const roomCharges = distinct([
      ...onlyHere(roomChargeFacts, rawCharges),
      ...roomTransferSplit.notIncluded,
    ])
      .map((line) => clientChargeLine(line, includedText))
      .filter((line): line is string => Boolean(line));
    room.extras = distinct([
      ...onlyHere(roomArrival, arrival),
      ...roomTransferSplit.gettingThere,
      ...onlyHere(roomStay, stay),
      ...onlyHere(roomBenefits, benefits),
      ...roomCharges,
      ...(note && note !== sharedNote ? [note] : []),
    ]);
  });
}

function onEveryRoom(groups: string[][]): string[] {
  if (groups.length === 0) return [];
  const [first, ...rest] = groups;
  return distinct(first ?? []).filter((line) => rest.every((group) => group.includes(line)));
}

function onlyHere(lines: string[], shared: string[]): string[] {
  const keep = new Set(shared);
  return distinct(lines).filter((line) => !keep.has(line));
}

function distinct(lines: string[]): string[] {
  return [...new Set(lines.map((line) => line.trim()).filter(Boolean))];
}

function optionsReady(detail: TripDetail): boolean {
  return roomsForOptionsQuote(detail).length > 0;
}

/**
 * Founder #4 / #25: after a quote change, rebuild the PDF when rooms exist.
 * Clears "out of date". Falls back to markQuoteStale when there is nothing to paint
 * or rebuild fails. Does not open a URL — quote_preview does that on request.
 */
export async function refreshOptionsQuotePdfAfterChange(
  tripId: string,
  actor: { memberId: string },
): Promise<void> {
  const detail = await getTripDetail(tripId, actor);
  if (isQuoteAccepted(detail.trip.status)) {
    await markQuoteStale(tripId, { clientChoice: true });
    return;
  }
  if (!optionsReady(detail)) {
    await markQuoteStale(tripId);
    return;
  }
  try {
    await generateOptionsQuotePdf(tripId, { force: true }, actor);
  } catch {
    await markQuoteStale(tripId);
  }
}

function fingerprintFor(
  detail: TripDetail,
  notes: string | null,
  title: string | null,
  lineEdits: Record<string, string>,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        layout: "client-quote-v4-room-columns",
        title,
        notes,
        lineEdits,
        client: detail.client?.display_name ?? null,
        guests: detail.travellers.map((person) => person.display_name),
        stays: detail.stays.map((stay) => ({
          city: stay.city,
          check_in: stay.check_in,
          check_out: stay.check_out,
          adults: stay.adults,
          children: stay.children,
          rooms: stay.rooms,
        })),
        rooms: roomsForOptionsQuote(detail).map((row) => ({
            id: row.id,
            sell: row.sell_amount,
            currency: row.currency,
            max_adults: row.max_adults,
            max_children: row.max_children,
            property: row.property_name,
            title: row.title,
            subtitle: row.subtitle,
            inclusions: row.inclusions,
            cancellation: row.cancellation_policy,
            payment: row.payment_policy,
            season: row.season_code,
          })),
      }),
    )
    .digest("hex");
}

/** The options PDF as it will be drawn, including saved line wording. */
export async function loadOptionsQuoteDocument(detail: TripDetail): Promise<OptionsQuoteDocument> {
  const narrative = detail.options_quote;
  const document = optionsQuoteFromTrip(detail, narrative.notes, narrative.title);
  await fillHotelPolicies(document, detail);
  applyQuoteEdits(document, narrative.line_edits ?? {});
  return document;
}

/** Save the note, title, or rewritten lines printed on the options quote. */
export async function updateOptionsQuote(
  tripId: string,
  input: {
    title?: string | null;
    notes?: string | null;
    line_edits?: { id: string; text: string }[];
  },
  actor: { memberId: string },
): Promise<TripDetail> {
  await requireOpenQuoteTrip(tripId, actor.memberId);
  const detail = await getTripDetail(tripId, actor);
  const existing = await findTripDocument(tripId, OPTIONS_DOC_TYPE);
  const previous = parseQuoteNarrative(existing?.narrative_json);
  const lineEdits = { ...parseLineEdits(existing?.narrative_json) };
  if (input.title !== undefined) delete lineEdits.title;
  if (input.notes !== undefined) delete lineEdits.notes;
  const incoming = input.line_edits ?? [];
  if (incoming.length > 0) {
    const headerOnly = incoming.every((row) =>
      /^(?:title|notes|subtitle|basis|notice|fact:.+)$/i.test(row.id),
    );
    if (!headerOnly && roomsForOptionsQuote(detail).length === 0) {
      throw new AppError({
        userMessage: tripMessages.error.optionsNotReady,
        code: "trips.options_not_ready",
        status: 409,
      });
    }
    const document = await loadOptionsQuoteDocument(detail);
    const allowed = new Set(listQuoteLines(document).map((line) => line.id));
    for (const id of ["title", "notes", "subtitle", "basis", "notice"]) allowed.add(id);
    let applied = 0;
    for (const row of incoming) {
      const text = row.text;
      if (text.trim() && quoteLineBlocked(text)) {
        throw new AppError({
          userMessage: "Team cost, markup, bank details, and booking codes stay off the client quote.",
          code: "trips.options_line_blocked",
          status: 400,
        });
      }
      const known = allowed.has(row.id);
      const append = !known && isValidAppendLineId(row.id, document);
      if (!known && !append) continue;
      if (!text.trim() && !isDeletableQuoteLineId(row.id)) continue;
      if (append && !text.trim()) continue;
      lineEdits[row.id] = text;
      applied += 1;
    }
    if (applied === 0) {
      throw new AppError({
        userMessage: "That line is not on the options quote.",
        code: "trips.options_line_missing",
        status: 409,
      });
    }
  }
  await upsertTripDocumentDraft({
    trip_id: tripId,
    type: OPTIONS_DOC_TYPE,
    narrative_json: {
      title: input.title !== undefined ? input.title : previous.title,
      intro: previous.intro,
      notes: input.notes !== undefined ? input.notes : previous.notes,
      highlights: previous.highlights,
      line_edits: lineEdits,
    },
    status: existing?.status === "ready" ? "stale" : (existing?.status ?? "generating"),
  });
  if (existing?.status === "ready") await reopenSentQuote(tripId);
  const priceEdits = detail.pricing_locked
    ? []
    : incoming.filter(
        (row) => Object.is(lineEdits[row.id], row.text) && /^room:[0-9a-f-]{36}:price$/i.test(row.id),
      );
  for (const row of priceEdits) {
    const price = row.id.match(/^room:([0-9a-f-]{36}):price$/i);
    if (!price) continue;
    const amount = moneyFromQuoteLine(row.text);
    if (amount === undefined) continue;
    await updateStayOption(price[1]!, { sell_amount: amount });
  }
  await refreshOptionsQuotePdfAfterChange(tripId, actor);
  await closeTripRateSearches(tripId);
  return getTripDetail(tripId, actor);
}

function moneyFromQuoteLine(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (/^to be confirmed$/i.test(trimmed)) return null;
  const match = trimmed
    .replace(/,/g, "")
    .match(/^(?:[A-Z]{3}\s*|[$€£¥₹]\s*)?(\d+(?:\.\d+)?)(?:\s*[A-Z]{3})?$/i);
  if (!match?.[1]) return undefined;
  const amount = Number(match[1]);
  return Number.isFinite(amount) ? amount : undefined;
}

/**
 * Edit the client price, team cost, inclusions, or cancellation on a saved option.
 * After the client accepts, only the chosen room's prices can change. The accepted PDF
 * stays as sent and the trip stays in Booking.
 */
export async function updateSavedStayOption(
  lineItemId: string,
  input: {
    sell_amount?: number | null;
    cost_internal?: number;
    cancellation_policy?: string | null;
    inclusions?: string[];
  },
  actor: { memberId: string },
): Promise<TripDetail> {
  const row = await findTripLineItemById(lineItemId);
  if (!row || row.category !== "accommodation" || isStayShellLineItem(row)) {
    throw new AppError({
      userMessage: tripMessages.error.notFound,
      code: "trips.option_not_found",
      status: 404,
    });
  }
  const trip = await requireEditableTrip(row.trip_id, actor.memberId);
  const accepted = isQuoteAccepted(trip.status);
  if (accepted) {
    const wordingChange =
      input.cancellation_policy !== undefined || input.inclusions !== undefined;
    if (!row.selected || wordingChange) {
      throw new AppError({
        userMessage: tripMessages.error.acceptedRoomOnly,
        code: "trips.accepted_room_only",
        status: 409,
      });
    }
  } else if (trip.pricing_locked_at) {
    throw new AppError({
      userMessage: tripMessages.error.pricingLocked,
      code: "trips.pricing_locked",
      status: 409,
    });
  }
  const updated = await updateStayOption(lineItemId, {
    ...(input.sell_amount !== undefined ? { sell_amount: input.sell_amount } : {}),
    ...(input.cost_internal !== undefined ? { cost_internal: input.cost_internal } : {}),
    ...(input.cancellation_policy !== undefined
      ? { cancellation_policy: input.cancellation_policy }
      : {}),
    ...(input.inclusions !== undefined ? { inclusions: input.inclusions } : {}),
  });
  if (!updated) {
    throw new AppError({
      userMessage: tripMessages.error.notFound,
      code: "trips.option_not_found",
      status: 404,
    });
  }
  if (!accepted && input.sell_amount !== undefined) {
    await clearPriceLineEdit(row.trip_id, lineItemId);
  }
  if (row.selected && (input.sell_amount !== undefined || input.cost_internal !== undefined)) {
    await syncClientPriceFromChoices(row.trip_id);
    await refreshTripAfterRateChange(row.trip_id, actor);
  }
  if (!accepted) await refreshOptionsQuotePdfAfterChange(row.trip_id, actor);
  await closeTripRateSearches(row.trip_id);
  return getTripDetail(row.trip_id, actor);
}

async function clearPriceLineEdit(tripId: string, lineItemId: string) {
  const existing = await findTripDocument(tripId, OPTIONS_DOC_TYPE);
  const edits = parseLineEdits(existing?.narrative_json);
  const key = `room:${lineItemId}:price`;
  if (!Object.prototype.hasOwnProperty.call(edits, key)) return;
  delete edits[key];
  const previous = parseQuoteNarrative(existing?.narrative_json);
  await upsertTripDocumentDraft({
    trip_id: tripId,
    type: OPTIONS_DOC_TYPE,
    narrative_json: {
      title: previous.title,
      intro: previous.intro,
      notes: previous.notes,
      highlights: previous.highlights,
      line_edits: edits,
    },
    status: existing?.status === "ready" ? "stale" : existing?.status,
  });
  if (existing?.status === "ready") await reopenSentQuote(tripId);
}

/** Build the options quote PDF from the rooms saved for the client. */
export async function generateOptionsQuotePdf(
  tripId: string,
  input: { force?: boolean },
  actor: { memberId: string },
): Promise<TripDetail> {
  await requireOpenQuoteTrip(tripId, actor.memberId);
  let detail = await getTripDetail(tripId, actor);
  if (!optionsReady(detail)) {
    throw new AppError({
      userMessage: tripMessages.error.optionsNotReady,
      code: "trips.options_not_ready",
      status: 409,
    });
  }

  detail = await fillFirstQuotePdf(detail, actor);

  const narrative = detail.options_quote;
  const fingerprint = fingerprintFor(detail, narrative.notes, narrative.title, narrative.line_edits ?? {});
  const existing = narrative.document;
  if (
    !input.force &&
    existing?.status === "ready" &&
    existing.source_fingerprint === fingerprint &&
    existing.has_file
  ) {
    return detail;
  }

  const previousStatus = existing?.status;
  const restoreStatus: TripDocumentStatus | undefined =
    previousStatus === "ready" ||
    previousStatus === "stale" ||
    previousStatus === "generating"
      ? previousStatus
      : undefined;
  await markTripDocumentGenerating(tripId, OPTIONS_DOC_TYPE);

  try {
    const document = await loadOptionsQuoteDocument(detail);
    if (document.stays.length === 0) {
      throw new AppError({
        userMessage: tripMessages.error.optionsNotReady,
        code: "trips.options_not_ready",
        status: 409,
      });
    }
    const pdf = await buildOptionsQuotePdf(document);
    const filePath = buildTripDocumentPath(tripId, OPTIONS_DOC_TYPE);
    await uploadTripDocumentPdf(filePath, pdf);
    await completeTripDocumentReady({
      trip_id: tripId,
      type: OPTIONS_DOC_TYPE,
      file_path: filePath,
      source_fingerprint: fingerprint,
      generated_by_id: actor.memberId,
    });
    await reopenSentQuote(tripId);
    detail = await getTripDetail(tripId, actor);
    await closeTripRateSearches(tripId);
    return detail;
  } catch (cause) {
    await restoreQuoteDocumentAfterFailedGenerate(tripId, restoreStatus);
    if (cause instanceof AppError) throw cause;
    console.error("[options-quote] generate failed:", cause);
    throw new AppError({
      userMessage: tripMessages.error.quoteGenerateFailed,
      code: "trips.quote_generate_failed",
      status: 503,
      cause,
    });
  }
}

/**
 * First options PDF: fill empty title and client note, rewrite client wording,
 * then generate. Later rebuilds keep advisor wording, including a cleared note.
 */
async function fillFirstQuotePdf(
  detail: TripDetail,
  actor: { memberId: string },
): Promise<TripDetail> {
  if (!isFirstQuotePdf(detail)) return detail;
  const document = await loadOptionsQuoteDocument(detail);
  const health = await loadQuotePdfHealth(detail);
  const title = firstQuoteTitle(detail);
  const notes = firstQuoteNote(detail, document, health);
  const existing = await findTripDocument(detail.trip.id, OPTIONS_DOC_TYPE);
  const previous = parseQuoteNarrative(existing?.narrative_json);
  const lineEdits = { ...parseLineEdits(existing?.narrative_json) };
  const wording = firstQuoteWordingEdits(document, lineEdits);
  if (!title && !notes && wording.length === 0) return detail;
  for (const row of wording) lineEdits[row.id] = row.text;
  await upsertTripDocumentDraft({
    trip_id: detail.trip.id,
    type: OPTIONS_DOC_TYPE,
    narrative_json: {
      title: title ?? previous.title,
      intro: previous.intro,
      notes: notes ?? previous.notes,
      highlights: previous.highlights,
      line_edits: lineEdits,
    },
    status: existing?.status,
  });
  return getTripDetail(detail.trip.id, actor);
}

/** Leave a usable document status when PDF generate stops before ready. */
async function restoreQuoteDocumentAfterFailedGenerate(
  tripId: string,
  previousStatus: TripDocumentStatus | undefined,
): Promise<void> {
  const status: TripDocumentStatus =
    previousStatus === "ready" || previousStatus === "stale" ? previousStatus : "stale";
  try {
    await upsertTripDocumentDraft({
      trip_id: tripId,
      type: OPTIONS_DOC_TYPE,
      status,
    });
  } catch (restoreCause) {
    console.error("[options-quote] restore after generate failed:", restoreCause);
  }
}

/** Signed URL for the options quote PDF. Long enough for an advisor to open the link. */
export async function getOptionsQuoteFileUrl(
  tripId: string,
  actor: { memberId: string },
): Promise<{ url: string; expires_in: number }> {
  await requireAssignedTrip(tripId, actor.memberId);
  const document = await findTripDocument(tripId, OPTIONS_DOC_TYPE);
  if (!document?.file_path || document.status === "generating") {
    throw new AppError({
      userMessage: tripMessages.error.quoteFileMissing,
      code: "trips.quote_file_missing",
      status: 404,
    });
  }
  const expiresIn = 900;
  const url = await createTripDocumentDownloadUrl(document.file_path, expiresIn);
  return { url, expires_in: expiresIn };
}
