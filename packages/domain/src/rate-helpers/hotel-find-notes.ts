import { hotelMessages } from "@pureluxe/shared";

import type { FoundHotel } from "./find-hotels-types";
import type { StayMatchResult } from "./hotel-stay-match";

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

function chooseIfBody(chooseIf: string): string {
  return fold(chooseIf).replace(/^choose if:?\s*/i, "");
}

function isThinChooseIf(
  chooseIf: string,
  hotel: Pick<FoundHotel, "area" | "city" | "destination">,
): boolean {
  const body = chooseIfBody(chooseIf);
  if (!body) return true;
  if (isTierOnlyTag(body)) return true;
  const places = [hotel.area, hotel.city, hotel.destination]
    .map(fold)
    .filter(Boolean);
  for (const place of places) {
    if (body === `a stay in ${place} fits this party`) return true;
    if (body === `${place} fits this party`) return true;
  }
  return false;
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
    choose_if:
      chooseRaw && !isThinChooseIf(chooseRaw, hotel) ? chooseRaw : null,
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

function hotelPlaceBit(hotel: FoundHotel): string | null {
  const area = hotel.area?.trim() || null;
  if (area) return area;
  return hotel.city?.trim() || null;
}

function hotelWhyFromNeeds(needs: ScoredNeed[], hotel: FoundHotel): string | null {
  const lead = needs[0];
  if (!lead) return null;
  const place = hotelPlaceBit(hotel);
  const bits = [
    place
      ? hotelMessages.note.shortlistWhyLeadIn(lead.label, place)
      : hotelMessages.note.shortlistWhyLead(lead.label),
  ];
  for (const need of needs.slice(1)) bits.push(whyAlsoLine(need));
  return bits.join(" ");
}

function hotelChooseIfFromNeeds(needs: ScoredNeed[], hotel: FoundHotel): string | null {
  const lead = needs[0];
  if (!lead) return null;
  const place = hotelPlaceBit(hotel);
  const bits = [
    place
      ? hotelMessages.note.chooseIfPriorityIn(lead.label, place)
      : hotelMessages.note.chooseIfPriority(lead.label),
  ];
  for (const need of needs.slice(1)) {
    bits.push(
      need.strength === "strong"
        ? hotelMessages.note.chooseIfAlso(need.label)
        : hotelMessages.note.chooseIfPartial(need.label),
    );
  }
  return bits.join(" ");
}

/**
 * why = why this hotel was shortlisted.
 * choose_if = who should pick this hotel.
 * Both stay hotel-specific from stay_match strength. Stored notes stay first.
 */
export function fillStayNotesFromMatch(hotel: FoundHotel): FoundHotel {
  const needs = scoredNeeds(hotel.stay_match);
  if (needs.length === 0) return hotel;

  const storedWhy = hotel.why?.trim() || null;
  const storedChooseIf = hotel.choose_if?.trim() || null;
  const generatedWhy = hotelWhyFromNeeds(needs, hotel);
  const generatedChooseIf = hotelChooseIfFromNeeds(needs, hotel);

  return {
    ...hotel,
    why:
      storedWhy && generatedWhy
        ? storedWhy.toLowerCase().includes("shortlisted mainly for")
          ? storedWhy
          : hotelMessages.note.shortlistWhyWithStored(storedWhy, generatedWhy)
        : generatedWhy ?? storedWhy,
    choose_if: storedChooseIf ?? generatedChooseIf,
  };
}
