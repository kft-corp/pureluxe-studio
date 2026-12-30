import type { NormalizedRateOption } from "../../../types/search";
import type { RawRateInput } from "../../../results";
import {
  supplierRateFromRaw,
  withSupplierRate,
} from "../../../results/supplier-rate";
import {
  formatOccupancyShopLabel,
  type SabreOccupancyShopGroup,
} from "./room-occupancy";

/** Safety ceiling, the same as one ordinary Sabre shop. */
const MAX_MERGED_QUOTES = 80;

type RoomGuests = Pick<
  SabreOccupancyShopGroup,
  "adults" | "children" | "rooms" | "roomIndexes"
>;

/** One room (or several with the same guests) at its own rate. */
export type OccupancyRoomRate = {
  group: RoomGuests;
  quote: RawRateInput;
};

function quoteCost(quote: RawRateInput): number {
  return typeof quote.cost_internal === "number" &&
    Number.isFinite(quote.cost_internal)
    ? quote.cost_internal
    : Number.POSITIVE_INFINITY;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function same(values: unknown[]): boolean {
  const first = JSON.stringify(values[0] ?? null);
  return values.every((value) => JSON.stringify(value ?? null) === first);
}

/** "Room for 2 adults, 1 child". Starts every line that belongs to one room only. */
export function occupancyRoomLabel(group: Omit<RoomGuests, "roomIndexes">): string {
  const adults = `${group.adults} ${group.adults === 1 ? "adult" : "adults"}`;
  const children =
    group.children > 0
      ? `, ${group.children} ${group.children === 1 ? "child" : "children"}`
      : "";
  return group.rooms > 1
    ? `${group.rooms} rooms for ${adults}${children} each`
    : `Room for ${adults}${children}`;
}

/** One text when every room agrees. Otherwise each room's own text, with its guests. */
export function perRoomText(
  rooms: Array<{ label: string; text: string | null | undefined }>,
  missing = "not returned",
): string | null {
  const texts = rooms.map((room) => room.text?.trim() ?? "");
  if (texts.every((text) => !text)) return null;
  if (texts.every((text) => text.toLowerCase() === texts[0]!.toLowerCase())) return texts[0]!;
  return rooms
    .map((room, index) => `${room.label}: ${texts[index] || missing}`)
    .join(" · ");
}

/** Lines every room has stay as they are. A line only some rooms have names the room. */
function perRoomLines(rooms: Array<{ label: string; lines: unknown }>): string[] {
  const lists = rooms.map((room) =>
    Array.isArray(room.lines)
      ? room.lines.filter((line): line is string => typeof line === "string" && Boolean(line.trim()))
      : [],
  );
  const out: string[] = [];
  lists.forEach((list, index) => {
    for (const line of list) {
      const everywhere = lists.every((other) =>
        other.some((row) => row.trim().toLowerCase() === line.trim().toLowerCase()),
      );
      out.push(everywhere ? line : `${rooms[index]!.label}: ${line}`);
    }
  });
  return [...new Set(out)];
}

function joinedNames(values: unknown[]): string | null {
  const names = values.map(textOf);
  if (names.every((name) => !name)) return null;
  return same(names) ? names[0]! : names.map((name) => name || "Unnamed rate").join(" + ");
}

/**
 * Cancel facts for a stay booked as several rooms: refundable only when every room
 * is, and the earliest deadline. One room's terms never stand in for another's.
 */
export function strictestCancelFacts(
  rooms: Array<{ refundable?: unknown; cancel_deadline?: unknown }>,
): { refundable: boolean | null; cancel_deadline: string | null } {
  const refundable = rooms.some((room) => room.refundable === false)
    ? false
    : rooms.every((room) => room.refundable === true)
      ? true
      : null;
  const deadlines = rooms
    .map((room) => room.cancel_deadline)
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    .sort();
  return {
    refundable,
    cancel_deadline: refundable === false ? null : (deadlines[0] ?? null),
  };
}

/** Money that covers the stay only when every room's amount is added up. */
const SUMMED = {
  amount_before_tax: null,
  amount_after_tax: null,
  supplier_amount_after_tax: "supplier_currency",
  tax_amount: "tax_currency",
  fee_amount: "fee_currency",
} as const;
const LINE_LISTS = [
  "benefits",
  "rate_notes",
  "fee_lines",
  "room_extra_lines",
  "conditional_offers",
  "offers_not_applied",
];
/** True for the stay when it is true for any room. */
const ANY_ROOM = ["prepaid", "advance_purchase", "limited_availability"];
/** Belongs to one room. Read it from that room, never from the stay. */
const ROOM_ONLY = [
  "rate_key",
  "booking_key",
  "room_index",
  "room_description",
  "max_occupancy",
  "average_nightly_rate",
  "highest_nightly_rate",
  "per_room_cost",
  "cancel_penalty_amount",
  "cancel_penalty_currency",
];
/** The combined row's own fields. */
const COMBINED_ONLY = [
  "sabre_multi_occupancy",
  "sabre_occupancy_segments",
  "occupancy_per_room",
  "max_occupancy_per_room",
];

function isHotelFact(key: string): boolean {
  return /^(?:hotel_|sabre_hotel_)/.test(key) || ["supplier", "source", "shop_step"].includes(key);
}

function summedNightly(values: unknown[]): unknown {
  const lists = values.map((value) => (Array.isArray(value) ? value : []));
  const first = lists[0]!;
  const aligned =
    first.length > 0 &&
    lists.every(
      (list) =>
        list.length === first.length &&
        list.every(
          (night, index) =>
            typeof night?.amount === "number" &&
            night.start === first[index].start &&
            night.end === first[index].end &&
            night.currency === first[index].currency,
        ),
    );
  if (!aligned) return null;
  return first.map((night, index) => ({
    ...night,
    amount: roundMoney(lists.reduce((sum, list) => sum + list[index].amount, 0)),
  }));
}

function summedCommission(values: unknown[]): unknown {
  if (same(values.map((value) => value == null))) {
    const rows = values.map((value) => (value ?? {}) as Record<string, unknown>);
    if (values[0] == null) return null;
    const amounts = rows.map((row) => row.amount);
    return {
      ...(same(rows.map((row) => row.type)) ? rows[0] : { type: null, description: null }),
      percent: same(rows.map((row) => row.percent)) ? (rows[0]!.percent ?? null) : null,
      amount: amounts.every((amount): amount is number => typeof amount === "number")
        ? roundMoney(amounts.reduce((sum, amount) => sum + amount, 0))
        : null,
    };
  }
  return null;
}

/** Stay-level facts: added up, true for every room, or left empty. Never one room's. */
function combinedRaw(rooms: OccupancyRoomRate[]): Record<string, unknown> {
  const raws = rooms.map((room) => room.quote.raw ?? {});
  const labels = rooms.map((room) => occupancyRoomLabel(room.group));
  const out: Record<string, unknown> = {};
  for (const key of new Set(raws.flatMap((raw) => Object.keys(raw)))) {
    if (COMBINED_ONLY.includes(key)) continue;
    const values = raws.map((raw) => raw[key]);
    if (isHotelFact(key)) {
      out[key] = values.find((value) => value != null) ?? null;
    } else if (key in SUMMED) {
      const currencyKey = SUMMED[key as keyof typeof SUMMED];
      const addable =
        values.every((value) => typeof value === "number" && Number.isFinite(value)) &&
        (!currencyKey || same(raws.map((raw) => raw[currencyKey])));
      out[key] = addable
        ? roundMoney((values as number[]).reduce((sum, value) => sum + value, 0))
        : null;
    } else if (LINE_LISTS.includes(key)) {
      out[key] = perRoomLines(labels.map((label, i) => ({ label, lines: values[i] })));
    } else if (ANY_ROOM.includes(key)) {
      out[key] = values.includes(true) ? true : same(values) ? (values[0] ?? null) : null;
    } else if (key === "price_checked") {
      out[key] = values.every((value) => value === true);
    } else if (key === "rate_plan_name" || key === "programme") {
      out[key] = joinedNames(values);
    } else if (key === "guarantee_rule") {
      out[key] = perRoomText(labels.map((label, i) => ({ label, text: textOf(values[i]) })));
    } else if (key === "nightly_rates") {
      out[key] = summedNightly(values);
    } else if (key === "commission") {
      out[key] = summedCommission(values);
    } else {
      out[key] = !ROOM_ONLY.includes(key) && same(values) ? (values[0] ?? null) : null;
    }
  }
  return {
    ...out,
    rooms_shopped: rooms.reduce((sum, room) => sum + room.group.rooms, 0),
    ...strictestCancelFacts(raws),
  };
}

function segmentRow(room: OccupancyRoomRate): Record<string, unknown> {
  const { group, quote } = room;
  const raw = quote.raw ?? {};
  const max = raw.max_occupancy;
  return {
    room_indexes: group.roomIndexes,
    adults: group.adults,
    children: group.children,
    rooms: group.rooms,
    guests: Math.max(1, group.adults) + Math.max(0, group.children),
    max_occupancy:
      typeof max === "number" && Number.isFinite(max) && max >= 1 ? Math.floor(max) : null,
    label: formatOccupancyShopLabel({ ...group, occupancies: [] }),
    room_name: quote.room_name ?? null,
    cost_internal: quoteCost(quote),
    rate_key: textOf(raw.rate_key) || null,
    rate_plan_code: textOf(raw.rate_plan_code) || null,
    cancellation_summary: quote.cancellation_summary ?? null,
    board: quote.board ?? null,
    payment_summary: quote.payment_summary ?? null,
    bed_type: textOf(raw.bed_type) || null,
    payment_timing: textOf(raw.payment_timing) || null,
    ...(textOf(raw.booking_key) ? { booking_key: textOf(raw.booking_key) } : {}),
    inclusions: quote.inclusions ?? [],
    /** Everything the supplier returned for this room. Hotel facts stay on the row. */
    room_raw: Object.fromEntries(Object.entries(raw).filter(([key]) => !isHotelFact(key))),
  };
}

/** One stay row from rooms with their own rates. The total is the rooms added up. */
export function combineOccupancyRooms(rooms: OccupancyRoomRate[]): RawRateInput {
  const first = rooms[0]!.quote;
  const labelled = (pick: (quote: RawRateInput) => string | null | undefined) =>
    rooms.map((room) => ({ label: occupancyRoomLabel(room.group), text: pick(room.quote) }));
  const segments = rooms.map(segmentRow);
  return {
    property_id: first.property_id ?? null,
    property_name: first.property_name ?? null,
    room_name: rooms
      .map(({ group, quote }) => {
        const name = quote.room_name?.trim() || "Room";
        return group.rooms > 1 ? `${group.rooms} x ${name}` : name;
      })
      .join(" + "),
    board: perRoomText(labelled((quote) => quote.board), "Room only"),
    check_in: first.check_in,
    check_out: first.check_out,
    currency: first.currency,
    cost_internal: roundMoney(rooms.reduce((sum, room) => sum + quoteCost(room.quote), 0)),
    rate_source_code: first.rate_source_code,
    inclusions: perRoomLines(
      rooms.map((room) => ({
        label: occupancyRoomLabel(room.group),
        lines: room.quote.inclusions,
      })),
    ),
    cancellation_summary: perRoomText(labelled((quote) => quote.cancellation_summary)),
    payment_summary: perRoomText(labelled((quote) => quote.payment_summary)),
    availability_status: "available",
    raw: withSupplierRate(
      {
        ...combinedRaw(rooms),
        sabre_multi_occupancy: true,
        occupancy_per_room: segments.map((row) => row.guests),
        max_occupancy_per_room: segments.map((row) => row.max_occupancy),
        sabre_occupancy_segments: segments,
      },
      rooms.map((room) => supplierRateFromRaw(room.quote.raw)),
    ),
  };
}

/**
 * The rooms inside a combined row, each as its own rate. Null for an ordinary row.
 * Rows saved before room_raw existed still give each room's price, key, and terms.
 */
export function occupancyRoomsOf(
  option: NormalizedRateOption,
): Array<{ group: RoomGuests; quote: NormalizedRateOption }> | null {
  const raw = option.raw ?? {};
  const rows = raw.sabre_occupancy_segments;
  if (raw.sabre_multi_occupancy !== true || !Array.isArray(rows) || rows.length < 2) return null;
  const hotel = Object.fromEntries(Object.entries(raw).filter(([key]) => isHotelFact(key)));
  const supplier = supplierRateFromRaw(raw);
  const count = (value: unknown, least: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(least, Math.floor(value)) : least;
  return rows.map((value, index) => {
    const row = (value ?? {}) as Record<string, unknown>;
    const own = (row.room_raw ?? {}) as Record<string, unknown>;
    return {
      group: {
        adults: count(row.adults, 1),
        children: count(row.children, 0),
        rooms: count(row.rooms, 1),
        roomIndexes: Array.isArray(row.room_indexes) ? row.room_indexes : [index + 1],
      },
      quote: {
        ...option,
        room_name: textOf(row.room_name) || `Room ${index + 1}`,
        board: textOf(row.board) || null,
        cost_internal: typeof row.cost_internal === "number" ? row.cost_internal : 0,
        inclusions: Array.isArray(row.inclusions) ? row.inclusions : [],
        cancellation_summary: textOf(row.cancellation_summary) || null,
        payment_summary: textOf(row.payment_summary) || null,
        raw: withSupplierRate(
          {
            ...hotel,
            bed_type: row.bed_type ?? null,
            payment_timing: row.payment_timing ?? null,
            rate_plan_code: row.rate_plan_code ?? null,
            ...own,
            // The row's key moves when a price check renews it.
            rate_key: row.rate_key ?? null,
            ...(row.booking_key ? { booking_key: row.booking_key } : {}),
          },
          Array.isArray(supplier) ? (supplier[index] ?? null) : null,
        ),
      },
    };
  });
}

export type MergeOccupancyShopResult =
  | {
      ok: true;
      quotes: RawRateInput[];
      groupCount: number;
    }
  | {
      ok: false;
      emptyLabels: string[];
    };

type RoomShop = { group: SabreOccupancyShopGroup; quotes: RawRateInput[] };

function planKey(quote: RawRateInput): string {
  const raw = quote.raw ?? {};
  return [
    textOf(raw.rate_plan_name) || textOf(raw.rate_plan_code),
    quote.board,
    raw.refundable === true ? "refundable" : raw.refundable === false ? "non-refundable" : "",
  ]
    .map((part) => textOf(part).toLowerCase())
    .join("|");
}

function roomKey(quote: RawRateInput): string {
  const raw = quote.raw ?? {};
  return [quote.room_name, raw.bed_type, raw.room_view]
    .map((part) => textOf(part).toLowerCase())
    .join("|");
}

/**
 * The rate for another room that best goes with this one: same room and plan, then the
 * same plan, then the same refund rule. Quotes are cheapest first, so ties take the lowest.
 */
function partnerFor(quote: RawRateInput, quotes: RawRateInput[]): RawRateInput {
  const samePlan = quotes.filter((row) => planKey(row) === planKey(quote));
  return (
    samePlan.find((row) => roomKey(row) === roomKey(quote)) ??
    samePlan[0] ??
    quotes.find(
      (row) =>
        (row.raw?.refundable ?? null) === (quote.raw?.refundable ?? null) &&
        roomKey(row) === roomKey(quote),
    ) ??
    quotes.find((row) => (row.raw?.refundable ?? null) === (quote.raw?.refundable ?? null)) ??
    quotes[0]!
  );
}

/**
 * Rows for a stay whose rooms have different guests, from one Sabre shop per room type
 * of guests. Every returned rate appears at least once, next to the closest rate for the
 * other rooms, plus the cheapest total. Each row keeps every room's own rate.
 */
export function mergeSabreOccupancyShopQuotes(
  groups: RoomShop[],
): MergeOccupancyShopResult {
  const emptyLabels = groups
    .filter((row) => row.quotes.length === 0)
    .map((row) => formatOccupancyShopLabel(row.group));
  if (emptyLabels.length > 0) {
    return { ok: false, emptyLabels };
  }

  if (groups.length <= 1) {
    return {
      ok: true,
      quotes: groups[0]?.quotes ?? [],
      groupCount: groups.length,
    };
  }

  const shops = groups.map((row) => ({
    group: row.group,
    quotes: row.quotes
      .filter((quote) => Number.isFinite(quoteCost(quote)) && quoteCost(quote) > 0)
      .sort((a, b) => quoteCost(a) - quoteCost(b)),
  }));
  if (shops.some((shop) => shop.quotes.length === 0)) {
    return { ok: true, quotes: [], groupCount: groups.length };
  }

  const combos = new Map<string, RawRateInput[]>();
  const add = (quotes: RawRateInput[]) => {
    if (!same(quotes.map((quote) => quote.currency))) return;
    const key = quotes.map((quote, i) => shops[i]!.quotes.indexOf(quote)).join("|");
    if (!combos.has(key)) combos.set(key, quotes);
  };
  add(shops.map((shop) => shop.quotes[0]!));
  shops.forEach((shop, index) => {
    for (const quote of shop.quotes) {
      add(shops.map((other, i) => (i === index ? quote : partnerFor(quote, other.quotes))));
    }
  });

  const merged = [...combos.values()]
    .map((quotes) =>
      combineOccupancyRooms(quotes.map((quote, i) => ({ group: shops[i]!.group, quote }))),
    )
    .sort((a, b) => quoteCost(a) - quoteCost(b))
    .slice(0, MAX_MERGED_QUOTES);

  return {
    ok: true,
    quotes: merged,
    groupCount: groups.length,
  };
}
