import type { KbHotelGuideScoreFactorKey, KbHotelGuideScoreFactors } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

import type { FoundHotel } from "./find-hotels-types";
import {
  stayNeedPrimaryFactor,
  stayNeedRelatesTo,
  type StayMatchResult,
} from "./hotel-stay-match";

const TIER_TAG = /^tier[_\s-]?[123]$/i;
const PARTNER_NOISE =
  /^(quoted to clients|placeholder only|not yet contracted|placeholder|not contracted)$/i;

function fold(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ");
}

function isTierOnlyTag(tag: string): boolean {
  return TIER_TAG.test(tag.trim());
}

/** Drop tier-only labels. Tier already lives on `tier`. */
export function realHotelStyleTags(tags: readonly string[] | null | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag || isTierOnlyTag(tag)) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/** Programme / club name only. Internal suffixes become null. */
export function cleanHotelPartner(partner: string | null | undefined): string | null {
  const text = partner?.trim() ?? "";
  if (!text) return null;
  const kept = text
    .split(/[;|]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !PARTNER_NOISE.test(part))
    .filter((part) => !/\bplaceholder\b/i.test(part))
    .filter((part) => !/\bnot yet contracted\b/i.test(part))
    .filter((part) => !/\bquoted to clients\b/i.test(part));
  return kept.length > 0 ? kept.join("; ") : null;
}

function isPlaceOnlyWhy(
  why: string,
  hotel: Pick<FoundHotel, "area" | "city" | "destination" | "partner">,
): boolean {
  const value = fold(why);
  if (!value) return true;
  const places = [hotel.area, hotel.city, hotel.destination]
    .map(fold)
    .filter(Boolean);
  if (places.includes(value)) return true;
  for (const place of places) {
    if (value === `${place} base`) return true;
    if (value === `hotel in ${place}`) return true;
    if (hotel.partner && value === `${place} base; ${fold(hotel.partner)}`) return true;
  }
  return false;
}

function isThinChooseIf(chooseIf: string): boolean {
  const body = fold(chooseIf).replace(/^choose if:?\s*/i, "");
  return !body || isTierOnlyTag(body);
}

/**
 * Keep stored hotel notes only when they add a real fact.
 * Unknown or placeholder notes become null / [] so the host can use general knowledge.
 */
export function sanitizeFoundHotelNotes(hotel: FoundHotel): FoundHotel {
  const partner = cleanHotelPartner(hotel.partner);
  const style_tags = realHotelStyleTags(hotel.style_tags);
  const whyRaw = hotel.why?.trim() || null;
  const chooseRaw = hotel.choose_if?.trim() || null;
  return {
    ...hotel,
    partner,
    style_tags,
    why: whyRaw && !isPlaceOnlyWhy(whyRaw, { ...hotel, partner }) ? whyRaw : null,
    choose_if: chooseRaw && !isThinChooseIf(chooseRaw) ? chooseRaw : null,
  };
}

type NeedStrength = "strong" | "partial" | "weak";

type ScoredNeed = {
  label: string;
  match: number;
  strength: NeedStrength;
};

function spokenNeedLabel(need: string): string {
  return need.trim().toLowerCase() === "family"
    ? hotelMessages.note.familyStayNeed
    : need.trim();
}

function needStrength(match: number): NeedStrength {
  if (match >= 75) return "strong";
  if (match >= 50) return "partial";
  return "weak";
}

function scoredNeeds(match: StayMatchResult | null | undefined): ScoredNeed[] {
  if (!match) return [];
  const rows: ScoredNeed[] = [];
  const seen = new Set<string>();
  for (const part of match.parts) {
    if (part.match == null || part.match <= 0 || part.evidence === "clash") continue;
    const label = spokenNeedLabel(part.need);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    rows.push({
      label,
      match: part.match,
      strength: needStrength(part.match),
    });
  }
  return rows.sort((left, right) => right.match - left.match);
}

function whyAlsoLine(need: ScoredNeed): string {
  if (need.strength === "strong") {
    return hotelMessages.note.shortlistWhyAlsoStrong(need.label);
  }
  if (need.strength === "partial") {
    return hotelMessages.note.shortlistWhyAlsoPartial(need.label);
  }
  return hotelMessages.note.shortlistWhyAlsoWeak(need.label);
}

function hotelWhyFromNeeds(needs: ScoredNeed[]): string | null {
  const lead = needs[0];
  if (!lead) return null;
  const bits = [
    lead.strength === "strong"
      ? hotelMessages.note.shortlistWhyLead(lead.label)
      : whyAlsoLine(lead),
  ];
  for (const need of needs.slice(1)) bits.push(whyAlsoLine(need));
  return bits.map((bit) => bit.charAt(0).toUpperCase() + bit.slice(1)).join(" ");
}

