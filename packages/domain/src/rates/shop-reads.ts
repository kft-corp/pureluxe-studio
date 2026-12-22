import type { StoredRateSearch } from "@pureluxe/db";
import {
  AppError,
  isRateShopOpenForDraft,
  rateMessages,
} from "@pureluxe/shared";

import { requireAssignedTrip } from "../access/require-assigned-trip";
import { hotelNameMatch } from "../rate-helpers/room-match";
import {
  confirmedShownRowFromRaw,
  overlayConfirmedShownRow,
  shownTeamMcpRate,
  teamRateOptionFromNormalized,
} from "./mcp-rate-payload";
import { storedShopFingerprintIsCurrent } from "./rate-search-fingerprint";
import {
  listLatestStayRateSearches,
  listOpenStayRateSearches,
  loadStoredRateOption,
  shopIsOpenForDraft,
  storedShopHasConfirmedShownRows,
} from "../rate-helpers/rate-search-store";
import { getTripDetail } from "../trip/get-trip-detail";
import type { TripStaySnapshot } from "../trip/trip-detail";

const RATE_REF_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type RateShopReadStatus = "open" | "stale" | "expired" | "none";

export type RateShopStatusStay = {
  stay_leg_id: string | null;
  city: string | null;
  check_in: string | null;
  check_out: string | null;
  status: RateShopReadStatus;
  searched_at: string | null;
  adults: number | null;
  children: number | null;
  rooms: number | null;
  child_ages: number[];
  hotels: string[];
};

export type RateShopStatusResult = {
  status: RateShopReadStatus;
  stays: RateShopStatusStay[];
  message: string | null;
};

export type ExplainRateRefResult = {
  status: "found";
  rate_ref: string;
  stay_leg_id: string | null;
  hotel: string | null;
  room: Record<string, unknown>;
};

function agesFromMeta(meta: Record<string, unknown> | null | undefined): number[] {
  const raw = meta?.child_ages;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (age): age is number => typeof age === "number" && Number.isFinite(age) && age >= 0,
  );
}

