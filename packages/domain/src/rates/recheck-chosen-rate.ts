import {
  findTripLineItemById,
  patchTripLineItemExtractedRaw,
  shopCityFromStay,
  updateStayOption,
  type TripLineItem,
} from "@pureluxe/db";
import {
  occupancyRoomLabel,
  mapHotelDetailsToQuotes,
  priceCheckSabreRate,
  searchHotelDetailsByCode,
  type RateSourceCode,
  type RawRateInput,
  type SabrePriceCheckConfirmed,
} from "@pureluxe/rates";
import { AppError, rateMessages, rateSourceLabel } from "@pureluxe/shared";

import {
  cancelHintBonus,
  hotelNameMatch,
  roomTitleScore,
} from "../rate-helpers/room-match";

import {
  checkForAllRooms,
  confirmedForStay,
  type RoomPriceCheck,
} from "./room-price-checks";
import { requireAssignedTrip } from "../access/require-assigned-trip";
import {
  refreshTripAfterRateChange,
  syncClientPriceFromChoices,
} from "../pricing/sync-trip-commercials";
import { syncTripHotelBooking } from "../pricing/sync-trip-booking";
import { comboOccupancySegmentsFromRaw } from "./combo-occupancy-segments";
import {
  applyConfirmedRate,
  keepRequestedRoomStayTotal,
} from "./confirm-shown-rates";
import { confirmedShownRowFromRaw } from "./mcp-rate-payload";
import { contractedAvailabilityPriceCheck } from "./contracted-availability-check";
import { priceCheckLivePlan } from "./price-check-live-plan";
import {
  loadRatePriceCheckTicket,
  recheckRatePriceCheckTicket,
} from "./rate-price-check-tickets";
import { availableShopPlans, loadOpenShopRateRef } from "./shop-reads";
import {
  listOpenStayRateSearches,
  persistConfirmedShopRate,
} from "../rate-helpers/rate-search-store";
import { pickStay } from "../stays/pick-stay";
import { getTripDetail } from "../trip/get-trip-detail";
import type { TripDetail, TripRateSnapshot } from "../trip/trip-detail";

export type PriceRecheckStatus =
  | "unchanged"
  | "changed"
  | "unavailable"
  | "skipped"
  | "error";

export type PriceRecheckCostUpdate = {
  lineItemId: string;
  room: string;
  amount: number;
  currency: string;
};

