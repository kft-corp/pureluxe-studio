import {
  findActivePropertyById,
  listActiveContractOffersForStay,
  listActiveContractedRatesOverlappingStay,
  listActivePropertyContractsForProperty,
  listActiveRateAddonsForStay,
  type PropertyContract,
  type PropertyContractedRate,
} from "@pureluxe/db";
import { rateMessages } from "@pureluxe/shared";

import {
  cancellationSummaryForStay,
  contractCancelDeadline,
  paymentSummaryFromPolicies,
} from "../offline/contract-cancellation";
import {
  conditionalContractBenefitLines,
  includedContractBenefitItems,
} from "../offline/contract-benefits";
import {
  contractAllowedForMarket,
  listPricableRoomCategories,
  offersNotAppliedLines,
  priceContractedRoom,
  stayNights,
} from "../pricing";
import type { RawRateInput } from "../results";
import type { AdapterContext, AdapterResult } from "./types";

function stringInclusions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function contractedBoardLabel(board: string | null): string | null {
  const raw = board?.trim();
  if (!raw) return null;
  const key = raw.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (key === "ro" || key === "room only" || key === "roomonly") return "Room only";
  if (
    key === "bb" ||
    key === "bed and breakfast" ||
    key === "breakfast" ||
    key === "b&b"
  ) {
    return "Breakfast";
  }
  if (key === "hb" || key === "half board") return "Half board";
  if (key === "fb" || key === "full board") return "Full board";
  if (key === "ai" || key === "all inclusive" || key === "allinclusive") {
    return "All inclusive";
  }
  return raw;
}

function contractedPlanName(
  contract: PropertyContract | null,
  notes: string | null | undefined,
): string | null {
  const name = contract?.name?.trim();
  if (name) return name;
  const note = notes?.trim();
  return note || null;
}

function benefitLines(
  rate: PropertyContractedRate,
  contract: PropertyContract | null,
  stayNightCount: number,
): string[] {
  const listed = [
    ...stringInclusions(rate.inclusions),
    ...includedContractBenefitItems(contract, stayNightCount),
  ];
  const flags = [
    rate.includes_breakfast ? "Breakfast" : null,
    rate.includes_lunch ? "Lunch" : null,
    rate.includes_dinner ? "Dinner" : null,
    rate.includes_transfer ? "Transfers" : null,
    rate.includes_green_tax ? "Green tax" : null,
  ].filter((item): item is string => Boolean(item));
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const line of [...listed, ...flags]) {
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(line);
  }
  return unique;
}

/** One representative rate row per room category (for occupancy / board flags). */
function representativeRate(
  rates: PropertyContractedRate[],
  roomCategory: string | null,
): PropertyContractedRate | null {
  const matching = rates.filter(
    (rate) => (rate.room_category ?? null) === roomCategory,
  );
  if (matching.length === 0) return null;
  matching.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  return matching[0] ?? null;
}

/**
 * Layer 1 offline_contracted: one all-in quote per room category the party fits,
 * priced night-by-night across seasons with rooms, children, extras, offers and tax.
 */
