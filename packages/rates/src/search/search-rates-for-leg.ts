import {
  findActivePropertyById,
  getRateSourcesSetting,
  isRateSourceEnabled,
  listActiveNegotiatedRateCodes,
  listActivePropertyContractsForProperty,
  listActiveWholesalersForProfile,
} from "@pureluxe/db";
import { rateMessages } from "@pureluxe/shared";

import { runAdapterPlan } from "../adapters";
import { checkOfflineAvailability } from "../offline";
import { listPricableRoomCategories } from "../pricing";
import type { AdapterPlan } from "../resolve";
import { matchRatePrograms } from "./match-rate-programs";
import {
  buildAdapterPlan,
  resolveDestinationProfile,
  resolveRoutingLayer,
  type ResolvedRouting,
} from "../resolve";
import {
  buildSearchRatesResult,
  normalizeRate,
  rankAndRecommend,
} from "../results";
import type { AdapterResult } from "../adapters/types";
import type {
  NormalizedRateOption,
  RateRoutingMeta,
  SearchRatesRequest,
  SearchRatesResult,
} from "../types";

function isOfflineSource(code: string): boolean {
  return code === "offline_manual" || code === "offline_contracted";
}

function joinTeamNotes(
  ...parts: Array<string | null | undefined>
): string | null {
  const notes = parts
    .map((part) => part?.trim().replace(/\.{2,}$/g, "."))
    .filter((part): part is string => Boolean(part));
  const text = [...new Set(notes)]
    .join(" ")
    .replace(/\.\s+\./g, ".");
  return text || null;
}

/** Prefer timeout / auth / bad-code style notes over generic empty copy. */
function pickAdapterTeamMessage(results: AdapterResult[]): string | null {
  const messages = results
    .map((row) => row.message?.trim())
    .filter((msg): msg is string => Boolean(msg));
  if (messages.length === 0) return null;

  const rank = (msg: string): number => {
    if (/timed out/i.test(msg)) return 0;
    if (/invalid or reversed|stay dates are invalid|past that limit/i.test(msg)) {
      return 1;
    }
    if (/sign-in|credentials/i.test(msg)) return 1;
    if (
      /invalid or inactive|isn't mapped|GDS code|don't have live rates|can't pull live rates/i.test(
        msg,
      )
    ) {
      return 2;
    }
    if (/temporarily unavailable/i.test(msg)) return 3;
    if (/rejected this rate search/i.test(msg)) return 4;
    if (/No live GDS rates/i.test(msg)) return 5;
    if (/No special negotiated/i.test(msg)) return 6;
    return 7;
  };

  return [...messages].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Heads-ups from successful adapters only (skip empty-adapter noise). */
function pickOkAdapterMessages(results: AdapterResult[]): string | null {
  const messages = results
    .filter((row) => row.status === "ok")
    .map((row) => row.message?.trim())
    .filter((msg): msg is string => Boolean(msg));
  if (messages.length === 0) return null;
  return [...new Set(messages)].join(" ");
}

/**
 * After offline quotes, run availability check and annotate options.
 */
async function applyOfflineAvailability(
  options: NormalizedRateOption[],
  request: SearchRatesRequest,
  setting: Awaited<ReturnType<typeof getRateSourcesSetting>>,
): Promise<NormalizedRateOption[]> {
  const next: NormalizedRateOption[] = [];
  let cached:
    | Awaited<ReturnType<typeof checkOfflineAvailability>>
    | null = null;

  for (const option of options) {
    if (!isOfflineSource(option.rate_source_code)) {
      next.push(option);
      continue;
    }

    const check: Awaited<ReturnType<typeof checkOfflineAvailability>> =
      cached ??
      (await checkOfflineAvailability({
        property_id: option.property_id ?? request.property_id,
        check_in: request.check_in,
        check_out: request.check_out,
        setting,
        adults: request.adults,
        children: request.children,
        rooms: request.rooms,
        child_ages: request.child_ages,
        currency: request.currency,
      }));
    cached = check;

    // Keep the contracted / pasted room. A live gap is a check result, not sold out.
    next.push({
      ...option,
      raw: {
        ...option.raw,
        availability_check: check.status,
        availability_message: check.message,
      },
    });
  }

  return next;
}

/**
 * Main Rate Layer entry: profile → layer → plan → adapters → normalize → rank.
 * Always returns the same SearchRatesResult envelope (null / [] when empty).
 */
