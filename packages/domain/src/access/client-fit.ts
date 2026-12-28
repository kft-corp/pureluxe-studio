import type { HotelPriceTier, KbHotelGuideScoreFactors } from "@pureluxe/db";

import { hotelMessages, mcpMessages } from "@pureluxe/shared";

import { hotelFitEvidence } from "../rate-helpers/hotel-find-notes";
import type { StayMatchResult } from "../rate-helpers/hotel-stay-match";
import {
  isHotelFitPreference,
  meaningfulMobilityNotes,
} from "./planning-pack";
import type { TeamClientBrief } from "./team-desk";

export type ClientFitHint = {
  label: string;
  sentiment: "prefer" | "avoid" | "require" | "diet" | "mobility";
};

export type ClientFitKind =
  | "prefer"
  | "avoid"
  | "require"
  | "diet"
  | "mobility"
  | "occupancy"
  | "medication";

export type ClientFitStatus = "fits" | "watch" | "unconfirmed" | "none";

export type ClientFitItem = {
  kind: ClientFitKind;
  label: string;
};

/** Structured fit only. The host writes the advisor sentence. */
export type ClientFitResult = {
  status: ClientFitStatus;
  fits: ClientFitItem[];
  watch: ClientFitItem[];
  unconfirmed: ClientFitItem[];
};

/** Drop empty none-fit objects so area rows stay short. */
export function usefulPlaceFit(fit: ClientFitResult | null): ClientFitResult | null {
  if (!fit) return null;
  if (
    fit.status === "none" &&
    fit.fits.length === 0 &&
    fit.watch.length === 0 &&
    fit.unconfirmed.length === 0
  ) {
    return null;
  }
  return fit;
}

export type ClientPlanningContext = {
  selected: boolean;
  client_id: string | null;
  client_name: string | null;
  tier: string | null;
  hints: ClientFitHint[];
  note: string | null;
};

/** Party used to rank hotels, places, and rooms. Ages are child / infant ages when known. */
export type PlanningParty = {
  adults?: number;
  children?: number;
  ages?: number[];
};

export type ClientFitSlice = {
  client_selected: boolean;
  client_id: string | null;
  client_name: string | null;
  client_tier: string | null;
  client_note: string | null;
  party: {
    adults: number | null;
    children: number | null;
    ages: number[];
  };
};

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "room",
  "rooms",
  "hotel",
  "stay",
]);

function clean(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length >= 4 && !STOP.has(part));
}

function matchesText(text: string, label: string): boolean {
  const haystack = text.toLowerCase();
  const needle = label.toLowerCase();
  if (haystack.includes(needle)) return true;
  const parts = tokens(label);
  return parts.length > 0 && parts.some((part) => haystack.includes(part));
}

/** Diet confirms only on the full stored label, or every significant token. */
function matchesDietText(text: string, label: string): boolean {
  const haystack = text.toLowerCase();
  const needle = label.toLowerCase();
  if (haystack.includes(needle)) return true;
  const parts = tokens(label);
  return parts.length > 0 && parts.every((part) => haystack.includes(part));
}

function householdDietLines(brief: TeamClientBrief): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  const push = (value: string | null | undefined) => {
    const line = clean(value);
    if (!line) return;
    const key = line.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    lines.push(line);
  };
  for (const diet of brief.health?.dietary_restrictions ?? []) push(diet);
  for (const traveller of brief.travellers ?? []) {
    for (const diet of traveller.dietary_restrictions ?? []) push(diet);
  }
  return lines;
}

function hotelFitSentiment(
  value: string | null | undefined,
): "prefer" | "avoid" | "require" {
  return value === "avoid" || value === "require" || value === "prefer" ? value : "prefer";
}

