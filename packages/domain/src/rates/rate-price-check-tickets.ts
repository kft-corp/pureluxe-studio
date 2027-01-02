import {
  findRatePriceCheckById,
  insertRatePriceChecks,
  updateRatePriceCheck,
  type InsertRatePriceCheckInput,
  type RatePriceCheck,
  type RatePriceCheckComboKey,
} from "@pureluxe/db";
import {
  liveRatesOff,
  occupancyRoomLabel,
  occupancyRoomStayFromRaw,
  priceCheckSabreRate,
  supplierRateFromRaw,
  type NormalizedRateOption,
  type SabrePriceCheckConfirmed,
} from "@pureluxe/rates";
import {
  AppError,
  RATE_SHOP_DRAFT_MS,
  rateMessages,
  rateSourceLabel,
} from "@pureluxe/shared";

import { requireAssignedTrip } from "../access/require-assigned-trip";
import { comboOccupancySegmentsFromRaw } from "./combo-occupancy-segments";
import { contractedAvailabilityPriceCheck } from "./contracted-availability-check";
import { priceCheckLivePlan } from "./price-check-live-plan";
import type { PriceRecheckResult } from "./recheck-chosen-rate";
import {
  checkForAllRooms,
  confirmedForStay,
  roomsToCheck,
  type RoomPriceCheck,
} from "./room-price-checks";

import type { HotelRateSearchOutcome } from "./search-rates-for-hotels";

const RATE_REF_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function rawOf(option: NormalizedRateOption): Record<string, unknown> {
  return option.raw && typeof option.raw === "object" ? option.raw : {};
}