export async function searchRatesForLeg(
  request: SearchRatesRequest,
): Promise<SearchRatesResult> {
  const setting = await getRateSourcesSetting();
  const destination = await resolveDestinationProfile(request.destination_text);

  const resolved = await resolveRoutingLayer({
    property_id: request.property_id,
    check_in: request.check_in,
    check_out: request.check_out,
    profile: destination.profile,
  });

  const property = request.property_id
    ? await findActivePropertyById(request.property_id)
    : null;
  const contracts = property
    ? await listActivePropertyContractsForProperty(property.id)
    : [];
  const contractedHotel = contracts.length > 0 || resolved.contracted_rates.length > 0;
  const contractOnly = property?.live_rates_enabled === false;
  const compareGds = request.compare_gds === true && !contractOnly;
  const layer1Stay =
    resolved.layer === 1 && resolved.contracted_rates.length > 0;

  const wholesalers = destination.profile
    ? await listActiveWholesalersForProfile(destination.profile.id)
    : [];

  const basePlan = buildAdapterPlan({
    routing: resolved,
    setting,
    wholesalers,
  });

  // Covered contracted stay stays on the contract. A dates/nights miss uses
  // Layer 2–4. A hotel with live rates switched off never shops GDS.
  const contractedOnlyPlan: AdapterPlan | null =
    contractOnly || (layer1Stay && !compareGds)
      ? {
          ...basePlan,
          steps: [{ source: "offline_contracted", role: "primary" }],
          requires_offline_paste: false,
        }
      : null;

  const planSource = contractedOnlyPlan ?? basePlan;
  const plan =
    request.include_negotiated === false
      ? {
          ...planSource,
          steps: planSource.steps.filter(
            (step) => step.source !== "gds_negotiated",
          ),
        }
      : planSource;

  const needsNegotiated = plan.steps.some(
    (step) => step.source === "gds_negotiated" || step.source === "gds_public",
  );
  const activeNegotiatedCodes = needsNegotiated
    ? await listActiveNegotiatedRateCodes()
    : [];

  const programmeMatch = matchRatePrograms(
    request.rate_programs,
    activeNegotiatedCodes,
  );
  const negotiated_rate_codes = programmeMatch.matched;
  const programmeNote =
    needsNegotiated &&
    request.include_negotiated !== false &&
    programmeMatch.unmatched.length > 0
      ? rateMessages.error.rateProgrammesUnknown(programmeMatch.unmatched)
      : null;

  const ran = await runAdapterPlan(plan, {
    request,
    contracted_rates: resolved.contracted_rates,
    wholesalers,
    negotiated_rate_codes,
  });

  let quotes = ran.quotes;
  let results = ran.results;
  let compareProgrammeNote = programmeNote;
  let fallbackRouting: ResolvedRouting | null = null;

  const contractedQuoted = quotes.some(
    (quote) => quote.rate_source_code === "offline_contracted",
  );
  const nightsMiss =
    layer1Stay &&
    listPricableRoomCategories(
      resolved.contracted_rates,
      request.check_in,
      request.check_out,
    ).length === 0;

  if (
    contractedHotel &&
    !contractOnly &&
    layer1Stay &&
    !contractedQuoted &&
    nightsMiss
  ) {
    fallbackRouting = await resolveRoutingLayer({
      property_id: null,
      check_in: request.check_in,
      check_out: request.check_out,
      profile: destination.profile,
    });
    const fallbackSource = buildAdapterPlan({
      routing: fallbackRouting,
      setting,
      wholesalers,
    });
    const fallbackPlan =
      request.include_negotiated === false
        ? {
            ...fallbackSource,
            steps: fallbackSource.steps.filter(
              (step) => step.source !== "gds_negotiated",
            ),
          }
        : fallbackSource;
    const fallbackNeedsNegotiated = fallbackPlan.steps.some(
      (step) => step.source === "gds_negotiated" || step.source === "gds_public",
    );
    const fallbackCodes = fallbackNeedsNegotiated
      ? await listActiveNegotiatedRateCodes()
      : [];
    const fallbackMatch = matchRatePrograms(
      request.rate_programs,
      fallbackCodes,
    );
    const fallbackRan = await runAdapterPlan(fallbackPlan, {
      request,
      contracted_rates: [],
      wholesalers,
      negotiated_rate_codes: fallbackMatch.matched,
    });
    quotes = [...quotes, ...fallbackRan.quotes];
    results = [...results, ...fallbackRan.results];
    ran.needs_paste = ran.needs_paste || fallbackRan.needs_paste;
    ran.had_stub = ran.had_stub || fallbackRan.had_stub;
    if (
      fallbackNeedsNegotiated &&
      request.include_negotiated !== false &&
      fallbackMatch.unmatched.length > 0
    ) {
      compareProgrammeNote = rateMessages.error.rateProgrammesUnknown(
        fallbackMatch.unmatched,
      );
    }
  }

  const alreadyShoppedGds = results.some(
    (result) =>
      result.source === "gds_public" || result.source === "gds_negotiated",
  );
  if (compareGds && contractedHotel && !alreadyShoppedGds) {
    const gdsSteps: AdapterPlan["steps"] = [];
    if (isRateSourceEnabled(setting, "gds_public")) {
      gdsSteps.push({ source: "gds_public", role: "primary" });
    }
    if (
      request.include_negotiated !== false &&
      isRateSourceEnabled(setting, "gds_negotiated")
    ) {
      gdsSteps.push({ source: "gds_negotiated", role: "primary" });
    }
    if (gdsSteps.length > 0) {
      const gdsPlan: AdapterPlan = {
        layer: resolved.layer,
        pattern: resolved.pattern,
        steps: gdsSteps,
        requires_offline_paste: false,
        in_peak_window: resolved.peak_windows.length > 0,
      };
      const gdsCodes = gdsSteps.some((step) => step.source === "gds_negotiated")
        ? await listActiveNegotiatedRateCodes()
        : [];
      const gdsMatch = matchRatePrograms(request.rate_programs, gdsCodes);
      const gdsRan = await runAdapterPlan(gdsPlan, {
        request,
        contracted_rates: [],
        wholesalers,
        negotiated_rate_codes: gdsMatch.matched,
      });
      quotes = [...quotes, ...gdsRan.quotes];
      results = [...results, ...gdsRan.results];
      if (
        gdsSteps.some((step) => step.source === "gds_negotiated") &&
        request.include_negotiated !== false &&
        gdsMatch.unmatched.length > 0
      ) {
        compareProgrammeNote = rateMessages.error.rateProgrammesUnknown(
          gdsMatch.unmatched,
        );
      }
    }
  }

  const routingSource = fallbackRouting ?? resolved;
  const routing: RateRoutingMeta = {
    layer: routingSource.layer,
    pattern: routingSource.pattern,
    destination_type: routingSource.destination_type,
    destination_profile_id: routingSource.destination_profile_id,
    sources_tried: results.map((result) => result.source),
  };

  const normalizeDefaults = {
    check_in: request.check_in,
    check_out: request.check_out,
    currency: request.currency ?? setting.default_currency,
    property_id: request.property_id ?? null,
  };

  const normalized = quotes.map((quote) =>
    normalizeRate(quote, normalizeDefaults),
  );
  const withAvailability = await applyOfflineAvailability(
    normalized,
    request,
    setting,
  );
  const availabilityNote =
    withAvailability
      .map((option) =>
        typeof option.raw?.availability_message === "string"
          ? option.raw.availability_message
          : null,
      )
      .find((note): note is string => Boolean(note?.trim())) ?? null;

  const ranked = rankAndRecommend(
    withAvailability,
    setting,
    routingSource.pattern,
  );

  if (ranked.length > 0) {
    return buildSearchRatesResult({
      status: "ok",
      options: ranked,
      routing,
      message: joinTeamNotes(
        pickOkAdapterMessages(results),
        compareProgrammeNote,
        availabilityNote,
        contractOnly ? rateMessages.warn.liveRatesOff : null,
      ),
      adapterResults: results,
    });
  }

  if (
    !contractedHotel &&
    (ran.needs_paste ||
      plan.requires_offline_paste ||
      resolved.pattern === "offline_only")
  ) {
    return buildSearchRatesResult({
      status: "consultant_required",
      options: [],
      routing,
      message: joinTeamNotes(
        rateMessages.error.offlineQuoteRequired,
        compareProgrammeNote,
      ),
      adapterResults: results,
    });
  }

  if (ran.had_stub) {
    return buildSearchRatesResult({
      status: "stub",
      options: [],
      routing,
      message: joinTeamNotes(
        pickAdapterTeamMessage(results) ??
          rateMessages.error.liveRatesUnavailable,
        compareProgrammeNote,
      ),
      adapterResults: results,
    });
  }

  return buildSearchRatesResult({
    status: "empty",
    options: [],
    routing,
    message: joinTeamNotes(
      contractedHotel && resolved.contracted_rates.length === 0
        ? rateMessages.warn.contractedSeasonGap
        : (pickAdapterTeamMessage(results) ?? rateMessages.error.noRatesFound),
      compareProgrammeNote,
      contractOnly ? rateMessages.warn.liveRatesOff : availabilityNote,
    ),
    adapterResults: results,
  });
}