/** Hotel prefs from the lead and every traveller still on this pack. */
function hotelFitPreferences(brief: TeamClientBrief): Array<{
  label: string;
  sentiment: "prefer" | "avoid" | "require";
}> {
  const seen = new Set<string>();
  const prefs: Array<{ label: string; sentiment: "prefer" | "avoid" | "require" }> = [];
  const push = (category: string, labelValue: string, sentimentValue: string) => {
    if (!isHotelFitPreference(category)) return;
    const label = clean(labelValue);
    if (!label) return;
    const sentiment = hotelFitSentiment(sentimentValue);
    const key = `${sentiment}:${label.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    prefs.push({ label, sentiment });
  };
  for (const pref of brief.preferences) push(pref.category, pref.label, pref.sentiment);
  for (const traveller of brief.travellers ?? []) {
    for (const pref of traveller.preferences ?? []) {
      push(pref.category, pref.label, pref.sentiment);
    }
  }
  return prefs;
}

/** Mobility notes from the lead and every traveller still on this pack. */
export function travellingMobilityNotes(brief: TeamClientBrief | null): string[] {
  if (!brief) return [];
  const seen = new Set<string>();
  const lines: string[] = [];
  const push = (value: string | null | undefined) => {
    const line = meaningfulMobilityNotes(value);
    if (!line) return;
    const key = line.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    lines.push(line);
  };
  push(brief.health?.mobility_notes);
  for (const traveller of brief.travellers ?? []) push(traveller.mobility_notes);
  return lines;
}

function travellingHasMedication(brief: TeamClientBrief | null): boolean {
  if (!brief) return false;
  if (brief.health?.medication_notes?.trim()) return true;
  return (brief.travellers ?? []).some((row) => Boolean(row.medication_notes?.trim()));
}

/** Preference, diet, and mobility labels used to rank hotels for the travelling party. */
export function prefHintsFromClientBrief(brief: TeamClientBrief | null): string[] {
  if (!brief) return [];
  const hints: string[] = [];
  for (const pref of hotelFitPreferences(brief)) {
    hints.push(pref.sentiment === "avoid" ? `avoid:${pref.label}` : pref.label);
  }
  for (const diet of householdDietLines(brief)) hints.push(diet);
  for (const mobility of travellingMobilityNotes(brief)) hints.push(mobility);
  return hints;
}

export function clientFitHintsFromBrief(brief: TeamClientBrief | null): ClientFitHint[] {
  if (!brief) return [];
  const hints: ClientFitHint[] = [];
  for (const pref of hotelFitPreferences(brief)) {
    // Flight seat / airline prefs stay off hotel fit (C6).
    hints.push({ label: pref.label, sentiment: pref.sentiment });
  }
  for (const diet of householdDietLines(brief)) {
    hints.push({ label: diet, sentiment: "diet" });
  }
  // Mobility is never labelled as diet. “No” / none is not a mobility need.
  for (const mobility of travellingMobilityNotes(brief)) {
    hints.push({ label: mobility, sentiment: "mobility" });
  }
  return hints;
}

/** VIP and VVIP default to the top hotel tier unless the advisor names a tier or hotel. */
export function hotelTierFromClientTier(slug: string | null | undefined): HotelPriceTier | null {
  const tier = slug?.trim().toLowerCase();
  if (tier === "vvip" || tier === "vip") return "Tier 1";
  return null;
}

function isMinorAge(age: number | null | undefined): boolean {
  return typeof age === "number" && Number.isFinite(age) && age >= 0 && age < 18;
}

/** Household party from the live planning pack. Lead counts as one adult unless under 18. */
export function partyFromClientBrief(brief: TeamClientBrief | null): PlanningParty {
  if (!brief) return {};
  const leadMinor = isMinorAge(brief.age_on_arrival);
  const travellerAdults = brief.travellers.filter((row) => row.party_role === "adult").length;
  const travellerChildren = brief.travellers.filter(
    (row) => row.party_role === "child" || row.party_role === "infant",
  ).length;
  return {
    adults: (leadMinor ? 0 : 1) + travellerAdults,
    children: (leadMinor ? 1 : 0) + travellerChildren,
    ages: childAgesFromClientBrief(brief),
  };
}

/** Child / infant ages on arrival from the planning pack. Omits unknown ages. */
export function childAgesFromClientBrief(brief: TeamClientBrief | null): number[] {
  if (!brief) return [];
  const ages: number[] = [];
  if (isMinorAge(brief.age_on_arrival)) ages.push(brief.age_on_arrival as number);
  for (const row of brief.travellers) {
    if (row.party_role !== "child" && row.party_role !== "infant") continue;
    if (typeof row.age_on_arrival === "number" && Number.isFinite(row.age_on_arrival)) {
      ages.push(row.age_on_arrival);
    }
  }
  return ages;
}

export type ResearchChildAges = {
  ages: number[];
  source: "stated" | "client_file" | "missing" | "none";
};

/**
 * Research shops have no trip stay. Stated ages win; pack ages fill when complete.
 * Missing ages stay missing so the shop can ask instead of pricing children as adults.
 */
export function resolveResearchChildAges(input: {
  children: number;
  stated?: number[] | null;
  brief?: TeamClientBrief | null;
}): ResearchChildAges {
  const children = Number.isInteger(input.children) ? Math.max(0, input.children) : 0;
  if (children <= 0) return { ages: [], source: "none" };

  const stated = (input.stated ?? []).filter(
    (age) => Number.isFinite(age) && age >= 0 && age <= 17,
  );
  if (stated.length >= children) {
    return { ages: stated.slice(0, children), source: "stated" };
  }

  const fromPack = childAgesFromClientBrief(input.brief ?? null);
  if (fromPack.length >= children) {
    return { ages: fromPack.slice(0, children), source: "client_file" };
  }

  return { ages: stated.length > 0 ? stated : fromPack, source: "missing" };
}

/** ISO nationality for market-limited rates. Empty when the pack has no 2-letter code. */
export function marketCodesFromClientBrief(brief: TeamClientBrief | null): string[] {
  const nationality = brief?.nationality?.trim().toUpperCase() ?? "";
  return nationality.length === 2 ? [nationality] : [];
}

/**
 * Stated party wins, then the open trip, then the research client pack.
 * Empty stated / trip values fall through so research can rank from the household.
 */
export function resolvePlanningParty(input: {
  stated?: PlanningParty | null;
  tripParty?: PlanningParty | null;
  brief?: TeamClientBrief | null;
}): PlanningParty {
  const fromBrief = partyFromClientBrief(input.brief ?? null);
  const adults =
    input.stated?.adults ?? input.tripParty?.adults ?? fromBrief.adults;
  const children =
    input.stated?.children ?? input.tripParty?.children ?? fromBrief.children;
  const ages =
    input.stated?.children === 0
      ? []
      : input.stated?.ages && input.stated.ages.length > 0
        ? input.stated.ages
        : input.tripParty?.ages && input.tripParty.ages.length > 0
          ? input.tripParty.ages
          : fromBrief.ages;
  return { adults, children, ages };
}

export function clientPlanningContext(brief: TeamClientBrief | null): ClientPlanningContext {
  if (!brief) {
    return {
      selected: false,
      client_id: null,
      client_name: null,
      tier: null,
      hints: [],
      note: mcpMessages.note.noClient,
    };
  }
  const hints = clientFitHintsFromBrief(brief);
  return {
    selected: true,
    client_id: brief.id,
    client_name: brief.display_name,
    tier: brief.tier.label,
    hints,
    note:
      hints.length > 0
        ? mcpMessages.note.curatedFor(brief.display_name)
        : mcpMessages.note.noFitNotes(brief.display_name),
  };
}

/** Short slice for later hotel / place / rates tools. Full pack stays on client_get. */
export function clientFitSlice(
  brief: TeamClientBrief | null,
  party?: PlanningParty | null,
): ClientFitSlice {
  const planning = clientPlanningContext(brief);
  const resolved = resolvePlanningParty({ stated: party, brief });
  return {
    client_selected: planning.selected,
    client_id: planning.client_id,
    client_name: planning.client_name,
    client_tier: planning.tier,
    client_note: planning.note,
    party: {
      adults: resolved.adults ?? null,
      children: resolved.children ?? null,
      ages: resolved.ages ?? [],
    },
  };
}

export function clientPlanningQuery(
  brief: TeamClientBrief | null,
  party: { adults?: number; children?: number },
): string | null {
  if (!brief) return null;
  const bits = [`client ${brief.display_name}`, `tier ${brief.tier.label}`];
  if (party.adults != null) bits.push(`${party.adults} adults`);
  if (party.children) bits.push(`${party.children} children`);
  for (const hint of clientFitHintsFromBrief(brief)) {
    bits.push(`${hint.sentiment}: ${hint.label}`);
  }
  return bits.join("; ");
}

function fitStatus(fit: Omit<ClientFitResult, "status">): ClientFitStatus {
  if (fit.watch.length > 0) return "watch";
  if (fit.unconfirmed.length > 0) return "unconfirmed";
  if (fit.fits.length > 0) return "fits";
  return "none";
}

function buildClientFit(text: string, hints: ClientFitHint[]): ClientFitResult {
  const fits: ClientFitItem[] = [];
  const watch: ClientFitItem[] = [];
  const unconfirmed: ClientFitItem[] = [];
  for (const hint of hints) {
    const item: ClientFitItem = { kind: hint.sentiment, label: hint.label };
    const matched =
      hint.sentiment === "diet"
        ? matchesDietText(text, hint.label)
        : matchesText(text, hint.label);
    if (hint.sentiment === "avoid") {
      if (matched) watch.push(item);
      continue;
    }
    if (matched) {
      fits.push(item);
      continue;
    }
    if (hint.sentiment === "require" || hint.sentiment === "mobility" || hint.sentiment === "diet") {
      unconfirmed.push(item);
    }
  }
  const buckets = { fits, watch, unconfirmed };
  return { status: fitStatus(buckets), ...buckets };
}

function recommendedFromFit(
  fit: ClientFitResult,
  hintsPresent: boolean,
  requireClearUnconfirmed: boolean,
): boolean {
  if (!hintsPresent) return false;
  if (fit.fits.length === 0 || fit.watch.length > 0) return false;
  if (requireClearUnconfirmed && fit.unconfirmed.length > 0) return false;
  return true;
}

export function clientFitForHotel(
  hotel: {
    name: string;
    city?: string | null;
    area?: string | null;
    why?: string | null;
    choose_if?: string | null;
    style_tags?: string[];
    partner?: string | null;
    amenities?: string[] | null;
    dining_notes?: string | null;
    wellness_notes?: string | null;
    best_for?: string[] | null;
    not_ideal_for?: string[] | null;
    guide_score_factors?: KbHotelGuideScoreFactors | null;
    stay_match?: StayMatchResult | null;
    /** hotel_get stay brief / facts block. */
    facts?: string | null;
    markets?: string[] | null;
    stay_rules?: string[] | null;
    benefits?: string[] | null;
    transfers?: string[] | null;
  },
  brief: TeamClientBrief | null,
): ClientFitResult | null {
  const context = clientPlanningContext(brief);
  if (!context.selected) return null;
  const evidence = hotelFitEvidence(hotel);
  const text = [
    hotel.name,
    hotel.city,
    hotel.area,
    hotel.partner,
    hotel.dining_notes,
    hotel.wellness_notes,
    evidence.why,
    evidence.choose_if,
    hotel.facts,
    ...(hotel.style_tags ?? []),
    ...(hotel.amenities ?? []),
    ...(hotel.best_for ?? []),
    ...(hotel.not_ideal_for ?? []),
    ...(hotel.markets ?? []),
    ...(hotel.stay_rules ?? []),
    ...(hotel.benefits ?? []),
    ...(hotel.transfers ?? []),
  ]
    .filter(Boolean)
    .join(" ");
  return withMedicationWatch(
    confirmFitFromHotelMatrix(buildClientFit(text, context.hints), hotel),
    brief,
  );
}

function medicationWatchLabel(brief: TeamClientBrief | null): string | null {
  return travellingHasMedication(brief) ? hotelMessages.note.medicationStayWatch : null;
}

/** Stay watch only. Never copies the medication text onto the hotel row. */
function withMedicationWatch(
  fit: ClientFitResult,
  brief: TeamClientBrief | null,
): ClientFitResult {
  const label = medicationWatchLabel(brief);
  if (!label) return fit;
  if (fit.watch.some((item) => item.kind === "medication")) return fit;
  const next = {
    ...fit,
    watch: [...fit.watch, { kind: "medication" as const, label }],
  };
  return { ...next, status: fitStatus(next) };
}

function factorAtLeast(
  factors: KbHotelGuideScoreFactors | null | undefined,
  key: keyof KbHotelGuideScoreFactors,
  min: number,
): boolean {
  const value = factors?.[key];
  return typeof value === "number" && Number.isFinite(value) && value >= min;
}

/** Matrix evidence can confirm a mobility or family need the short notes missed. Diet stays on stored notes. */
function confirmFitFromHotelMatrix(
  fit: ClientFitResult,
  hotel: {
    guide_score_factors?: KbHotelGuideScoreFactors | null;
  },
): ClientFitResult {
  if (fit.unconfirmed.length === 0) return fit;
  const factors = hotel.guide_score_factors;
  const still: ClientFitItem[] = [];
  for (const item of fit.unconfirmed) {
    const confirmed =
      (item.kind === "mobility" && factorAtLeast(factors, "access", 4)) ||
      ((item.kind === "require" || item.kind === "prefer") &&
        /famil|kids?|children|connecting/.test(item.label.toLowerCase()) &&
        (factorAtLeast(factors, "family", 4) || factorAtLeast(factors, "rooms", 4)));
    if (confirmed) fit.fits.push(item);
    else still.push(item);
  }
  const next = { ...fit, unconfirmed: still };
  return { ...next, status: fitStatus(next) };
}

/**
 * Room-fit hints: hotel prefs plus party occupancy and accessibility cues
 * so rates_search can flag connecting / family / accessible rooms.
 */
export function roomFitHintsFromBrief(
  brief: TeamClientBrief | null,
  shopChildren?: number,
): ClientFitHint[] {
  const hints = clientFitHintsFromBrief(brief);
  if (!brief) return hints;

  const packChildren = brief.travellers.filter(
    (row) => row.party_role === "child" || row.party_role === "infant",
  ).length;
  const children = typeof shopChildren === "number" ? shopChildren : packChildren;
  if (children > 0) {
    for (const label of ["family", "connecting", "interconnecting", "suite", "twin"]) {
      if (!hints.some((hint) => hint.label.toLowerCase() === label)) {
        hints.push({ label, sentiment: "prefer" });
      }
    }
  }

  if (travellingMobilityNotes(brief).length > 0) {
    for (const label of [
      "accessible",
      "wheelchair",
      "elevator",
      "lift",
      "ground floor",
      "step-free",
    ]) {
      if (!hints.some((hint) => hint.label.toLowerCase() === label)) {
        hints.push({ label, sentiment: "mobility" });
      }
    }
  }

  return hints;
}

export type ExperienceRankHints = {
  preferFamily: boolean;
  preferCouples: boolean;
  preferVeg: boolean;
  preferMobility: boolean;
  prefHints: string[];
};

/** Stay-need phrases from an ask when no client pack is selected. */
export function hintsFromStayAsk(ask: string | null | undefined): string[] {
  const raw = ask?.replace(/\s+/g, " ").trim();
  if (!raw) return [];
  const parts = raw
    .split(/[,;|/]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);
  return parts.length > 0 ? parts : [raw];
}

/** Party, diet, mobility, and ask flags used to rank places and experiences. */
export function experienceRankFromClient(
  brief: TeamClientBrief | null,
  party: { adults?: number; children?: number },
  query: string,
): ExperienceRankHints {
  const hints = prefHintsFromClientBrief(brief);
  const askHints = hintsFromStayAsk(query);
  const blob = [...hints, ...askHints, query].join(" ");
  const children = party.children ?? 0;
  return {
    preferFamily: children > 0 || /\bfamil\w*|\bkids?\b|\bchildren\b/i.test(blob),
    preferCouples:
      children === 0 &&
      (party.adults == null || party.adults === 2) &&
      /\bhoneymoon\b|\bcouples?\b|\bromantic\b/i.test(blob),
    preferVeg: /\bvegetarian\b|\bvegan\b|\bjain\b|\bveg\b/i.test(blob),
    preferMobility:
      travellingMobilityNotes(brief).length > 0 ||
      /\bwheelchair\b|\bmobility\b|\bstep-?free\b|\blimited walking\b/i.test(blob),
    prefHints: [...hints, ...askHints],
  };
}

/** Fit of a neighbourhood, city, or place line against the selected client. */
export function clientFitForPlace(
  text: string | null | undefined,
  brief: TeamClientBrief | null,
  options?: { includeDiet?: boolean },
): ClientFitResult | null {
  const context = clientPlanningContext(brief);
  if (!context.selected) return null;
  const hints =
    options?.includeDiet === false
      ? context.hints.filter((hint) => hint.sentiment !== "diet")
      : context.hints;
  return withMedicationWatch(buildClientFit(text?.trim() || "", hints), brief);
}

export function clientFitForExperience(
  item: {
    name: string;
    kind?: string | null;
    guide_type?: string | null;
    who_it_suits?: string | null;
    lead_time?: string | null;
    veg_jain?: string | null;
    why?: string | null;
    city?: string | null;
  },
  brief: TeamClientBrief | null,
): { client_fit?: ClientFitResult; recommended_for_client: boolean } {
  const context = clientPlanningContext(brief);
  if (!context.selected) {
    return { recommended_for_client: false };
  }
  const text = [
    item.name,
    item.kind,
    item.guide_type,
    item.who_it_suits,
    item.lead_time,
    item.veg_jain,
    item.why,
    item.city,
  ]
    .filter(Boolean)
    .join(" ");
  const client_fit = buildClientFit(text, context.hints);
  return {
    client_fit,
    recommended_for_client: recommendedFromFit(
      client_fit,
      context.hints.length > 0,
      false,
    ),
  };
}

export function clientFitForRoom(
  room: {
    room_name?: string | null;
    room?: string | null;
    room_label?: string | null;
    board?: string | null;
    view?: string | null;
    bed?: string | null;
    room_description?: string | null;
    room_amenities?: string[] | null;
    inclusions?: string[] | null;
    occupancy?: string | null;
    max_occupancy?: number | string | null;
  },
  brief: TeamClientBrief | null,
  party?: PlanningParty | null,
): { client_fit?: ClientFitResult; recommended_for_client: boolean } {
  const context = clientPlanningContext(brief);
  if (!context.selected) {
    return { recommended_for_client: false };
  }
  const hints = roomFitHintsFromBrief(brief, party?.children);
  const text = [
    room.room_name,
    room.room,
    room.room_label,
    room.board,
    room.view,
    room.bed,
    room.room_description,
    room.occupancy,
    room.max_occupancy != null ? String(room.max_occupancy) : null,
    ...(room.room_amenities ?? []),
    ...(room.inclusions ?? []),
  ]
    .filter(Boolean)
    .join(" ");
  const client_fit = buildClientFit(text, hints);

  if (!brief) {
    return { client_fit, recommended_for_client: false };
  }

  const resolved = resolvePlanningParty({ stated: party, brief });
  const partySize =
    typeof resolved.adults === "number" || typeof resolved.children === "number"
      ? (resolved.adults ?? 0) + (resolved.children ?? 0)
      : 1 + brief.travellers.length;
  const occupancyHint =
    typeof room.max_occupancy === "number"
      ? room.max_occupancy
      : Number.parseInt(String(room.max_occupancy ?? ""), 10);
  if (
    Number.isFinite(occupancyHint) &&
    partySize > 0 &&
    occupancyHint > 0 &&
    occupancyHint < partySize
  ) {
    client_fit.watch.push({
      kind: "occupancy",
      label: `max ${occupancyHint}, party ${partySize}`,
    });
    client_fit.status = fitStatus(client_fit);
  }

  return {
    client_fit,
    recommended_for_client: recommendedFromFit(client_fit, hints.length > 0, true),
  };
}