export async function searchOfflineContracted(
  ctx: AdapterContext,
): Promise<AdapterResult> {
  const { request } = ctx;
  const propertyId = request.property_id;

  if (!propertyId) {
    return {
      source: "offline_contracted",
      status: "empty",
      quotes: [],
      message: "No property_id — cannot load contracted rate.",
    };
  }

  const rates =
    ctx.contracted_rates && ctx.contracted_rates.length > 0
      ? ctx.contracted_rates
      : await listActiveContractedRatesOverlappingStay({
          property_id: propertyId,
          check_in: request.check_in,
          check_out: request.check_out,
        });

  if (rates.length === 0) {
    return {
      source: "offline_contracted",
      status: "empty",
      quotes: [],
      message: rateMessages.error.contractedStayNotCovered,
    };
  }

  const categories = listPricableRoomCategories(
    rates,
    request.check_in,
    request.check_out,
  );

  if (categories.length === 0) {
    return {
      source: "offline_contracted",
      status: "empty",
      quotes: [],
      message: rateMessages.error.contractedNightsNotCovered,
    };
  }

  const [property, contracts, addons, offers] = await Promise.all([
    findActivePropertyById(propertyId),
    listActivePropertyContractsForProperty(propertyId),
    listActiveRateAddonsForStay({
      property_id: propertyId,
      check_in: request.check_in,
      check_out: request.check_out,
    }),
    listActiveContractOffersForStay({
      property_id: propertyId,
      check_in: request.check_in,
      check_out: request.check_out,
    }),
  ]);

  const byContractId = new Map(
    contracts.map((contract) => [contract.id, contract]),
  );
  const adults = request.adults > 0 ? request.adults : 2;
  const children = request.children ?? 0;
  const infants = Math.max(0, request.infants ?? 0);
  const rooms = request.rooms && request.rooms > 0 ? request.rooms : 1;
  const clientMarkets = request.client_market_codes ?? [];
  const stayNightCount = stayNights(request.check_in, request.check_out).length;

  const quotes: RawRateInput[] = [];
  let hiddenOccupancy = 0;
  let hiddenMarket = 0;
  let occupancyUnknown = 0;

  for (const category of categories) {
    const roomCategory = category || null;
    const rate = representativeRate(rates, roomCategory);
    if (!rate) continue;

    const contract: PropertyContract | null = rate.contract_id
      ? (byContractId.get(rate.contract_id) ?? null)
      : null;

    if (
      contract &&
      !contractAllowedForMarket(contract.market_codes, clientMarkets)
    ) {
      hiddenMarket += 1;
      continue;
    }

    const priced = priceContractedRoom({
      rates,
      rate,
      contract,
      addons,
      offers,
      check_in: request.check_in,
      check_out: request.check_out,
      adults,
      children,
      infants,
      rooms,
      child_ages: request.child_ages,
      room_occupancies: request.room_occupancies,
      client_market_codes: clientMarkets,
    });

    if (priced.status === "hidden") {
      if (priced.reason === "occupancy") hiddenOccupancy += 1;
      if (priced.reason === "market") hiddenMarket += 1;
      continue;
    }

    const price = priced.price;
    if (price.occupancy_limits_unknown) occupancyUnknown += 1;
    const offerNames = price.applied_offers.map((offer) => offer.name);
    const rateBenefits = benefitLines(rate, contract, stayNightCount);
    const inclusions = [
      ...rateBenefits,
      ...offerNames.filter(
        (name) =>
          !rateBenefits.some(
            (line) => line.toLowerCase() === name.toLowerCase(),
          ),
      ),
    ];
    const conditionalOffers = conditionalContractBenefitLines(
      contract,
      stayNightCount,
    );
    const offersNotApplied = offersNotAppliedLines({
      offers,
      room_category: roomCategory,
      check_in: request.check_in,
      check_out: request.check_out,
      contract_id: rate.contract_id,
    });

    const planName = contractedPlanName(contract, rate.notes);
    const paymentSummary = paymentSummaryFromPolicies(contract?.policies);

    quotes.push({
      property_id: propertyId,
      property_name: property?.name ?? null,
      room_name: rate.room_category,
      board: contractedBoardLabel(rate.board),
      check_in: request.check_in,
      check_out: request.check_out,
      currency: rate.currency,
      cost_internal: price.cost_internal,
      rate_source_code: "offline_contracted",
      inclusions,
      cancellation_summary: cancellationSummaryForStay(
        contract?.policies,
        price.seasons,
      ),
      payment_summary: paymentSummary,
      availability_status: "available",
      raw: {
        contracted_rate_ids: price.rate_ids,
        contract_id: price.contract_id,
        rate_plan_name: planName,
        benefits: inclusions,
        conditional_offers: conditionalOffers,
        offers_not_applied: offersNotApplied,
        tax_amount: price.tax,
        tax_currency: rate.currency,
        taxes_included: contract?.taxes_included ?? null,
        tax_inclusive: contract?.taxes_included ?? null,
        cancel_deadline: contractCancelDeadline(
          contract?.policies,
          request.check_in,
          price.seasons,
        ),
        rate_terms: rate.notes?.trim() || null,
        room_description: rate.notes?.trim() || null,
        rate_basis: rate.rate_basis,
        cost_unit: rate.cost_unit,
        /** Package / row amount before extra nights (DMC sheet “package total”). */
        package_amount: Number(rate.cost_amount),
        package_nights: rate.package_nights,
        extra_night_amount:
          rate.extra_night_amount == null ? null : Number(rate.extra_night_amount),
        season_codes: price.seasons,
        nights: price.nights,
        rooms: price.rooms,
        adults: price.adults,
        children: price.children,
        infants: price.infants,
        occupancy_limits_unknown: price.occupancy_limits_unknown,
        party_rooms: price.party_rooms,
        pricing_scope: price.scope,
        per_room: price.per_room,
        room_only: price.room_only,
        room_cost: price.room_cost,
        occupancy_extras: price.occupancy_extras,
        mandatory_extras: price.mandatory_extras,
        offers_discount: price.offers_discount,
        service_charge: price.service_charge,
        tax: price.tax,
        tax_percentage: contract?.tax_pct ?? null,
        applied_offers: price.applied_offers,
        applied_extras: price.applied_extras,
        child_ages_assumed: price.child_ages_assumed,
        needs_child_ages: price.needs_child_ages,
        base_adults: rate.base_adults,
        base_children: rate.base_children,
        max_adults: rate.max_adults,
        max_children: rate.max_children,
        max_occupancy: rate.max_occupancy ?? null,
        notes: rate.notes,
      },
    });
  }

  if (quotes.length === 0) {
    const crowded = rooms === 1 && adults + children >= 4;
    const occupancyMessage =
      hiddenOccupancy > 0
        ? crowded
          ? rateMessages.error.contractedOccupancyNoFitCrowded
          : rateMessages.error.contractedOccupancyNoFit
        : null;
    const marketMessage =
      hiddenMarket > 0
        ? `${hiddenMarket} rate${hiddenMarket === 1 ? "" : "s"} hidden — market does not match the client.`
        : null;

    return {
      source: "offline_contracted",
      status: "empty",
      quotes: [],
      message:
        occupancyMessage ??
        marketMessage ??
        "No contracted rate covers this stay for the party.",
    };
  }

  const notes: string[] = [];
  if (hiddenOccupancy > 0) {
    notes.push(
      `${hiddenOccupancy} room${hiddenOccupancy === 1 ? "" : "s"} left out — the party does not fit`,
    );
  }
  if (hiddenMarket > 0) {
    notes.push(
      `${hiddenMarket} rate${hiddenMarket === 1 ? "" : "s"} left out — other market only`,
    );
  }
  if (occupancyUnknown > 0) {
    notes.push(rateMessages.warn.contractedOccupancyUnknown);
  }
  if (quotes.some((quote) => quote.raw?.needs_child_ages === true)) {
    notes.push(
      "Child ages change the price on this contract — confirm ages if not already set",
    );
  } else if (quotes.some((quote) => quote.raw?.child_ages_assumed === true)) {
    notes.push("Child rate assumed (ages not on file)");
  }

  return {
    source: "offline_contracted",
    status: "ok",
    quotes,
    message:
      notes.length > 0
        ? `${notes
            .map((note) => note.trim().replace(/\.+$/g, ""))
            .filter(Boolean)
            .join(". ")}.`
        : undefined,
  };
}