function hotelsFromSearch(search: StoredRateSearch): string[] {
  const metaHotels = Array.isArray(search.event.meta?.hotels)
    ? search.event.meta.hotels.filter(
        (name): name is string => typeof name === "string" && Boolean(name.trim()),
      )
    : [];
  if (metaHotels.length > 0) return metaHotels;
  return [
    ...new Set(
      search.results
        .map((row) => row.property_name?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  ];
}

function shopForStay(
  shops: StoredRateSearch[],
  stay: TripStaySnapshot,
): StoredRateSearch | null {
  return (
    shops.find((shop) => shop.event.leg_id && shop.event.leg_id === stay.leg_id) ??
    shops.find((shop) => {
      const city = (stay.city ?? "").trim().toLowerCase();
      const dest = (shop.event.destination_text ?? "").trim().toLowerCase();
      return (
        shop.event.check_in === stay.check_in &&
        shop.event.check_out === stay.check_out &&
        Boolean(city) &&
        Boolean(dest) &&
        (city === dest || dest.includes(city) || city.includes(dest))
      );
    }) ??
    null
  );
}

function stayReadStatus(
  search: StoredRateSearch | null,
  openEventIds: Set<string>,
): RateShopReadStatus {
  if (!search) return "none";
  const searchedAt = search.event.created_at;
  if (!searchedAt || !isRateShopOpenForDraft(searchedAt)) return "expired";
  if (
    shopIsOpenForDraft(search) &&
    openEventIds.has(search.event.id) &&
    storedShopFingerprintIsCurrent(search) &&
    (search.results.length === 0 || storedShopHasConfirmedShownRows(search))
  ) {
    return "open";
  }
  return "stale";
}

function overallStatus(stays: RateShopStatusStay[]): RateShopReadStatus {
  if (stays.length === 0 || stays.every((stay) => stay.status === "none")) {
    return "none";
  }
  const shopped = stays.filter((stay) => stay.status !== "none");
  if (shopped.every((stay) => stay.status === "open")) return "open";
  if (shopped.every((stay) => stay.status === "expired")) return "expired";
  return "stale";
}

function statusMessage(status: RateShopReadStatus): string | null {
  if (status === "none") return rateMessages.error.shopStatusNone;
  if (status === "expired") return rateMessages.error.shopExpired;
  if (status === "stale") return rateMessages.error.shopCleared;
  return null;
}

function stayRow(
  stay: {
    leg_id: string | null;
    city: string | null;
    check_in: string | null;
    check_out: string | null;
  },
  search: StoredRateSearch | null,
  openEventIds: Set<string>,
): RateShopStatusStay {
  return {
    stay_leg_id: stay.leg_id,
    city: stay.city,
    check_in: search?.event.check_in ?? stay.check_in,
    check_out: search?.event.check_out ?? stay.check_out,
    status: stayReadStatus(search, openEventIds),
    searched_at: search?.event.created_at ?? null,
    adults: search?.event.adults ?? null,
    children: search?.event.children ?? null,
    rooms: search?.event.rooms ?? null,
    child_ages: search ? agesFromMeta(search.event.meta) : [],
    hotels: search ? hotelsFromSearch(search) : [],
  };
}

function shownText(shown: Record<string, unknown> | null, key: string): string | null {
  const value = shown?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function planLabel(search: StoredRateSearch, row: StoredRateSearch["results"][number]): string {
  const shown = confirmedShownRowFromRaw(row.raw);
  const room = shownText(shown, "room_name") ?? row.room_title?.trim() ?? "Room";
  const meal = shownText(shown, "meal") ?? shownText(shown, "board") ?? row.board;
  const rate =
    shownText(shown, "rate_label") ??
    shownText(shown, "programme") ??
    shownText(shown, "rate_source_label");
  return [room, meal, rate, row.id].filter(Boolean).join(" · ");
}

/** Current open-shop plans for one hotel. Used when a named plan is missing. */
export async function availableShopPlans(input: {
  tripId: string;
  hotel?: string | null;
  stayLegId?: string | null;
}): Promise<string | null> {
  const shops = await listOpenStayRateSearches(input.tripId);
  const stayShops = input.stayLegId
    ? shops.filter((shop) => shop.event.leg_id === input.stayLegId)
    : shops;
  const hotel = input.hotel?.trim() ?? "";
  const labels: string[] = [];
  for (const shop of stayShops.length > 0 ? stayShops : shops) {
    for (const row of shop.results) {
      if (hotel && !hotelNameMatch(row.property_name ?? "", hotel)) continue;
      labels.push(planLabel(shop, row));
      if (labels.length >= 12) return labels.join("; ");
    }
  }
  return labels.length > 0 ? labels.join("; ") : null;
}

function requireRateRef(rateRef: string | null | undefined): string {
  const value = rateRef?.trim() ?? "";
  if (!value) {
    throw new AppError({
      userMessage: rateMessages.error.rateRefRequired,
      code: "rates.rate_ref_required",
      status: 400,
    });
  }
  if (!RATE_REF_UUID.test(value)) {
    throw new AppError({
      userMessage: rateMessages.error.unknownRateRef,
      code: "trips.unknown_rate_ref",
      status: 409,
    });
  }
  return value;
}

function failStoredRateRef(
  stored: Awaited<ReturnType<typeof loadStoredRateOption>>,
  tripId: string,
): NonNullable<Awaited<ReturnType<typeof loadStoredRateOption>>> {
  if (!stored || (stored.tripId != null && stored.tripId !== tripId)) {
    throw new AppError({
      userMessage: rateMessages.error.unknownRateRef,
      code: "trips.unknown_rate_ref",
      status: 409,
    });
  }
  if (!stored.tripId) {
    throw new AppError({
      userMessage: rateMessages.error.researchRateRef,
      code: "trips.research_rate_ref",
      status: 409,
    });
  }
  if (!stored.shopOpen) {
    const expired =
      Boolean(stored.searchedAt) && !isRateShopOpenForDraft(stored.searchedAt!);
    throw new AppError({
      userMessage: expired
        ? rateMessages.error.shopExpired
        : rateMessages.error.shopCleared,
      code: expired ? "trips.shop_expired" : "trips.shop_stale",
      status: 409,
    });
  }
  return stored;
}

/** Shop freshness for later chats. Does not re-shop or return the room table. */
export async function readRateShopStatus(
  tripId: string,
  actor: { memberId: string },
): Promise<RateShopStatusResult> {
  await requireAssignedTrip(tripId, actor.memberId);
  const detail = await getTripDetail(tripId, actor);
  const [latest, open] = await Promise.all([
    listLatestStayRateSearches(tripId),
    listOpenStayRateSearches(tripId),
  ]);
  const openEventIds = new Set(open.map((shop) => shop.event.id));
  const stays =
    detail.stays.length > 0 ? detail.stays : detail.stay ? [detail.stay] : [];
  const rows: RateShopStatusStay[] =
    stays.length > 0
      ? stays.map((stay) =>
          stayRow(
            {
              leg_id: stay.leg_id ?? null,
              city: stay.city,
              check_in: stay.check_in,
              check_out: stay.check_out,
            },
            shopForStay(latest, stay),
            openEventIds,
          ),
        )
      : latest.map((search) =>
          stayRow(
            {
              leg_id: search.event.leg_id ?? null,
              city: search.event.destination_text ?? null,
              check_in: search.event.check_in ?? null,
              check_out: search.event.check_out ?? null,
            },
            search,
            openEventIds,
          ),
        );
  const status = overallStatus(rows);
  return {
    status,
    stays: rows,
    message: statusMessage(status),
  };
}

/** One stored shown row by rate_ref. Unknown, foreign, research, or aged refs fail. */
export async function explainRateRef(
  tripId: string,
  rateRef: string | null | undefined,
  actor: { memberId: string },
): Promise<ExplainRateRefResult> {
  await requireAssignedTrip(tripId, actor.memberId);
  const stored = failStoredRateRef(
    await loadStoredRateOption(requireRateRef(rateRef)),
    tripId,
  );
  const shown = confirmedShownRowFromRaw(stored.result.raw);
  if (!shown) {
    throw new AppError({
      userMessage: rateMessages.error.unknownRateRef,
      code: "trips.unknown_rate_ref",
      status: 409,
    });
  }
  const packed = overlayConfirmedShownRow(
    teamRateOptionFromNormalized(stored.option, stored.result.id),
    shown,
  );
  const room = shownTeamMcpRate({
    ...(packed as unknown as Record<string, unknown>),
    rate_ref: stored.result.id,
    stay_leg_id: stored.legId,
  });
  return {
    status: "found",
    rate_ref: stored.result.id,
    stay_leg_id: stored.legId,
    hotel: stored.result.property_name ?? stored.option.property_name ?? null,
    room,
  };
}

/** Load a current trip shop row for price check. Same fail rules as explain_ref. */
export async function loadOpenShopRateRef(
  tripId: string,
  rateRef: string,
): Promise<NonNullable<Awaited<ReturnType<typeof loadStoredRateOption>>>> {
  return failStoredRateRef(
    await loadStoredRateOption(requireRateRef(rateRef)),
    tripId,
  );
}