/** Hotel fields that describe who the property generally suits. */
type HotelAudienceSource = {
  why?: string | null;
  choose_if?: string | null;
  style_tags?: string[] | null;
  best_for?: string[] | null;
  not_ideal_for?: string[] | null;
  guide_score_factors?: KbHotelGuideScoreFactors | null;
  stay_match?: StayMatchResult | null;
};

const AUDIENCE_LIMIT = 3;
const DERIVED_AUDIENCE_LIMIT = 2;
const STRONG_FACTOR = 4;

type AudienceKey = keyof typeof hotelMessages.note.audience;

/** Guide factors that read as a traveller type, in tie-break order. */
const AUDIENCE_FACTORS: ReadonlyArray<{
  factor: KbHotelGuideScoreFactorKey;
  audience: AudienceKey;
}> = [
  { factor: "family", audience: "family" },
  { factor: "wellness", audience: "wellness" },
  { factor: "views_and_privacy", audience: "views_and_privacy" },
  { factor: "food_and_beverage", audience: "food_and_beverage" },
  { factor: "character", audience: "character" },
  { factor: "rooms", audience: "rooms" },
  { factor: "service", audience: "service" },
  { factor: "access", audience: "access" },
  { factor: "value", audience: "value" },
];

/** Style tags that name a traveller type. Generic quality tags are ignored. */
const STYLE_AUDIENCES: ReadonlyArray<{ test: RegExp; audience: AudienceKey }> = [
  { test: /\bfamil\w*|\bkids?\b|\bchildren\b/i, audience: "family" },
  { test: /\bromantic\b|\bhoneymoon\b|\bcouples?\b|\badults?[-\s]?only\b/i, audience: "couples" },
  { test: /\bwellness\b|\bspa\b|\bonsen\b/i, audience: "wellness" },
  { test: /\bbusiness\b|\bcorporate\b/i, audience: "business" },
  { test: /\bdesign\b|\bboutique\b|\bcontemporary\b/i, audience: "design" },
  { test: /\bheritage\b|\bhistoric\w*|\bpalace\b|\btraditional\b/i, audience: "heritage" },
  { test: /\bbeach\w*|\boverwater\b|\bseaside\b/i, audience: "beach" },
  { test: /\bquiet\b|\bsecluded\b|\bpeaceful\b|\btranquil\b/i, audience: "quiet" },
  { test: /\bculinary\b|\bgastronom\w*|\bfoodie\b/i, audience: "food_and_beverage" },
];