function money(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string {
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

function costsDiffer(left: number, right: number): boolean {
  return Math.abs(left - right) >= 0.01;
}

function comboKeysFromOption(
  option: NormalizedRateOption,
): RatePriceCheckComboKey[] {
  const segments = comboOccupancySegmentsFromRaw(rawOf(option));
  if (!segments) return [];
  return segments
    .map((segment) => ({
      rate_key: segment.rate_key?.trim() || "",
      room_name: segment.room_name,
      adults: segment.adults,
      children: segment.children,
    }))
    .filter((segment) => Boolean(segment.rate_key));
}

/** The full rate for add-to-quote. Hotel photos are dropped: they repeat on every row. */
function rateOptionForTicket(option: NormalizedRateOption): Record<string, unknown> {
  const raw = { ...rawOf(option) };
  delete raw.hotel_images;
  return { ...option, raw };
}

function ticketFromOption(input: {
  shopId: string;
  memberId: string;
  tripId: string | null;
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  childAges: number[];
  expiresAt: string;
  hotelIndex: number;
  optionIndex: number;
  hotelName: string;
  option: NormalizedRateOption;
}): InsertRatePriceCheckInput {
  const raw = rawOf(input.option);
  const combo = comboKeysFromOption(input.option);
  const occupancy = occupancyRoomStayFromRaw(raw);
  const currency = (input.option.currency ?? "USD").trim().toUpperCase() || "USD";
  return {
    shop_id: input.shopId,
    requested_by_id: input.memberId,
    trip_id: input.tripId,
    destination_text: input.destination,
    sabre_hotel_code: textValue(raw.sabre_hotel_code),
    hotel_name: input.option.property_name?.trim() || input.hotelName,
    room_title: input.option.room_name?.trim() || "Room",
    rate_plan_name: textValue(raw.rate_plan_name),
    rate_key: combo.length >= 2 ? null : textValue(raw.rate_key),
    combo_rate_keys: combo,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : "USD",
    cost_on_file: Number.isFinite(input.option.cost_internal)
      ? Math.max(0, input.option.cost_internal)
      : 0,
    check_in: input.checkIn,
    check_out: input.checkOut,
    adults: Math.max(1, occupancy?.adults ?? input.adults),
    children: Math.max(0, occupancy?.children ?? input.children),
    rooms: Math.max(1, occupancy?.rooms ?? input.rooms),
    child_ages: occupancy ? occupancy.childAges : input.childAges,
    rate_source_code: input.option.rate_source_code,
    expires_at: input.expiresAt,
    hotel_index: input.hotelIndex,
    option_index: input.optionIndex,
    rate_option: rateOptionForTicket(input.option),
    supplier_rate: supplierRateFromRaw(rawOf(input.option)),
  };
}

/**
 * Save every shopped plan once: the full rate, the supplier row as sent, and its id (rate_ref).
 * Never throws to the shop: rates still return when the ticket write fails.
 */
export async function saveRatePriceCheckTickets(input: {
  memberId: string;
  tripId: string | null;
  destination: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  childAges: number[];
  hotels: HotelRateSearchOutcome[];
}): Promise<string[][]> {
  const empty = input.hotels.map((hotel) => hotel.options.map(() => ""));
  const rows: InsertRatePriceCheckInput[] = [];
  const shopId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + RATE_SHOP_DRAFT_MS).toISOString();

  input.hotels.forEach((hotel, hotelIndex) => {
    hotel.options.forEach((option, optionIndex) => {
      rows.push(
        ticketFromOption({
          shopId,
          memberId: input.memberId,
          tripId: input.tripId,
          destination: input.destination,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          adults: input.adults,
          children: input.children,
          rooms: input.rooms,
          childAges: input.childAges,
          expiresAt,
          hotelIndex,
          optionIndex,
          hotelName: hotel.hotel,
          option,
        }),
      );
    });
  });

  if (rows.length === 0) return empty;

  try {
    const saved = await insertRatePriceChecks(rows);
    const hotelResultIds = input.hotels.map((hotel) =>
      hotel.options.map(() => ""),
    );
    for (const row of saved) {
      const hotelIds = hotelResultIds[row.hotel_index];
      if (hotelIds && row.option_index >= 0 && row.option_index < hotelIds.length) {
        hotelIds[row.option_index] = row.id;
      }
    }
    return hotelResultIds;
  } catch (cause) {
    console.error("[rate_price_checks] save failed:", cause);
    return empty;
  }
}

function skippedTicket(
  ticket: RatePriceCheck,
  kind: "contracted" | "pasted" | "other",
): PriceRecheckResult {
  const header = `**Price check · ${ticket.room_title}** · ${ticket.hotel_name}`;
  const note =
    kind === "contracted"
      ? `${header}\n\nThis is a **contracted** rate — no live GDS recheck is needed. Cost stays as on file.`
      : kind === "pasted"
        ? `${header}\n\nThis is a **pasted** supplier quote — there is no live GDS recheck. Confirm the supplier still honors this price if the quote is old.`
        : `${header}\n\nThis rate source (${rateSourceLabel(ticket.rate_source_code)}) does not support live price recheck yet. Confirm the price with the supplier before you book.`;
  return {
    status: "skipped",
    note,
    rate_source_code: ticket.rate_source_code,
    rate_source_label: rateSourceLabel(ticket.rate_source_code),
    hotel: ticket.hotel_name,
    room: ticket.room_title,
    cost_on_file: ticket.cost_on_file,
    currency_on_file: ticket.currency,
    cost_today: null,
    currency_today: null,
    update: null,
    needs_live_check: false,
    requires_reshop: false,
    price_changed: null,
    price_difference: null,
    confirmed: null,
    rate_ref: ticket.id,
  };
}

/** Keep the occupancy-room stamp when a rematch rewrites the saved rate. */
function withOccupancyRoomStamp(
  ticket: RatePriceCheck,
  option: NormalizedRateOption,
): NormalizedRateOption {
  const saved = ticket.rate_option;
  const occupancy = occupancyRoomStayFromRaw(
    saved && typeof saved === "object" ? rawOf(saved as NormalizedRateOption) : null,
  );
  if (!occupancy) return option;
  return {
    ...option,
    raw: {
      ...(option.raw ?? {}),
      sabre_occupancy_room: true,
      occupancy_party_rooms: occupancy.rooms,
      occupancy_party_adults: occupancy.adults,
      occupancy_party_children: occupancy.children,
      occupancy_party_child_ages: occupancy.childAges,
      occupancy_stay_rooms: occupancy.stayRooms,
      occupancy_stay_adults: occupancy.stayAdults,
      occupancy_stay_children: occupancy.stayChildren,
    },
  };
}

async function rematchTicket(ticket: RatePriceCheck): Promise<PriceRecheckResult> {
  const live = await priceCheckLivePlan({
    destination: ticket.destination_text,
    hotel: ticket.hotel_name,
    room: ticket.room_title,
    ratePlanName: ticket.rate_plan_name,
    checkIn: ticket.check_in,
    checkOut: ticket.check_out,
    rooms: ticket.rooms,
    adults: ticket.adults,
    children: ticket.children,
    childAges: ticket.child_ages,
    currency: ticket.currency,
  });
  const rematched = live.option ? withOccupancyRoomStamp(ticket, live.option) : null;
  const raw = rematched?.raw && typeof rematched.raw === "object" ? rematched.raw : null;
  const nextKey = textValue(raw?.rate_key);
  if (nextKey && rematched) {
    try {
      await updateRatePriceCheck(ticket.id, {
        rate_key: nextKey,
        // Keep the saved rate and its new key together, so quoting uses the same plan.
        rate_option: rateOptionForTicket(rematched),
        supplier_rate: supplierRateFromRaw(raw),
        booking_key: textValue(raw?.booking_key),
        cost_today: live.result.cost_today,
        currency: live.result.currency_today ?? ticket.currency,
        price_checked_at: new Date().toISOString(),
        price_check: { confirmed: live.result.confirmed },
      });
    } catch (cause) {
      console.error("[rate_price_checks] rematch save failed:", cause);
    }
  }
  return { ...live.result, rate_ref: ticket.id };
}

async function checkOneKey(input: {
  rateKey: string;
  currency: string;
  checkIn: string;
  /** Rooms this key was searched for, and their searched price together. */
  rooms: number;
  costOnFile: number | null;
}): Promise<{
  cost: number;
  currency: string;
  bookingKey: string | null;
  rateKey: string;
  priceChanged: boolean;
  confirmed: SabrePriceCheckConfirmed | null;
} | { gone: true } | { error: string; status: "error" | "unavailable" }> {
  const result = await priceCheckSabreRate({
    rateKey: input.rateKey,
    currency: input.currency,
    checkIn: input.checkIn,
  });
  if (result.status !== "ok" || result.check.costInternal == null) {
    if (
      result.status !== "ok" &&
      (result.requiresReshop || result.reason === "rate_gone" || result.reason === "no_result")
    ) {
      return { gone: true };
    }
    return {
      error:
        result.status === "ok"
          ? rateMessages.error.sabrePriceCheckFailed
          : result.message,
      status: result.status === "error" ? "error" : "unavailable",
    };
  }
  const checked = {
    cost: result.check.costInternal,
    currency: result.check.currency?.trim().toUpperCase() || input.currency,
    bookingKey: result.check.bookingKey,
    rateKey: result.check.rateKey || input.rateKey,
    priceChanged: result.check.priceChanged,
    confirmed: result.check.confirmed ?? null,
  };
  return checkForAllRooms(checked, input.costOnFile, input.rooms);
}

/** Load one MCP ticket by rate_ref. Null when this id is not a price-check ticket. */
export async function loadRatePriceCheckTicket(
  rateRef: string,
): Promise<RatePriceCheck | null> {
  const id = rateRef.trim();
  if (!RATE_REF_UUID.test(id)) return null;
  return findRatePriceCheckById(id);
}

/**
 * Price-check one saved MCP ticket.
 * Uses the stored RateKey. Rematches that hotel/plan only when Sabre says the key is gone.
 * Age never refuses a check: a quoted rate is checked again days later, and Sabre knows best.
 */
export async function recheckRatePriceCheckTicket(input: {
  ticket: RatePriceCheck;
  actor: { memberId: string };
  tripId?: string | null;
}): Promise<PriceRecheckResult> {
  const { ticket, actor } = input;
  if (ticket.requested_by_id && ticket.requested_by_id !== actor.memberId) {
    throw new AppError({
      userMessage: rateMessages.error.unknownPriceCheckRef,
      code: "rates.unknown_price_check_ref",
      status: 409,
    });
  }
  if (input.tripId && ticket.trip_id && ticket.trip_id !== input.tripId) {
    throw new AppError({
      userMessage: rateMessages.error.unknownPriceCheckRef,
      code: "rates.unknown_price_check_ref",
      status: 409,
    });
  }
  if (ticket.trip_id) {
    await requireAssignedTrip(ticket.trip_id, actor.memberId);
  }

  if (ticket.rate_source_code === "offline_contracted") {
    const header = `**Price check · ${ticket.room_title}** · ${ticket.hotel_name}`;
    return contractedAvailabilityPriceCheck({
      hotel: ticket.hotel_name,
      room: ticket.room_title,
      destination: ticket.destination_text,
      checkIn: ticket.check_in,
      checkOut: ticket.check_out,
      adults: ticket.adults,
      children: ticket.children,
      rooms: ticket.rooms,
      childAges: ticket.child_ages,
      currency: ticket.currency,
      costOnFile: ticket.cost_on_file,
      currencyOnFile: ticket.currency,
      rateRef: ticket.id,
      header: `${header}\n\nCost on file **${money(ticket.cost_on_file, ticket.currency)}**.`,
    });
  }
  if (ticket.rate_source_code === "offline_manual") {
    return skippedTicket(ticket, "pasted");
  }
  if (
    ticket.rate_source_code !== "gds_public" &&
    ticket.rate_source_code !== "gds_negotiated"
  ) {
    return skippedTicket(ticket, "other");
  }
  if (await liveRatesOff({
      propertyId: (ticket.rate_option as NormalizedRateOption | null)?.property_id,
      name: ticket.hotel_name,
    })) {
    return {
      ...skippedTicket(ticket, "contracted"),
      note: `**Price check · ${ticket.room_title}** · ${ticket.hotel_name}\n\n${rateMessages.error.priceCheckLiveRatesOff}`,
    };
  }

  const header = `**Price check · ${ticket.room_title}** · ${ticket.hotel_name}`;
  const currency = ticket.currency.trim().toUpperCase() || "USD";
  const combo = ticket.combo_rate_keys.filter((row) => row.rate_key.trim());

  if (combo.length >= 2) {
    // Tickets saved before the full rate was kept still have each room's key.
    const rooms =
      roomsToCheck(ticket.rate_option as NormalizedRateOption | null) ??
      combo.map((row) => ({
        guests: occupancyRoomLabel({ ...row, rooms: 1 }),
        room: row.room_name,
        rooms: 1,
        rateKey: row.rate_key,
        costOnFile: null,
      }));
    const notChecked = (
      status: "error" | "unavailable",
      message: string,
      requiresReshop: boolean,
    ): PriceRecheckResult => ({
      status,
      note: `${header}\n\n${message}`,
      rate_source_code: ticket.rate_source_code,
      rate_source_label: rateSourceLabel(ticket.rate_source_code),
      hotel: ticket.hotel_name,
      room: ticket.room_title,
      cost_on_file: ticket.cost_on_file,
      currency_on_file: ticket.currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: true,
      requires_reshop: requiresReshop,
      price_changed: null,
      price_difference: null,
      confirmed: null,
      rate_ref: ticket.id,
    });
    const checks: RoomPriceCheck[] = [];
    for (const room of rooms) {
      const checked = await checkOneKey({
        rateKey: room.rateKey,
        currency,
        checkIn: ticket.check_in,
        rooms: room.rooms,
        costOnFile: room.costOnFile,
      });
      // No rematch here: a new search by name cannot keep who sleeps in which room.
      if ("gone" in checked) {
        return notChecked(
          "unavailable",
          `${room.guests}, ${room.room ?? "Room"}: ${rateMessages.error.sabrePriceCheckRateGone}`,
          true,
        );
      }
      if ("error" in checked) {
        return notChecked(checked.status, `${room.guests}: ${checked.error}`, false);
      }
      checks.push({
        guests: room.guests,
        room: room.room,
        rooms: room.rooms,
        cost_on_file: room.costOnFile,
        cost_today: checked.cost,
        currency: checked.currency,
        price_changed:
          checked.priceChanged ||
          (room.costOnFile != null && costsDiffer(checked.cost, room.costOnFile)),
        confirmed: checked.confirmed,
      });
    }
    const totalToday =
      Math.round(checks.reduce((sum, check) => sum + check.cost_today, 0) * 100) / 100;
    const todayCurrency = checks[0]!.currency;
    try {
      await updateRatePriceCheck(ticket.id, {
        // Each room has its own booking key. One key would book one room.
        booking_key: null,
        cost_today: totalToday,
        currency: todayCurrency,
        price_checked_at: new Date().toISOString(),
        price_check: { confirmed: confirmedForStay(checks), room_checks: checks },
      });
    } catch (cause) {
      console.error("[rate_price_checks] combo save failed:", cause);
    }
    const moved =
      costsDiffer(totalToday, ticket.cost_on_file) ||
      checks.some((check) => check.price_changed);
    const perRoom = checks
      .map((check) => `• ${check.guests}: ${money(check.cost_today, check.currency)}`)
      .join("\n");
    return {
      status: moved ? "changed" : "unchanged",
      note: `${header}\n\nCost on file **${money(ticket.cost_on_file, ticket.currency)}**. Today: cost **${money(totalToday, todayCurrency)}**${moved ? ". The cost has changed." : " — unchanged."}\n\nPer room today:\n${perRoom}`,
      rate_source_code: ticket.rate_source_code,
      rate_source_label: rateSourceLabel(ticket.rate_source_code),
      hotel: ticket.hotel_name,
      room: ticket.room_title,
      cost_on_file: ticket.cost_on_file,
      currency_on_file: ticket.currency,
      cost_today: totalToday,
      currency_today: todayCurrency,
      update: null,
      needs_live_check: true,
      requires_reshop: false,
      price_changed: moved,
      price_difference: totalToday - ticket.cost_on_file,
      confirmed: confirmedForStay(checks),
      room_checks: checks,
      rate_ref: ticket.id,
    };
  }

  const rateKey = ticket.rate_key?.trim() || "";
  if (!rateKey) return rematchTicket(ticket);

  const checked = await checkOneKey({
    rateKey,
    currency,
    checkIn: ticket.check_in,
    rooms: ticket.rooms,
    costOnFile: ticket.cost_on_file,
  });
  if ("gone" in checked) return rematchTicket(ticket);
  if ("error" in checked) {
    return {
      status: checked.status,
      note: `${header}\n\n${checked.error}`,
      rate_source_code: ticket.rate_source_code,
      rate_source_label: rateSourceLabel(ticket.rate_source_code),
      hotel: ticket.hotel_name,
      room: ticket.room_title,
      cost_on_file: ticket.cost_on_file,
      currency_on_file: ticket.currency,
      cost_today: null,
      currency_today: null,
      update: null,
      needs_live_check: true,
      requires_reshop: false,
      price_changed: null,
      price_difference: null,
      confirmed: null,
      rate_ref: ticket.id,
    };
  }

  try {
    await updateRatePriceCheck(ticket.id, {
      rate_key: checked.rateKey,
      booking_key: checked.bookingKey,
      cost_today: checked.cost,
      currency: checked.currency,
      price_checked_at: new Date().toISOString(),
      price_check: { confirmed: checked.confirmed },
    });
  } catch (cause) {
    console.error("[rate_price_checks] save failed:", cause);
  }

  const moved = costsDiffer(checked.cost, ticket.cost_on_file) || checked.priceChanged;
  return {
    status: moved ? "changed" : "unchanged",
    note: moved
      ? `${header}\n\nCost on file **${money(ticket.cost_on_file, ticket.currency)}**. Today: cost **${money(checked.cost, checked.currency)}**. The cost has changed.`
      : `${header}\n\nCost on file **${money(ticket.cost_on_file, ticket.currency)}**. Today: cost **${money(checked.cost, checked.currency)}** — unchanged.`,
    rate_source_code: ticket.rate_source_code,
    rate_source_label: rateSourceLabel(ticket.rate_source_code),
    hotel: ticket.hotel_name,
    room: ticket.room_title,
    cost_on_file: ticket.cost_on_file,
    currency_on_file: ticket.currency,
    cost_today: checked.cost,
    currency_today: checked.currency,
    update: null,
    needs_live_check: true,
    requires_reshop: false,
    price_changed: checked.priceChanged,
    price_difference: checked.cost - ticket.cost_on_file,
    confirmed: checked.confirmed,
    rate_ref: ticket.id,
  };
}