export type PriceRecheckResult = {
  status: PriceRecheckStatus;
  /** Advisor-facing note for chat. */
  note: string;
  rate_source_code: string | null;
  rate_source_label: string | null;
  hotel: string | null;
  room: string | null;
  cost_on_file: number | null;
  currency_on_file: string | null;
  cost_today: number | null;
  currency_today: string | null;
  /** When cost moved — UI can offer "Use today's cost". */
  update: PriceRecheckCostUpdate | null;
  needs_live_check: boolean;
  /** True when advisor should search rates again for this hotel. */
  requires_reshop: boolean;
  price_changed: boolean | null;
  price_difference: number | null;
  /** Confirmed Sabre facts from the live check. Never includes RateKey or BookingKey. */
  confirmed: SabrePriceCheckConfirmed | null;
  /** Rooms with different guests: each room's own price and terms today. */
  room_checks?: RoomPriceCheck[];
  /** Contracted check only. Sabre commercial facts stay off this result. */
  availability_status?: "available" | "unavailable" | "unknown" | "skipped" | "stub";
  /** Stored trip shop row after a host check. Research checks leave this empty. */
  rate_ref?: string | null;
};

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function money(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "not set";
  const code = currency?.trim().toUpperCase() || "";
  try {
    return new Intl.NumberFormat("en-US", {
      style: code ? "currency" : "decimal",
      currency: code || undefined,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return code ? `${code} ${amount}` : String(amount);
  }
}

function costsDiffer(a: number, b: number): boolean {
  return Math.abs(a - b) >= 0.01;
}

/** Live GDS sources need a Sabre price recheck before offline book. */
export function needsLivePriceRecheck(
  rateSourceCode: string | null | undefined,
): boolean {
  return rateSourceCode === "gds_public" || rateSourceCode === "gds_negotiated";
}

function rawFromLine(line: TripLineItem | null): Record<string, unknown> | null {
  const extracted = line?.extracted_json;
  if (!extracted || typeof extracted !== "object") return null;
  const raw = (extracted as Record<string, unknown>).raw;
  if (!raw || typeof raw !== "object") return null;
  return raw as Record<string, unknown>;
}

function extractedStayDates(line: TripLineItem | null): {
  checkIn: string | null;
  checkOut: string | null;
} {
  const extracted = line?.extracted_json;
  if (!extracted || typeof extracted !== "object") {
    return { checkIn: null, checkOut: null };
  }
  const rec = extracted as Record<string, unknown>;
  return {
    checkIn: textValue(rec.check_in),
    checkOut: textValue(rec.check_out),
  };
}

function sameHotelRoom(
  row: TripRateSnapshot,
  hotel: string,
  room: string,
): boolean {
  const hotelOk =
    !hotel.trim() ||
    !row.property_name?.trim() ||
    hotelNameMatch(row.property_name, hotel);
  if (!hotelOk) return false;
  const title = row.subtitle?.trim() || row.title;
  return roomTitleScore(title, room) > 0;
}

function disambiguateRecheckRows(
  rows: TripRateSnapshot[],
  room: string,
): TripRateSnapshot[] {
  if (rows.length <= 1) return rows;
  const scored = rows
    .map((row) => {
      const title = row.subtitle?.trim() || row.title;
      return {
        row,
        score:
          roomTitleScore(title, room) +
          cancelHintBonus(row.cancellation_policy, room, title),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return rows;
  const top = scored[0]!.score;
  return scored.filter((entry) => entry.score === top).map((entry) => entry.row);
}

function matchRoomQuote(
  roomName: string,
  quotes: RawRateInput[],
): RawRateInput | null {
  const want = norm(roomName);
  if (!want) return null;
  return (
    quotes.find((q) => norm(q.room_name ?? "") === want) ??
    quotes.find((q) => {
      const name = norm(q.room_name ?? "");
      return Boolean(name) && (name.includes(want) || want.includes(name));
    }) ??
    null
  );
}

function roomMatches(row: TripRateSnapshot, room: string): boolean {
  const title = row.subtitle?.trim() || row.title;
  const rowRoom = norm(title);
  const needleRoom = norm(room);
  return (
    roomTitleScore(title, room) > 0 ||
    rowRoom === needleRoom ||
    (Boolean(rowRoom) && Boolean(needleRoom) && (rowRoom.includes(needleRoom) || needleRoom.includes(rowRoom)))
  );
}

function resolveTargets(
  detail: TripDetail,
  input: { lineItemId?: string | null; hotel?: string | null; room?: string | null },
): TripRateSnapshot[] {
  if (input.lineItemId) {
    const row = detail.rates.candidates.find((c) => c.id === input.lineItemId);
    return row ? [row] : [];
  }

  const hotel = input.hotel?.trim() ?? "";
  const room = input.room?.trim() ?? "";
  if (hotel && room) {
    const matched = detail.rates.candidates.filter((row) =>
      sameHotelRoom(row, hotel, room),
    );
    if (matched.length > 0) return disambiguateRecheckRows(matched, room);
    const byRoom = detail.rates.candidates.filter((row) => roomMatches(row, room));
    return disambiguateRecheckRows(byRoom, room);
  }

  if (hotel) {
    return detail.rates.candidates.filter((row) => {
      const name = row.property_name?.trim() ?? "";
      const title = row.title?.trim() ?? "";
      return (name !== "" && hotelNameMatch(name, hotel)) || (title !== "" && hotelNameMatch(title, hotel));
    });
  }

  if (room) {
    const byRoom = detail.rates.candidates.filter((row) => roomMatches(row, room));
    return disambiguateRecheckRows(byRoom, room);
  }

  const selected = detail.rates.candidates.filter((row) => row.selected);
  if (selected.length > 0) return selected;
  if (detail.rates.selected) return [detail.rates.selected];
  // Options-quote rooms stay unselected until the client chooses. Recheck those
  // quoted rooms when the advisor asks for a price recheck with no room named.
  return detail.rates.candidates;
}

function headerFor(row: TripRateSnapshot): {
  room: string;
  hotel: string | null;
  label: string;
  header: string;
} {
  const room = row.subtitle?.trim() || row.title;
  const hotel = row.property_name?.trim() || null;
  const label = rateSourceLabel(row.rate_source_code);
  const onFile = money(row.cost_internal, row.currency);
  const sell = money(row.sell_amount, row.currency);
  const header = `**Price check · ${room}**${hotel ? ` · ${hotel}` : ""}\n\nCost on file **${onFile}**${row.sell_amount != null ? `. Sell **${sell}**` : ""}.`;
  return { room, hotel, label, header };
}

function skippedResult(
  row: TripRateSnapshot,
  kind: "contracted" | "pasted" | "other",
): PriceRecheckResult {
  const { room, hotel, label, header } = headerFor(row);

  let note: string;
  if (kind === "contracted") {
    note = `${header}\n\nThis is a **contracted** rate — no live GDS recheck is needed. Cost stays as on file. Book with the hotel, then confirm in **Bookings**.`;
  } else if (kind === "pasted") {
    note = `${header}\n\nThis is a **pasted** supplier quote — there is no live GDS recheck. Confirm the supplier still honors this price if the quote is old, then book offline.`;
  } else {
    note = `${header}\n\nThis rate source (${label}) does not support live price recheck yet. Confirm the price with the supplier before you book.`;
  }

  return {
    status: "skipped",
    note,
    rate_source_code: row.rate_source_code,
    rate_source_label: label,
    hotel,
    room,
    cost_on_file: row.cost_internal,
    currency_on_file: row.currency,
    cost_today: null,
    currency_today: null,
    update: null,
    needs_live_check: false,
        requires_reshop: false,
        price_changed: null,
        price_difference: null,
        confirmed: null,
  };
}

function withLiveCheck(
  result: PriceRecheckResult,
  check: {
    priceChanged?: boolean;
    priceDifference?: number | null;
    confirmed?: SabrePriceCheckConfirmed | null;
  } | null,
): PriceRecheckResult {
  return {
    ...result,
    price_changed: check?.priceChanged ?? result.price_changed,
    price_difference: check?.priceDifference ?? result.price_difference,
    confirmed: check?.confirmed ?? result.confirmed,
  };
}

async function persistGdsKeys(
  lineItemId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  try {
    await patchTripLineItemExtractedRaw(lineItemId, patch);
  } catch {
    // Price check result still useful if persist fails.
  }
}

function compareTodayCost(
  row: TripRateSnapshot,
  header: string,
  label: string,
  hotel: string | null,
  room: string,
  todayCost: number,
  todayCurrency: string | null,
  priceChangedFlag: boolean,
): PriceRecheckResult {
  const onFileCost = row.cost_internal;
  const onFileCurrency = row.currency?.trim().toUpperCase() || null;
  const sameCurrency =
    !onFileCurrency ||
    !todayCurrency ||
    onFileCurrency === todayCurrency;
  const todayLabel = money(todayCost, todayCurrency);

  if (!sameCurrency) {
    return {
      status: "changed",
      note: `${header}\n\nToday: cost **${todayLabel}**. Currency differs from the rate on file — compare with the hotel before you book.`,
      rate_source_code: row.rate_source_code,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: onFileCost,
      currency_on_file: row.currency,
      cost_today: todayCost,
      currency_today: todayCurrency,
      update: null,
      needs_live_check: true,
        requires_reshop: false,
        price_changed: null,
        price_difference: null,
        confirmed: null,
    };
  }

  const moved =
    onFileCost == null ||
    costsDiffer(todayCost, onFileCost) ||
    priceChangedFlag;

  if (!moved) {
    return {
      status: "unchanged",
      note: `${header}\n\nToday: cost **${todayLabel}** — unchanged. Book with the hotel, then confirm in **Bookings**.`,
      rate_source_code: row.rate_source_code,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: onFileCost,
      currency_on_file: row.currency,
      cost_today: todayCost,
      currency_today: todayCurrency,
      update: null,
      needs_live_check: true,
        requires_reshop: false,
        price_changed: null,
        price_difference: null,
        confirmed: null,
    };
  }

  return {
    status: "changed",
    note: `${header}\n\nToday: cost **${todayLabel}**. The cost has changed. Tap **Use today's cost** to update the room and the pending booking, then set the sell if it needs to change.`,
    rate_source_code: row.rate_source_code,
    rate_source_label: label,
    hotel,
    room,
    cost_on_file: onFileCost,
    currency_on_file: row.currency,
    cost_today: todayCost,
    currency_today: todayCurrency,
    update: {
      lineItemId: row.id,
      room,
      amount: todayCost,
      currency: todayCurrency || row.currency || "USD",
    },
    needs_live_check: true,
        requires_reshop: false,
        price_changed: null,
        price_difference: null,
        confirmed: null,
  };
}

/**
 * When Price Check says re-shop / rate gone, try GetHotelDetails for the same
 * hotel code and match the chosen room name.
 */
async function fallbackReshop(
  detail: TripDetail,
  row: TripRateSnapshot,
  line: TripLineItem | null,
  header: string,
  label: string,
  hotel: string | null,
  room: string,
): Promise<PriceRecheckResult | null> {
  const raw = rawFromLine(line);
  const hotelCode = textValue(raw?.sabre_hotel_code);
  if (!hotelCode) return null;

  const stay = detail.stays.find((s) => s.leg_id === row.leg_id) ?? detail.stay;
  const fromExtracted = extractedStayDates(line);
  const checkIn = fromExtracted.checkIn ?? stay?.check_in ?? null;
  const checkOut = fromExtracted.checkOut ?? stay?.check_out ?? null;
  if (!checkIn || !checkOut) return null;

  const source = (
    row.rate_source_code === "gds_negotiated" ? "gds_negotiated" : "gds_public"
  ) as Extract<RateSourceCode, "gds_public" | "gds_negotiated">;

  const recheckCurrency = row.currency?.trim().toUpperCase() || "USD";

  try {
    // Re-shop in the line item's stored currency so today's cost matches quote / booking currency.
    const response = await searchHotelDetailsByCode({
      hotelCode,
      checkIn,
      checkOut,
      adults: stay?.adults ?? 2,
      children: stay?.children ?? 0,
      rooms: stay?.rooms ?? 1,
      currency: recheckCurrency,
    });
    const quotes = mapHotelDetailsToQuotes({
      response,
      source,
      propertyId: row.property_id,
      checkIn,
      checkOut,
      currency: recheckCurrency,
      hotelCode,
    });
    const matched = matchRoomQuote(room, quotes);
    const todayCost =
      matched &&
      typeof matched.cost_internal === "number" &&
      Number.isFinite(matched.cost_internal)
        ? matched.cost_internal
        : null;
    if (!matched || todayCost == null) {
      return {
        status: "unavailable",
        note: `${header}\n\n${rateMessages.error.sabrePriceCheckRateGone}`,
        rate_source_code: row.rate_source_code,
        rate_source_label: label,
        hotel,
        room,
        cost_on_file: row.cost_internal,
        currency_on_file: row.currency,
        cost_today: null,
        currency_today: null,
        update: null,
        needs_live_check: true,
        requires_reshop: true,
        price_changed: null,
        price_difference: null,
        confirmed: null,
      };
    }

    const newKey =
      typeof matched.raw?.rate_key === "string" ? matched.raw.rate_key.trim() : "";
    if (newKey) {
      await persistGdsKeys(row.id, {
        rate_key: newKey,
        sabre_hotel_code: hotelCode,
        price_check_via: "reshop_details",
        price_checked_at: new Date().toISOString(),
      });
    }

    return compareTodayCost(
      row,
      header,
      label,
      hotel,
      room,
      todayCost,
      matched.currency?.trim().toUpperCase() || "USD",
      true,
    );
  } catch {
    return null;
  }
}

async function recheckComboGds(
  detail: TripDetail,
  row: TripRateSnapshot,
  line: TripLineItem | null,
  header: string,
  label: string,
  hotel: string | null,
  room: string,
  raw: Record<string, unknown>,
): Promise<PriceRecheckResult | null> {
  const segments = comboOccupancySegmentsFromRaw(raw);
  if (!segments) return null;

  const keys = segments
    .map((segment) => segment.rate_key)
    .filter((key): key is string => Boolean(key));
  if (keys.length < 2) {
    const fallback = await fallbackReshop(
      detail,
      row,
      line,
      header,
      label,
      hotel,
      room,
    );
    if (fallback) return fallback;
    return {
      status: "unavailable",
      note: `${header}\n\n${rateMessages.error.sabrePriceCheckNoRateKey} This option needs a live key per room — search rates again for both rooms.`,
      rate_source_code: row.rate_source_code,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: row.cost_internal,
      currency_on_file: row.currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: true,
      requires_reshop: true,
      price_changed: null,
      price_difference: null,
      confirmed: null,
    };
  }

  let totalToday = 0;
  let todayCurrency = row.currency?.trim().toUpperCase() || "USD";
  let anyChanged = false;
  const checks: RoomPriceCheck[] = [];
  const nextSegmentRows = Array.isArray(raw.sabre_occupancy_segments)
    ? [...(raw.sabre_occupancy_segments as unknown[])]
    : [];

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i]!;
    const rateKey = segment.rate_key!;
    const result = await priceCheckSabreRate({
      rateKey,
      currency: row.currency?.trim().toUpperCase() || "USD",
    });
    if (result.status !== "ok") {
      if (result.requiresReshop || result.reason === "rate_gone") {
        const fallback = await fallbackReshop(
          detail,
          row,
          line,
          header,
          label,
          hotel,
          room,
        );
        if (fallback) return fallback;
        return {
          status: "unavailable",
          note: `${header}\n\n${segment.label}: ${rateMessages.error.sabrePriceCheckRateGone}`,
          rate_source_code: row.rate_source_code,
          rate_source_label: label,
          hotel,
          room,
          cost_on_file: row.cost_internal,
          currency_on_file: row.currency,
          cost_today: null,
          currency_today: null,
          update: null,
          needs_live_check: true,
          requires_reshop: true,
        price_changed: null,
        price_difference: null,
        confirmed: null,
        };
      }
      return {
        status: result.status === "error" ? "error" : "unavailable",
        note: `${header}\n\n${segment.label}: ${result.message}`,
        rate_source_code: row.rate_source_code,
        rate_source_label: label,
        hotel,
        room,
        cost_on_file: row.cost_internal,
        currency_on_file: row.currency,
        cost_today: null,
        currency_today: null,
        update: null,
        needs_live_check: true,
        requires_reshop: false,
        price_changed: null,
        price_difference: null,
        confirmed: null,
      };
    }

    const { check } = result;
    if (check.costInternal == null || !Number.isFinite(check.costInternal)) {
      return {
        status: "unavailable",
        note: `${header}\n\n${segment.label}: today's cost was not returned. Search rates again before you book.`,
        rate_source_code: row.rate_source_code,
        rate_source_label: label,
        hotel,
        room,
        cost_on_file: row.cost_internal,
        currency_on_file: row.currency,
        cost_today: null,
        currency_today: null,
        update: null,
        needs_live_check: true,
        requires_reshop: true,
        price_changed: null,
        price_difference: null,
        confirmed: null,
      };
    }
    const today = checkForAllRooms(
      { cost: check.costInternal, confirmed: check.confirmed ?? null },
      segment.cost_internal,
      segment.rooms,
    );
    const segmentCost = today.cost;
    totalToday += segmentCost;
    todayCurrency =
      check.currency?.trim().toUpperCase() || todayCurrency;
    const moved =
      check.priceChanged ||
      (segment.cost_internal != null && Math.abs(segmentCost - segment.cost_internal) >= 0.01);
    if (moved) anyChanged = true;
    checks.push({
      guests: occupancyRoomLabel(segment),
      room: segment.room_name,
      rooms: segment.rooms,
      cost_on_file: segment.cost_internal,
      cost_today: segmentCost,
      currency: todayCurrency,
      price_changed: moved,
      confirmed: today.confirmed,
    });

    const priorRow = nextSegmentRows[i];
    if (priorRow && typeof priorRow === "object") {
      nextSegmentRows[i] = {
        ...(priorRow as Record<string, unknown>),
        rate_key: check.rateKey || rateKey,
        cost_internal: segmentCost,
        ...(check.bookingKey ? { booking_key: check.bookingKey } : {}),
      };
    }
  }

  await persistGdsKeys(row.id, {
    sabre_occupancy_segments: nextSegmentRows,
    rate_key: null,
    price_checked_at: new Date().toISOString(),
    price_check_price_changed: anyChanged,
    price_check_cost: totalToday,
    price_check_currency: todayCurrency,
  });

  const compared = withLiveCheck(
    compareTodayCost(
      row,
      header,
      label,
      hotel,
      room,
      totalToday,
      todayCurrency,
      anyChanged,
    ),
    { priceChanged: anyChanged, priceDifference: null, confirmed: confirmedForStay(checks) },
  );
  return {
    ...compared,
    room_checks: checks,
    note: `${compared.note}\n\nPer room today:\n${checks
      .map(
        (check) =>
          `• ${check.guests}, ${check.room ?? "Room"}: ${money(check.cost_today, check.currency)}${check.price_changed ? " (moved)" : ""}`,
      )
      .join("\n")}`,
  };
}

async function recheckOneGds(
  detail: TripDetail,
  row: TripRateSnapshot,
  line: TripLineItem | null,
): Promise<PriceRecheckResult> {
  const { room, hotel, label, header } = headerFor(row);

  const raw = rawFromLine(line);
  const comboResult = raw
    ? await recheckComboGds(
        detail,
        row,
        line,
        header,
        label,
        hotel,
        room,
        raw,
      )
    : null;
  if (comboResult) return comboResult;

  const rateKey = textValue(raw?.rate_key);
  if (!rateKey) {
    const fallback = await fallbackReshop(detail, row, line, header, label, hotel, room);
    if (fallback) return fallback;
    return {
      status: "unavailable",
      note: `${header}\n\n${rateMessages.error.sabrePriceCheckNoRateKey}`,
      rate_source_code: row.rate_source_code,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: row.cost_internal,
      currency_on_file: row.currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: true,
      requires_reshop: true,
      price_changed: null,
      price_difference: null,
      confirmed: null,
    };
  }

  const result = await priceCheckSabreRate({
    rateKey,
    currency: row.currency?.trim().toUpperCase() || "USD",
  });
  if (result.status !== "ok") {
    if (result.requiresReshop || result.reason === "rate_gone") {
      const fallback = await fallbackReshop(
        detail,
        row,
        line,
        header,
        label,
        hotel,
        room,
      );
      if (fallback) return fallback;
      return {
        status: "unavailable",
        note: `${header}\n\n${rateMessages.error.sabrePriceCheckRateGone}`,
        rate_source_code: row.rate_source_code,
        rate_source_label: label,
        hotel,
        room,
        cost_on_file: row.cost_internal,
        currency_on_file: row.currency,
        cost_today: null,
        currency_today: null,
        update: null,
        needs_live_check: true,
        requires_reshop: true,
        price_changed: null,
        price_difference: null,
        confirmed: null,
      };
    }
    return {
      status: result.status === "error" ? "error" : "unavailable",
      note: `${header}\n\n${result.message}`,
      rate_source_code: row.rate_source_code,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: row.cost_internal,
      currency_on_file: row.currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: true,
        requires_reshop: false,
        price_changed: null,
        price_difference: null,
        confirmed: null,
    };
  }

  const { check } = result;
  await persistGdsKeys(row.id, {
    ...(check.bookingKey ? { booking_key: check.bookingKey } : {}),
    rate_key: check.rateKey || rateKey,
    price_checked_at: new Date().toISOString(),
    price_check_price_changed: check.priceChanged,
    ...(check.costInternal != null
      ? { price_check_cost: check.costInternal }
      : {}),
    ...(check.currency ? { price_check_currency: check.currency } : {}),
  });

  const todayCost = check.costInternal;
  const todayCurrency =
    check.currency?.trim().toUpperCase() || row.currency?.trim().toUpperCase() || null;

  if (todayCost == null) {
    if (!check.priceChanged) {
      return withLiveCheck(
        {
          status: "unchanged",
          note: `${header}\n\nToday's GDS check: cost has **not** changed. Book with the hotel, then confirm in **Bookings**.`,
          rate_source_code: row.rate_source_code,
          rate_source_label: label,
          hotel,
          room,
          cost_on_file: row.cost_internal,
          currency_on_file: row.currency,
          cost_today: null,
          currency_today: todayCurrency,
          update: null,
          needs_live_check: true,
          requires_reshop: false,
          price_changed: null,
          price_difference: null,
          confirmed: null,
        },
        check,
      );
    }
    const fallback = await fallbackReshop(detail, row, line, header, label, hotel, room);
    if (fallback) return fallback;
    return {
      status: "unavailable",
      note: `${header}\n\nGDS signaled the price moved, but today's amount wasn't returned. ${rateMessages.error.sabrePriceCheckRateGone}`,
      rate_source_code: row.rate_source_code,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: row.cost_internal,
      currency_on_file: row.currency,
      cost_today: null,
      currency_today: todayCurrency,
      update: null,
      needs_live_check: true,
      requires_reshop: true,
      price_changed: null,
      price_difference: null,
      confirmed: null,
    };
  }

  return withLiveCheck(
    compareTodayCost(
      row,
      header,
      label,
      hotel,
      room,
      todayCost,
      todayCurrency,
      check.priceChanged,
    ),
    check,
  );
}

async function recheckOne(
  detail: TripDetail,
  row: TripRateSnapshot,
): Promise<PriceRecheckResult> {
  const code = row.rate_source_code;
  if (code === "offline_contracted") {
    const stay =
      detail.stays.find((item) => item.leg_id === row.leg_id) ?? detail.stay;
    const { room, hotel, header } = headerFor(row);
    return contractedAvailabilityPriceCheck({
      hotel,
      room,
      propertyId: row.property_id,
      destination: shopCityFromStay(stay?.city) || stay?.city || null,
      checkIn: stay?.check_in ?? "",
      checkOut: stay?.check_out ?? "",
      adults: stay?.adults,
      children: stay?.children,
      rooms: stay?.rooms,
      currency: row.currency,
      raw: row.extracted_raw,
      costOnFile: row.cost_internal,
      currencyOnFile: row.currency,
      header,
    });
  }
  if (code === "offline_manual") return skippedResult(row, "pasted");
  if (!needsLivePriceRecheck(code)) return skippedResult(row, "other");

  const line = await findTripLineItemById(row.id);
  return recheckOneGds(detail, row, line);
}

export type RecheckChosenRateInput = {
  tripId?: string | null;
  lineItemId?: string | null;
  hotel?: string | null;
  room?: string | null;
  rateRef?: string | null;
  ratePlanName?: string | null;
  destination?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  rooms?: number | null;
  adults?: number | null;
  children?: number | null;
  childAges?: number[] | null;
  currency?: string | null;
};

async function failMissingPlan(input: {
  tripId: string;
  hotel?: string | null;
  stayLegId?: string | null;
}): Promise<never> {
  const plans = await availableShopPlans(input);
  throw new AppError({
    userMessage: rateMessages.error.priceCheckPlanMissing(plans),
    code: "rates.price_check_plan_missing",
    status: 409,
  });
}

function shopShownNumber(
  shown: Record<string, unknown> | null,
  key: string,
): number | null {
  const value = shown?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function shopHeader(input: {
  room: string;
  hotel: string | null;
  cost: number | null;
  currency: string | null;
}): string {
  const onFile = money(input.cost, input.currency);
  return `**Price check · ${input.room}**${input.hotel ? ` · ${input.hotel}` : ""}\n\nCost on file **${onFile}**.`;
}

async function recheckShopRateRef(
  tripId: string,
  rateRef: string,
): Promise<PriceRecheckResult> {
  let stored: Awaited<ReturnType<typeof loadOpenShopRateRef>>;
  try {
    stored = await loadOpenShopRateRef(tripId, rateRef);
  } catch (cause) {
    if (
      cause instanceof AppError &&
      (cause.code === "trips.unknown_rate_ref" ||
        cause.code === "trips.research_rate_ref")
    ) {
      throw new AppError({
        userMessage: rateMessages.error.unknownPriceCheckRef,
        code: "rates.unknown_price_check_ref",
        status: 409,
      });
    }
    throw cause;
  }
  const shown = confirmedShownRowFromRaw(stored.result.raw);
  const room =
    (typeof shown?.room_name === "string" && shown.room_name.trim()) ||
    stored.option.room_name?.trim() ||
    stored.result.room_title?.trim() ||
    "Room";
  const hotel =
    stored.result.property_name?.trim() || stored.option.property_name?.trim() || null;
  const costOnFile =
    shopShownNumber(shown, "stay_total") ??
    shopShownNumber(shown, "cost_internal") ??
    stored.option.cost_internal;
  const currency =
    (typeof shown?.currency === "string" && shown.currency.trim()) ||
    stored.option.currency ||
    stored.result.currency;
  const source = stored.option.rate_source_code;
  const label = rateSourceLabel(source);
  const header = shopHeader({ room, hotel, cost: costOnFile, currency });

  if (source === "offline_contracted") {
    return contractedAvailabilityPriceCheck({
      hotel,
      room,
      propertyId: stored.option.property_id,
      destination: stored.destinationText,
      checkIn: stored.option.check_in,
      checkOut: stored.option.check_out,
      currency: currency,
      raw:
        stored.option.raw && typeof stored.option.raw === "object"
          ? stored.option.raw
          : null,
      costOnFile: costOnFile,
      currencyOnFile: currency,
      rateRef: stored.result.id,
      header,
    });
  }

  if (source === "offline_manual") {
    return {
      status: "skipped",
      note: `${header}\n\nThis is a **pasted** supplier quote — there is no live GDS recheck. Confirm the supplier still honors this price if the quote is old.`,
      rate_source_code: source,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: costOnFile,
      currency_on_file: currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: false,
      requires_reshop: false,
      price_changed: null,
      price_difference: null,
      confirmed: null,
    };
  }

  if (!needsLivePriceRecheck(source)) {
    return {
      status: "skipped",
      note: `${header}\n\nThis rate source (${label}) does not support live price recheck yet. Confirm the price with the supplier before you book.`,
      rate_source_code: source,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: costOnFile,
      currency_on_file: currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: false,
      requires_reshop: false,
      price_changed: null,
      price_difference: null,
      confirmed: null,
    };
  }

  const raw = stored.result.raw && typeof stored.result.raw === "object"
    ? stored.result.raw
    : {};
  const combo = comboOccupancySegmentsFromRaw(raw);
  if (combo) {
    const keys = combo
      .map((segment) => segment.rate_key)
      .filter((key): key is string => Boolean(key));
    if (keys.length < 2) {
      return failMissingPlan({ tripId, hotel, stayLegId: stored.legId });
    }
    let totalToday = 0;
    let todayCurrency = currency?.trim().toUpperCase() || "USD";
    let anyChanged = false;
    let confirmed: SabrePriceCheckConfirmed | null = null;
    for (const segment of combo) {
      const result = await priceCheckSabreRate({
        rateKey: segment.rate_key!,
        currency: currency?.trim().toUpperCase() || "USD",
        checkIn: stored.option.check_in,
      });
      if (result.status !== "ok" || result.check.costInternal == null) {
        return failMissingPlan({ tripId, hotel, stayLegId: stored.legId });
      }
      const check = result.check;
      totalToday += check.costInternal!;
      todayCurrency = check.currency?.trim().toUpperCase() || todayCurrency;
      if (check.priceChanged) anyChanged = true;
      confirmed = check.confirmed ?? confirmed;
    }
    const moved =
      costOnFile == null || costsDiffer(totalToday, costOnFile) || anyChanged;
    return {
      status: moved ? "changed" : "unchanged",
      note: moved
        ? `${header}\n\nToday: cost **${money(totalToday, todayCurrency)}**. The cost has changed.`
        : `${header}\n\nToday: cost **${money(totalToday, todayCurrency)}** — unchanged.`,
      rate_source_code: source,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: costOnFile,
      currency_on_file: currency,
      cost_today: totalToday,
      currency_today: todayCurrency,
      update: null,
      needs_live_check: true,
      requires_reshop: false,
      price_changed: anyChanged,
      price_difference:
        costOnFile != null ? totalToday - costOnFile : null,
      confirmed,
    };
  }

  const rateKey = textValue(raw.rate_key);
  if (!rateKey) {
    return failMissingPlan({ tripId, hotel, stayLegId: stored.legId });
  }

  const result = await priceCheckSabreRate({
    rateKey,
    currency: currency?.trim().toUpperCase() || "USD",
    checkIn: stored.option.check_in,
  });
  if (result.status !== "ok") {
    if (result.requiresReshop || result.reason === "rate_gone" || result.reason === "no_result") {
      return failMissingPlan({ tripId, hotel, stayLegId: stored.legId });
    }
    return {
      status: result.status === "error" ? "error" : "unavailable",
      note: `${header}\n\n${result.message}`,
      rate_source_code: source,
      rate_source_label: label,
      hotel,
      room,
      cost_on_file: costOnFile,
      currency_on_file: currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: true,
      requires_reshop: false,
      price_changed: null,
      price_difference: null,
      confirmed: null,
    };
  }

  const todayCost = result.check.costInternal;
  const todayCurrency =
    result.check.currency?.trim().toUpperCase() || currency?.trim().toUpperCase() || null;
  if (todayCost == null) {
    return failMissingPlan({ tripId, hotel, stayLegId: stored.legId });
  }
  const confirmedOption = applyConfirmedRate(stored.option, result.check, false);
  if (confirmedOption) {
    const rooms =
      typeof raw.rooms_shopped === "number" && raw.rooms_shopped > 0
        ? raw.rooms_shopped
        : 1;
    const kept = keepRequestedRoomStayTotal(stored.option, confirmedOption, rooms);
    await persistConfirmedShopRate(rateRef, kept, hotel);
  }
  const moved =
    costOnFile == null ||
    costsDiffer(todayCost, costOnFile) ||
    result.check.priceChanged;
  return {
    status: moved ? "changed" : "unchanged",
    note: moved
      ? `${header}\n\nToday: cost **${money(todayCost, todayCurrency)}**. The cost has changed.`
      : `${header}\n\nToday: cost **${money(todayCost, todayCurrency)}** — unchanged.`,
    rate_source_code: source,
    rate_source_label: label,
    hotel,
    room,
    cost_on_file: costOnFile,
    currency_on_file: currency,
    cost_today: todayCost,
    currency_today: todayCurrency,
    update: null,
    needs_live_check: true,
    requires_reshop: false,
    price_changed: result.check.priceChanged,
    price_difference: costOnFile != null ? todayCost - costOnFile : null,
    confirmed: result.check.confirmed ?? null,
    rate_ref: rateRef,
  };
}

function shopPlanName(option: { raw?: Record<string, unknown> | null }): string {
  const raw = option.raw && typeof option.raw === "object" ? option.raw : {};
  return typeof raw.rate_plan_name === "string" ? raw.rate_plan_name.trim() : "";
}

async function findOpenShopRateRef(input: {
  tripId: string;
  hotel?: string | null;
  room?: string | null;
  ratePlanName?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<string | null> {
  const hotel = input.hotel?.trim() ?? "";
  const room = input.room?.trim() ?? "";
  if (!hotel || !room) return null;
  const shops = await listOpenStayRateSearches(input.tripId);
  const hits: string[] = [];
  for (const shop of shops) {
    // A saved search for another stay is not this room's price.
    if (input.checkIn && shop.event.check_in !== input.checkIn) continue;
    if (input.checkOut && shop.event.check_out !== input.checkOut) continue;
    for (const row of shop.results) {
      if (!hotelNameMatch(row.property_name ?? "", hotel)) continue;
      const title = row.room_title?.trim() || "";
      if (roomTitleScore(title, room) <= 0 && norm(title) !== norm(room)) continue;
      const plan = shopPlanName({ raw: row.raw });
      const wantPlan = input.ratePlanName?.trim() ?? "";
      if (wantPlan && plan && norm(plan) !== norm(wantPlan)) continue;
      hits.push(row.id);
    }
  }
  return hits.length === 1 ? hits[0]! : null;
}

/**
 * Recheck today's price for a chosen (or named) room.
 * GDS → Sabre Price Check (+ Details re-shop fallback). Contracted/pasted → skip.
 * A named rate_ref checks that shop or quote row. It does not rematch by hotel + room name.
 */
export async function recheckChosenRate(
  input: RecheckChosenRateInput,
  actor: { memberId: string },
): Promise<PriceRecheckResult | { results: PriceRecheckResult[]; note: string }> {
  const tripId = input.tripId?.trim() || "";
  if (input.rateRef?.trim()) {
    const ticket = await loadRatePriceCheckTicket(input.rateRef);
    if (ticket) {
      return recheckRatePriceCheckTicket({
        ticket,
        actor,
        tripId: tripId || null,
      });
    }
    const canRematchGoneRef =
      !tripId &&
      Boolean(input.hotel?.trim()) &&
      Boolean(input.room?.trim()) &&
      Boolean(input.checkIn?.trim()) &&
      Boolean(input.checkOut?.trim()) &&
      (input.adults ?? 0) >= 1;
    if (!canRematchGoneRef && !tripId) {
      throw new AppError({
        userMessage: rateMessages.error.unknownPriceCheckRef,
        code: "rates.unknown_price_check_ref",
        status: 409,
      });
    }
  }
  if (!tripId) {
    const live = await priceCheckLivePlan({
      destination:
        shopCityFromStay(input.destination) || input.destination,
      hotel: input.hotel ?? "",
      room: input.room ?? "",
      ratePlanName: input.ratePlanName,
      checkIn: input.checkIn ?? "",
      checkOut: input.checkOut ?? "",
      rooms: input.rooms ?? 1,
      adults: input.adults ?? 0,
      children: input.children ?? 0,
      childAges: input.childAges ?? undefined,
      currency: input.currency,
    });
    return live.result;
  }

  await requireAssignedTrip(tripId, actor.memberId);
  const detail = await getTripDetail(tripId, actor);

  if (input.rateRef?.trim()) {
    const rateRef = input.rateRef.trim();
    const quoted = detail.rates.candidates.find(
      (row) => row.rate_search_result_id === rateRef,
    );
    if (quoted) {
      const result = await recheckOne(detail, quoted);
      if (result.status === "unavailable" || result.requires_reshop) {
        return failMissingPlan({
          tripId,
          hotel: quoted.property_name,
          stayLegId: quoted.leg_id,
        });
      }
      return result;
    }
    return recheckShopRateRef(tripId, rateRef);
  }

  if (input.hotel?.trim() && input.room?.trim() && !input.lineItemId) {
    const quotedHits = detail.rates.candidates.filter((row) =>
      sameHotelRoom(row, input.hotel!, input.room!),
    );
    const wantPlan = input.ratePlanName?.trim()
      ? norm(input.ratePlanName)
      : "";
    const quotedPlanHits = wantPlan
      ? quotedHits.filter((row) => {
          const plan = shopPlanName({ raw: row.extracted_raw });
          return Boolean(plan) && norm(plan) === wantPlan;
        })
      : quotedHits;
    const namedShopPlanMissingOnQuote =
      Boolean(wantPlan) && quotedHits.length > 0 && quotedPlanHits.length === 0;
    if (quotedHits.length === 0 || namedShopPlanMissingOnQuote) {
      const shopRef = await findOpenShopRateRef({
        tripId,
        hotel: input.hotel,
        room: input.room,
        ratePlanName: input.ratePlanName,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });
      if (shopRef) return recheckShopRateRef(tripId, shopRef);
      const stays = detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
      const stay = pickStay(stays, {
        destination: input.destination,
        hotel: input.hotel,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });
      if (!stay && stays.length > 1 && (!input.checkIn || !input.checkOut)) {
        throw new AppError({
          userMessage: rateMessages.error.quoteStayAmbiguous(input.hotel),
          code: "trips.quote_stay_ambiguous",
          status: 409,
        });
      }
      const live = await priceCheckLivePlan({
        destination:
          shopCityFromStay(input.destination) ||
          input.destination ||
          shopCityFromStay(stay?.city) ||
          stay?.city,
        hotel: input.hotel,
        room: input.room,
        ratePlanName: input.ratePlanName,
        checkIn: input.checkIn ?? stay?.check_in ?? "",
        checkOut: input.checkOut ?? stay?.check_out ?? "",
        rooms: input.rooms ?? stay?.rooms ?? 1,
        adults: input.adults ?? stay?.adults ?? 2,
        children: input.children ?? stay?.children ?? 0,
        childAges: input.childAges ?? undefined,
        currency: input.currency,
      });
      return live.result;
    }
  }

  const targets = resolveTargets(detail, {
    lineItemId: input.lineItemId,
    hotel: input.hotel,
    room: input.room,
  });

  if (targets.length === 0) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckRoomNotFound,
      code: "rates.price_check_room_not_found",
      status: 404,
    });
  }

  if (
    input.hotel?.trim() &&
    input.room?.trim() &&
    targets.length > 1 &&
    !input.lineItemId
  ) {
    throw new AppError({
      userMessage: rateMessages.error.priceCheckAmbiguous,
      code: "rates.price_check_ambiguous",
      status: 409,
    });
  }

  const results: PriceRecheckResult[] = [];
  for (const row of targets) {
    results.push(await recheckOne(detail, row));
  }

  // Refresh pending booking handoff fields (BookingKey / rate key) when GDS check ran.
  if (results.some((row) => row.needs_live_check)) {
    try {
      const fresh = await getTripDetail(tripId, actor);
      await syncTripHotelBooking(fresh, actor);
    } catch {
      // Recheck note already delivered — booking sync is best-effort.
    }
  }

  if (results.length === 1) return results[0]!;
  const note = results.map((item) => item.note).join("\n\n---\n\n");
  return { results, note };
}

/** Short select-summary note when the chosen room is not live GDS. */
function selectSkipRecheckNote(
  rateSourceCode: string | null | undefined,
): string {
  if (rateSourceCode === "offline_contracted") {
    return "Contracted rate — no live price recheck needed. Cost stays as on file.";
  }
  if (rateSourceCode === "offline_manual") {
    return "Pasted supplier quote — no live price recheck. Confirm the supplier still honors this price if the quote is old.";
  }
  return "This rate source does not support live price recheck — confirm the price with the supplier before booking.";
}

/**
 * After quote_select_final / quote_accept_and_select:
 * - Live GDS → recheck today's Sabre price, auto-apply cost when it moved.
 * - Contracted / pasted / other → short note that no live recheck is needed.
 * Always returns a short agent summary line.
 */
export async function recheckLiveGdsOnSelect(
  tripId: string,
  lineItemId: string,
  rateSourceCode: string | null | undefined,
  actor: { memberId: string },
): Promise<string | null> {
  if (!needsLivePriceRecheck(rateSourceCode)) {
    return selectSkipRecheckNote(rateSourceCode);
  }

  let result: PriceRecheckResult;
  try {
    const raw = await recheckChosenRate({ tripId, lineItemId }, actor);
    if ("results" in raw) {
      const first = raw.results[0];
      if (!first) {
        return "Live GDS price recheck could not be completed — verify today's price before booking with the hotel.";
      }
      result = first;
    } else {
      result = raw;
    }
  } catch {
    return "Live GDS price recheck could not be completed — verify today's price before booking with the hotel.";
  }

  if (result.update) {
    try {
      await updateStayOption(lineItemId, {
        cost_internal: result.update.amount,
      });
      await syncClientPriceFromChoices(tripId);
      await refreshTripAfterRateChange(tripId, actor);
    } catch {
      return `Live GDS price recheck: today's cost is ${money(result.cost_today, result.currency_today)}, but the room cost could not be updated automatically — use today's cost before booking.`;
    }
    const today = money(result.cost_today, result.currency_today);
    const prior = money(result.cost_on_file, result.currency_on_file);
    return `Live GDS price recheck: cost moved from ${prior} to ${today}. Room and pending booking now use today's cost. Sell is unchanged — adjust if needed.`;
  }

  if (result.status === "unchanged") {
    const amount = money(
      result.cost_today ?? result.cost_on_file,
      result.currency_today ?? result.currency_on_file,
    );
    return `Live GDS price recheck: today's cost matches the quote (${amount}).`;
  }

  if (result.status === "unavailable" || result.requires_reshop) {
    return "Live GDS price recheck: this rate may no longer be bookable — search rates again for that hotel before confirming.";
  }

  if (result.status === "changed") {
    return `Live GDS price recheck: today's cost is ${money(result.cost_today, result.currency_today)} — compare with the hotel before booking (currency or amount differs).`;
  }

  if (result.status === "error") {
    return "Live GDS price recheck failed — verify today's price before booking with the hotel.";
  }

  return null;
}