function cleanAudienceList(values: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    const text = raw
      .trim()
      .replace(/_/g, " ")
      .replace(/[.!?]+$/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || isTierOnlyTag(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function joinAudience(values: readonly string[]): string {
  if (values.length <= 1) return values[0] ?? "";
  return hotelMessages.note.audienceJoin(
    values.slice(0, -1).join(", "),
    values[values.length - 1]!,
  );
}

/** Stay needs this hotel actually supports, used only to order its own audience. */
function supportedNeeds(match: StayMatchResult | null | undefined): string[] {
  if (!match) return [];
  return match.parts
    .filter(
      (part) =>
        part.kind !== "avoid" &&
        part.evidence !== "clash" &&
        part.match != null &&
        part.match >= 50,
    )
    .sort((left, right) => (right.match ?? 0) - (left.match ?? 0))
    .map((part) => part.need);
}

function relevanceRank(phrase: string, needs: readonly string[]): number {
  const index = needs.findIndex((need) => stayNeedRelatesTo(need, phrase));
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

function orderByRelevance(values: readonly string[], needs: readonly string[]): string[] {
  if (needs.length === 0) return [...values];
  return values
    .map((value, index) => ({ value, index, rank: relevanceRank(value, needs) }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map((row) => row.value);
}

function isNotIdeal(audience: string, notIdeal: readonly string[]): boolean {
  return notIdeal.some((weak) => stayNeedRelatesTo(weak, audience));
}

function audienceFromFactors(
  factors: KbHotelGuideScoreFactors | null | undefined,
  needs: readonly string[],
  notIdeal: readonly string[],
): string[] {
  if (!factors) return [];
  const scored = Object.values(factors).filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value),
  );
  if (scored.length === 0) return [];
  const mean = scored.reduce((sum, value) => sum + value, 0) / scored.length;

  const candidates = AUDIENCE_FACTORS.flatMap((row, index) => {
    const value = factors[row.factor];
    if (value == null || !Number.isFinite(value)) return [];
    if (value < STRONG_FACTOR || value < mean) return [];
    if (isNotIdeal(hotelMessages.note.audience[row.audience], notIdeal)) return [];
    const needIndex = needs.findIndex((need) => stayNeedPrimaryFactor(need) === row.factor);
    return [
      {
        audience: row.audience,
        value,
        index,
        rank: needIndex < 0 ? Number.MAX_SAFE_INTEGER : needIndex,
      },
    ];
  });
  if (candidates.length === 0) return [];

  const byStrength = [...candidates].sort(
    (left, right) => right.value - left.value || left.index - right.index,
  );
  const top = byStrength[0]!.value;
  // Lead with one client-related strength, then keep the hotel's own strongest traits.
  const related = byStrength
    .filter((row) => row.rank < Number.MAX_SAFE_INTEGER && row.value >= top - 1)
    .sort((left, right) => left.rank - right.rank || right.value - left.value)[0];
  const ordered = related
    ? [related, ...byStrength.filter((row) => row !== related)]
    : byStrength;
  return ordered
    .slice(0, DERIVED_AUDIENCE_LIMIT)
    .map((row) => hotelMessages.note.audience[row.audience]);
}

function audienceFromStyle(
  tags: readonly string[] | null | undefined,
  needs: readonly string[],
  notIdeal: readonly string[],
): string[] {
  const found: string[] = [];
  for (const tag of realHotelStyleTags(tags)) {
    const label = tag.replace(/[_-]+/g, " ");
    const hit = STYLE_AUDIENCES.find((row) => row.test.test(label));
    if (!hit) continue;
    const audience = hotelMessages.note.audience[hit.audience];
    if (!found.includes(audience) && !isNotIdeal(audience, notIdeal)) found.push(audience);
  }
  return orderByRelevance(found, needs).slice(0, DERIVED_AUDIENCE_LIMIT);
}

/** Who the hotel generally suits, from stored hotel data only. */
function hotelAudienceLine(hotel: HotelAudienceSource): string | null {
  const needs = supportedNeeds(hotel.stay_match);
  const stored = cleanAudienceList(hotel.best_for);
  const notIdeal = cleanAudienceList(hotel.not_ideal_for);
  let audience = orderByRelevance(stored, needs).slice(0, AUDIENCE_LIMIT);
  if (audience.length === 0) {
    audience = audienceFromFactors(hotel.guide_score_factors, needs, notIdeal);
  }
  if (audience.length === 0) audience = audienceFromStyle(hotel.style_tags, needs, notIdeal);
  if (audience.length === 0) return null;

  const line = hotelMessages.note.hotelAudience(joinAudience(audience));
  const taken = new Set(audience.map((value) => value.toLowerCase()));
  const less = notIdeal
    .filter((value) => !taken.has(value.toLowerCase()))
    .slice(0, DERIVED_AUDIENCE_LIMIT);
  return less.length > 0
    ? `${line} ${hotelMessages.note.hotelAudienceLess(joinAudience(less))}`
    : line;
}

/**
 * why = how this hotel fits the client or the named stay needs.
 * choose_if = who the hotel generally suits, from hotel data only.
 * A null choose_if lets the host describe the audience from general knowledge.
 */
export function fillStayNotesFromMatch(hotel: FoundHotel): FoundHotel {
  const storedWhy = hotel.why?.trim() || null;
  const generatedWhy = hotelWhyFromNeeds(scoredNeeds(hotel.stay_match));

  let why = storedWhy;
  if (generatedWhy && !storedWhy?.startsWith(generatedWhy)) {
    why = storedWhy
      ? hotelMessages.note.shortlistWhyWithStored(storedWhy, generatedWhy)
      : generatedWhy;
  }

  return {
    ...hotel,
    why,
    choose_if: hotelAudienceLine(hotel),
  };
}

/**
 * Original hotel notes for client-fit evidence.
 * Drops the generated stay-fit text and any audience line derived from other hotel fields.
 */
export function hotelFitEvidence(hotel: HotelAudienceSource): {
  why: string | null;
  choose_if: string | null;
} {
  let why = hotel.why?.trim() || null;
  const generatedWhy = hotelWhyFromNeeds(scoredNeeds(hotel.stay_match));
  if (why && generatedWhy && why.startsWith(generatedWhy)) {
    why = why.slice(generatedWhy.length).trim() || null;
  }

  const chooseIf = hotel.choose_if?.trim() || null;
  const derived = chooseIf != null && chooseIf === hotelAudienceLine(hotel);
  return { why, choose_if: derived ? null : chooseIf };
}
