import {
  findActiveKbAirportById,
  findActiveKbEntityById,
  findKbCountryFacts,
  findKbHotelDetails,
  findPreferredKbItineraryForCountry,
  getKnowledgeBaseSetting,
  listActiveKbCitiesForCountry,
  listActiveKbCountries,
  listActiveKbCountrySeasonWindows,
  isAdvisorSmokeHotel,
  listActiveKbEntities,
  listKbExperiencesForPlaceSuggest,
  listKbItineraries,
  listKbItineraryItems,
  loadKbCityPlaceBundle,
  loadKbCountryPlaceBundle,
  type KbAirport,
  type KbCity,
  type KbCountry,
  type KbCountryFacts,
  type KbCountrySeasonWindow,
  type KbCountryVisaRule,
  type KbDestinationFacts,
  type KbEntity,
  type KbItinerary,
  type KbTripStyle,
  shopCityFromStay,
} from "@pureluxe/db";
import {
  countryCodeFrom,
  placeMessages,
  type PlaceNoteScope,
  type PlaceNoteTopic,
  type PlaceShortlistBasis,
} from "@pureluxe/shared";

const CITY_CAP_SHORT = 4;
const CITY_CAP_FULL = 7;
const CITY_SCORE_CAP = 20;
const NEIGHBOURHOOD_CAP = 5;
const PLACEHOLDER_CITY = "Unspecified";
const DEMO_TEXT = /\b(?:demo|cert)\b/i;
const BRAND_TEXT = /\(?\bpureluxe\b\)?:?/gi;
const GENERIC_AREA_NAME = /^(neighbourhoods?|neighborhoods?|where to stay)$/i;
const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export type PlaceStayWindow = {
  check_in: string | null;
  check_out: string | null;
  nights: number | null;
  dates_passed: boolean;
};

export type PlaceSeasonRow = {
  label: string;
  months: string | null;
  climate: string | null;
  best_for: string | null;
  watch_out: string | null;
  book_ahead: string | null;
};

export type PlaceWhen = {
  summary: string | null;
  stay_season: PlaceSeasonRow | null;
  seasons: PlaceSeasonRow[];
  heads_up: string | null;
};

export type PlaceRankedRow = {
  name: string;
  why: string | null;
  choose_if: string | null;
  nights: string | null;
};

export type PlaceWhere = {
  ideal_nights: string | null;
  vibe: string | null;
  best_for: string | null;
  family_note: string | null;
  neighbourhoods: PlaceRankedRow[];
  cities: PlaceRankedRow[];
  getting_there: string | null;
  getting_around: string | null;
  first_trip_shape: string | null;
  client_fit?: unknown;
};

export type PlaceVisa = {
  passport: string;
  summary: string | null;
  entry_type: string | null;
  fee: string | null;
  processing: string | null;
  where_to_apply: string | null;
  apply_in: string | null;
  documents: string[];
  tips: string | null;
  alternate: string | null;
  official_url: string | null;
  heads_up: string | null;
};

export type PlaceItinerary = {
  title: string;
  nights: number | null;
  route: string | null;
  suits: string | null;
};

export type PlaceLogistics = {
  length: string | null;
  money: string | null;
  etiquette: string | null;
  getting_there: string | null;
  getting_around: string | null;
  safety: string | null;
};

export type PlaceHotelBrief = {
  name: string;
  brand: string | null;
  city: string | null;
  area: string | null;
  about: string | null;
  advisor_note: string | null;
};

export type PlaceExperience = {
  kind: "activity" | "restaurant";
  name: string;
  city: string | null;
  guide_type: string | null;
  who_it_suits: string | null;
  lead_time: string | null;
  veg_jain: string | null;
  why: string | null;
};

export type StructuredPlaceNotes = {
  matched: boolean;
  title: string | null;
  topic: PlaceNoteTopic;
  place: { city: string | null; country: string | null };
  stay: PlaceStayWindow;
  shortlist_basis: PlaceShortlistBasis;
  when: PlaceWhen | null;
  where: PlaceWhere | null;
  visa: PlaceVisa | null;
  itineraries: PlaceItinerary[];
  logistics: PlaceLogistics | null;
  hotel: PlaceHotelBrief | null;
  notes: string | null;
  hotels: [];
  experiences: PlaceExperience[];
};

export type StructuredPlaceNotesInput = {
  topic: PlaceNoteTopic;
  destination?: string | null;
  cityHint?: string | null;
  hotelName?: string | null;
  applyIn?: string | null;
  scope?: PlaceNoteScope | null;
  travelFrom?: string | null;
  travelTo?: string | null;
  adults?: number | null;
  children?: number | null;
  full?: boolean;
  passportCountryCode?: string | null;
  clientSelected?: boolean;
  ask?: string | null;
  preferFamily?: boolean;
  preferCouples?: boolean;
  preferVeg?: boolean;
  preferMobility?: boolean;
  prefHints?: string[] | null;
};

function publicText(value: string | null | undefined): string | null {
  const text =
    value
      ?.replace(BRAND_TEXT, " ")
      .replace(/\s+/g, " ")
      .replace(/^[:\-–]\s*/, "")
      .trim() || null;
  if (!text || DEMO_TEXT.test(text)) return null;
  return text;
}

function firstSentence(text: string | null | undefined, max = 220): string | null {
  const raw = publicText(text);
  if (!raw) return null;
  const sentence = raw.split(/(?<=[.!?])\s+/)[0]?.trim() || raw;
  if (sentence.length <= max) return sentence;
  return `${sentence.slice(0, max - 1).trim()}…`;
}

function joinSentences(parts: Array<string | null | undefined>): string | null {
  const lines = parts
    .map((part) => publicText(part)?.replace(/[.]+$/g, "") ?? null)
    .filter((part): part is string => Boolean(part));
  return lines.length > 0 ? lines.join(". ") : null;
}

function splitClauses(text: string | null): string[] {
  const raw = publicText(text);
  if (!raw) return [];
  return raw
    .split(/;|(?<=[.!?])\s+/)
    .map((part) => publicText(part))
    .filter((part): part is string => Boolean(part));
}

function includesName(message: string, name: string): boolean {
  const needle = name.trim();
  if (needle.length < 2) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=[^\\p{L}\\p{N}]|$)`, "iu").test(
    message,
  );
}

function monthInSeasonWindow(
  month: number,
  from: number | null,
  to: number | null,
): boolean {
  if (from == null || to == null) return false;
  if (from <= to) return month >= from && month <= to;
  return month >= from || month <= to;
}

function monthsTouchedByTravel(
  travelFrom: string | null,
  travelTo: string | null,
): number[] {
  if (!travelFrom) return [];
  const start = new Date(`${travelFrom}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return [];
  const endRaw = travelTo ? new Date(`${travelTo}T00:00:00Z`) : start;
  const end = Number.isNaN(endRaw.getTime()) ? start : endRaw;
  const months = new Set<number>();
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  for (let i = 0; i < 14; i += 1) {
    months.add(cursor.getUTCMonth() + 1);
    if (cursor >= last) break;
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return [...months];
}

function firstStayNights(ideal: string | null): number | null {
  const raw = publicText(ideal);
  if (!raw) return null;
  const firstTime = raw.match(/first[- ]time[^0-9]{0,40}(\d+)/i);
  if (firstTime) return Number(firstTime[1]);
  const range = raw.match(/\b(\d+)\s+to\s+\d+\s+nights?\b/i);
  if (range) return Number(range[1]);
  const single = raw.match(/\b(\d+)\s+nights?\b/i);
  return single ? Number(single[1]) : null;
}

function nightsBetween(checkIn: string | null, checkOut: string | null): number | null {
  if (!checkIn || !checkOut) return null;
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return Math.round((end - start) / 86_400_000);
}

function stayWindow(travelFrom?: string | null, travelTo?: string | null): PlaceStayWindow {
  const checkIn = travelFrom?.trim() || null;
  const checkOut = travelTo?.trim() || null;
  const datesPassed = Boolean(checkIn && checkOut && checkOut > checkIn);
  return {
    check_in: checkIn,
    check_out: checkOut,
    nights: datesPassed ? nightsBetween(checkIn, checkOut) : null,
    dates_passed: datesPassed,
  };
}

function tripStyleFromParty(
  adults: number | null | undefined,
  children: number | null | undefined,
  input?: Pick<StructuredPlaceNotesInput, "preferFamily" | "preferCouples">,
): KbTripStyle | null {
  const adultCount = typeof adults === "number" ? adults : 0;
  const childCount = typeof children === "number" ? children : 0;
  if (childCount > 0 || input?.preferFamily) return "family";
  if (input?.preferCouples && childCount === 0) return "honeymoon";
  if (adultCount + childCount <= 0) return null;
  if (adultCount === 1) return "solo";
  if (adultCount >= 3) return "group";
  return null;
}

function resolveCountryByName(name: string, countries: KbCountry[]): KbCountry | null {
  const needle = name.trim();
  if (!needle) return null;
  return (
    countries.find((row) => row.name.toLowerCase() === needle.toLowerCase()) ??
    countries
      .filter((row) => includesName(needle, row.name) || includesName(row.name, needle))
      .sort((a, b) => b.name.length - a.name.length)[0] ??
    null
  );
}

function resolveCityByName(name: string, cities: KbCity[]): KbCity | null {
  const needle = name.trim();
  if (!needle) return null;
  return (
    cities.find((row) => row.name.toLowerCase() === needle.toLowerCase()) ??
    cities
      .filter((row) => includesName(needle, row.name) || includesName(row.name, needle))
      .sort((a, b) => b.name.length - a.name.length)[0] ??
    null
  );
}

function visitCities(cities: KbCity[]): KbCity[] {
  return cities.filter((city) => city.name !== PLACEHOLDER_CITY);
}

function namedOtherPlace(
  clause: string,
  placeName: string,
  otherPlaces: string[],
): boolean {
  if (includesName(clause, placeName)) return false;
  return otherPlaces.some((name) => includesName(clause, name));
}

function stripOtherPlaceNames(
  clause: string,
  placeName: string,
  otherPlaces: string[],
): string | null {
  let text = clause;
  const names = [...otherPlaces]
    .filter((name) => name.trim().length >= 2 && name !== placeName)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(
      new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=[^\\p{L}\\p{N}]|$)`, "giu"),
      "$1",
    );
  }
  return publicText(
    text
      .replace(/\(\s*[,/&]*\s*\)/g, "")
      .replace(/\(\s*,\s*/g, "(")
      .replace(/\s*,\s*\)/g, ")")
      .replace(/\s+,/g, ",")
      .replace(/,\s*,/g, ",")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.,;])/g, "$1")
      .replace(/\b(?:and|or|&)\s*$/i, "")
      .replace(/[,:;]\s*$/g, "")
      .replace(/\s{2,}/g, " "),
  );
}

/** Drop parenthetical region names that are not this city. Keep airport codes. */
function stripCityClimateAside(
  clause: string | null,
  placeName: string,
): string | null {
  if (!clause) return null;
  return publicText(
    clause.replace(/\(([^)]+)\)/g, (full, inner: string) => {
      const name = inner.trim();
      if (!name) return "";
      if (/^[A-Z]{3}$/.test(name)) return full;
      if (includesName(name, placeName) || includesName(placeName, name)) return full;
      return "";
    }),
  );
}

function parseDayMonth(day: string, month: string, year: number): Date | null {
  const monthIndex = MONTH_INDEX[month.trim().toLowerCase()];
  const dayNum = Number(day);
  if (!monthIndex || !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) return null;
  return new Date(Date.UTC(year, monthIndex - 1, dayNum));
}

function clauseOverlapsStay(clause: string, stay: PlaceStayWindow): boolean {
  if (!stay.dates_passed || !stay.check_in || !stay.check_out) return true;
  const year = Number(stay.check_in.slice(0, 4));
  const range = clause.match(
    /\b(\d{1,2})\s+([A-Za-z]{3,9})\s+to\s+(\d{1,2})\s+([A-Za-z]{3,9})\b/i,
  );
  if (!range) return true;
  const start = parseDayMonth(range[1]!, range[2]!, year);
  let end = parseDayMonth(range[3]!, range[4]!, year);
  if (!start || !end) return true;
  if (end < start) end = parseDayMonth(range[3]!, range[4]!, year + 1);
  if (!end) return true;
  const stayStart = new Date(`${stay.check_in}T00:00:00Z`);
  const stayEnd = new Date(`${stay.check_out}T00:00:00Z`);
  return start <= stayEnd && end >= stayStart;
}

function scopeSeasonText(
  text: string | null,
  input: {
    placeName: string;
    otherPlaces: string[];
    stay: PlaceStayWindow;
    cityScoped: boolean;
  },
): string | null {
  const clauses = splitClauses(text);
  if (clauses.length === 0) return publicText(text);
  const kept = clauses
    .filter((clause) => {
      if (input.cityScoped && namedOtherPlace(clause, input.placeName, input.otherPlaces)) {
        return false;
      }
      return clauseOverlapsStay(clause, input.stay);
    })
    .map((clause) =>
      input.cityScoped
        ? stripCityClimateAside(
            stripOtherPlaceNames(clause, input.placeName, input.otherPlaces),
            input.placeName,
          )
        : clause,
    )
    .filter((clause): clause is string => Boolean(clause));
  return joinSentences(kept);
}

function seasonRow(
  window: KbCountrySeasonWindow,
  scope?: {
    placeName: string;
    otherPlaces: string[];
    stay: PlaceStayWindow;
    cityScoped: boolean;
  },
): PlaceSeasonRow | null {
  const label = publicText(window.label);
  if (!label) return null;
  const scoped = scope ?? {
    placeName: "",
    otherPlaces: [],
    stay: { check_in: null, check_out: null, nights: null, dates_passed: false },
    cityScoped: false,
  };
  return {
    label,
    months: publicText(window.months_label),
    climate: scopeSeasonText(window.climate_notes, scoped),
    best_for: scopeSeasonText(window.best_for, scoped),
    watch_out: scopeSeasonText(window.watch_outs, scoped),
    book_ahead: scopeSeasonText(window.book_ahead_notes, scoped),
  };
}

function windowsForMonths(
  windows: KbCountrySeasonWindow[],
  months: number[],
): KbCountrySeasonWindow[] {
  if (months.length === 0) return [];
  return windows.filter(
    (row) =>
      !DEMO_TEXT.test(
        [row.label, row.climate_notes, row.best_for, row.watch_outs].filter(Boolean).join(" "),
      ) && months.some((month) => monthInSeasonWindow(month, row.month_from, row.month_to)),
  );
}

function pickStaySeason(
  windows: KbCountrySeasonWindow[],
  months: number[],
): KbCountrySeasonWindow | null {
  const hits = windowsForMonths(windows, months);
  if (hits.length === 0) return null;
  return (
    hits.find((row) => row.demand_level === "avoid") ??
    hits.find((row) => row.demand_level === "peak") ??
    hits[0] ??
    null
  );
}

function seasonHeadsUp(
  placeName: string,
  window: PlaceSeasonRow | null,
  stay: PlaceStayWindow,
): string | null {
  if (!window) return null;
  const watch = window.watch_out || window.climate;
  if (!watch) return null;
  const when =
    stay.check_in && stay.check_out
      ? `${stay.check_in} to ${stay.check_out}`
      : window.months || window.label;
  return placeMessages.note.staySeasonHeadsUp(placeName, when, watch);
}

function visaLabel(entry: string | null): string | null {
  if (entry === "visa_free") return "visa free";
  if (entry === "e_visa") return "e-visa";
  if (entry === "visa_on_arrival") return "visa on arrival";
  if (entry === "embassy") return "embassy / sticker visa";
  return publicText(entry);
}

function visaDocuments(text: string | null | undefined): string[] {
  const raw = publicText(text);
  if (!raw) return [];
  const byPipe = raw
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part.length > 8);
  if (byPipe.length > 1) return byPipe.slice(0, 10);
  return raw
    .split(/;\s+/)
    .map((part) => part.trim().replace(/\.$/, ""))
    .filter((part) => part.length > 8)
    .slice(0, 10);
}

function visaLeadTimeHeadsUp(
  processing: string | null,
  travelFrom: string | null,
): string | null {
  if (!processing || !travelFrom) return null;
  if (!/\b\d+\s*weeks?\b/i.test(processing)) return null;
  const start = new Date(`${travelFrom}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return null;
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const days = Math.round((start.getTime() - todayUtc) / 86_400_000);
  if (days < 0 || days > 14) return null;
  return placeMessages.note.visaLeadTimeHeadsUp(days, processing);
}

function stripAreaLead(raw: string): string {
  return raw
    .replace(/^(neighbourhoods?|neighborhoods?|where to stay)\s*:?\s*/i, "")
    .trim();
}

function parseAreaClause(part: string): PlaceRankedRow | null {
  const text = publicText(part);
  if (!text) return null;
  const named = text.match(
    /^((?:\p{Lu}[\p{L}'/-]+)(?:\s+(?:and|&)\s+\p{Lu}[\p{L}'/-]+)?)\s*(?:[:\-–]\s*|\s+)(.+)$/u,
  );
  const name = named?.[1]?.trim() || null;
  const why = publicText(named?.[2] || text);
  if (!name || GENERIC_AREA_NAME.test(name) || !why) {
    return {
      name: text,
      why: text,
      choose_if: null,
      nights: null,
    };
  }
  return { name, why, choose_if: null, nights: null };
}

function parseNeighbourhoods(staffNotes: string | null, cityName: string): PlaceRankedRow[] {
  const raw = publicText(staffNotes);
  if (!raw) return [];
  const body = stripAreaLead(raw);
  const parts = body
    .split(/;|\n+/)
    .map((part) => publicText(part)?.replace(/\.$/, "") ?? null)
    .filter((part): part is string => Boolean(part && part.length > 2));
  if (parts.length <= 1) {
    const only = parseAreaClause(parts[0] || body);
    if (only && !GENERIC_AREA_NAME.test(only.name) && only.name !== only.why) return [only];
    return [
      {
        name: cityName,
        why: publicText(body) || raw,
        choose_if: null,
        nights: null,
      },
    ];
  }
  return parts
    .map(parseAreaClause)
    .filter((row): row is PlaceRankedRow => Boolean(row && !GENERIC_AREA_NAME.test(row.name)))
    .slice(0, NEIGHBOURHOOD_CAP);
}

function chooseIfForArea(why: string | null): string | null {
  if (/\bshop/i.test(why || "")) return placeMessages.note.chooseIfShopping;
  if (/\bnight|nightlife|bar|club|food/i.test(why || "")) {
    return placeMessages.note.chooseIfNightlife;
  }
  if (/\bquiet/i.test(why || "")) return placeMessages.note.chooseIfQuiet;
  if (/\bvalue/i.test(why || "")) return placeMessages.note.chooseIfValue;
  if (/\bfamil|kids?|children/i.test(why || "")) return placeMessages.note.chooseIfFamily;
  if (/\bfirst-timer/i.test(why || "")) return placeMessages.note.chooseIfFirstVisit;
  return null;
}

function withAreaChooseIf(rows: PlaceRankedRow[]): PlaceRankedRow[] {
  return rows.map((row) => {
    const why = publicText(row.why);
    const chooseIf = chooseIfForArea(why);
    return {
      ...row,
      why,
      choose_if: chooseIf && chooseIf !== why ? chooseIf : null,
    };
  });
}

function hintScore(text: string, hints: string[]): number {
  if (!text || hints.length === 0) return 0;
  const haystack = text.toLowerCase();
  let score = 0;
  for (const hint of hints) {
    const avoid = hint.toLowerCase().startsWith("avoid:");
    const label = (avoid ? hint.slice(6) : hint).trim().toLowerCase();
    if (label.length < 3) continue;
    if (!haystack.includes(label)) continue;
    score += avoid ? -20 : 12;
  }
  return score;
}

function rankRows(
  rows: PlaceRankedRow[],
  input: StructuredPlaceNotesInput,
  context?: { familyNote?: string | null; bestFor?: string | null },
): PlaceRankedRow[] {
  if (rows.length <= 1) return rows;
  const hints = (input.prefHints ?? [])
    .map((hint) => hint.trim())
    .filter((hint) => hint && !/\bvegetarian\b|\bvegan\b|\bjain\b|\bveg\b/i.test(hint));
  const family = Boolean(input.preferFamily || (input.children ?? 0) > 0);
  const cityFamily = Boolean(
    family && (context?.familyNote || /\bfamil|kids?|children|first-timer/i.test(context?.bestFor || "")),
  );
  return [...rows].sort((a, b) => {
    const textA = [a.name, a.why, a.choose_if].filter(Boolean).join(" ");
    const textB = [b.name, b.why, b.choose_if].filter(Boolean).join(" ");
    const familyA =
      family &&
      (/\bfamil|kids?|children|quiet|shop|first-timer/i.test(textA) ||
        (cityFamily && !/\bnight|nightlife|bar|club/i.test(textA)))
        ? 8
        : 0;
    const familyB =
      family &&
      (/\bfamil|kids?|children|quiet|shop|first-timer/i.test(textB) ||
        (cityFamily && !/\bnight|nightlife|bar|club/i.test(textB)))
        ? 8
        : 0;
    const nightA = family && /\bnight|nightlife|bar|club/i.test(textA) ? -6 : 0;
    const nightB = family && /\bnight|nightlife|bar|club/i.test(textB) ? -6 : 0;
    const scoreA = hintScore(textA, hints) + familyA + nightA;
    const scoreB = hintScore(textB, hints) + familyB + nightB;
    return scoreB - scoreA;
  });
}

function hasAskFilters(input: StructuredPlaceNotesInput): boolean {
  return Boolean(
    input.ask?.trim() ||
      (input.prefHints ?? []).some((hint) => hint.trim()) ||
      input.preferFamily ||
      input.preferCouples ||
      input.preferVeg ||
      input.preferMobility,
  );
}

function shortlistBasis(input: StructuredPlaceNotesInput, stay: PlaceStayWindow): PlaceShortlistBasis {
  if (input.clientSelected) return "client";
  if (hasAskFilters(input)) return "ask";
  if (stay.dates_passed) return "dates";
  return "default";
}

type RankedCity = {
  city: KbCity;
  score: number;
  routeIndex: number;
  row: PlaceRankedRow | null;
};

async function itineraryCityOrder(
  countryId: string,
  cities: KbCity[],
): Promise<{ itinerary: KbItinerary | null; cityIds: string[] }> {
  const itinerary = await findPreferredKbItineraryForCountry(countryId);
  if (!itinerary) return { itinerary: null, cityIds: [] };
  const items = await listKbItineraryItems(itinerary.id);
  const entityIds = [...new Set(items.map((item) => item.entity_id).filter(Boolean))] as string[];
  const entities = await Promise.all(entityIds.map((id) => findActiveKbEntityById(id)));
  const cityIds: string[] = [];
  const seen = new Set<string>();
  const routeText = [itinerary.title, itinerary.destination_summary, itinerary.suits]
    .filter(Boolean)
    .join(" ");
  for (const entity of entities) {
    const cityId = entity?.city_id;
    if (!cityId || seen.has(cityId)) continue;
    if (!cities.some((city) => city.id === cityId)) continue;
    seen.add(cityId);
    cityIds.push(cityId);
  }
  for (const city of cities) {
    if (seen.has(city.id)) continue;
    if (!includesName(routeText, city.name)) continue;
    seen.add(city.id);
    cityIds.push(city.id);
  }
  return { itinerary, cityIds };
}

function cityRowFromBundle(input: {
  city: KbCity;
  facts: KbDestinationFacts | null;
  audience: string | null;
}): PlaceRankedRow | null {
  const vibe = firstSentence(input.facts?.vibe, 140);
  const bestFor = firstSentence(input.facts?.best_for, 80);
  const audience = publicText(input.audience);
  if (!vibe && !bestFor && !input.facts?.ideal_length_of_stay && !audience) return null;
  const why = [vibe, bestFor].filter(Boolean).join(" — ") || audience;
  const chooseIf = [audience, bestFor].find((value) => value && value !== why) ?? null;
  return {
    name: input.city.name,
    why,
    choose_if: chooseIf,
    nights: firstSentence(input.facts?.ideal_length_of_stay, 90),
  };
}

function cityScore(input: {
  city: KbCity;
  row: PlaceRankedRow | null;
  facts: KbDestinationFacts | null;
  routeIndex: number;
  rank: StructuredPlaceNotesInput;
  stay: PlaceStayWindow;
}): number {
  let score = 0;
  if (input.routeIndex >= 0) score += 40 - Math.min(input.routeIndex, 12);
  if (input.facts) score += 8;
  if (input.city.latitude != null && input.city.longitude != null) score += 2;
  const text = [
    input.city.name,
    input.row?.why,
    input.row?.choose_if,
    input.facts?.best_for,
    input.facts?.vibe,
    input.facts?.best_time_to_visit,
  ]
    .filter(Boolean)
    .join(" ");
  score += hintScore(text, input.rank.prefHints ?? []);
  if ((input.rank.preferFamily || (input.rank.children ?? 0) > 0) && /\bfamil|kids?|children/i.test(text)) {
    score += 8;
  }
  if (input.rank.preferCouples && /\bhoneymoon|couple|romantic/i.test(text)) score += 8;
  if (input.stay.dates_passed) {
    const months = monthsTouchedByTravel(input.stay.check_in, input.stay.check_out);
    const bestTime = publicText(input.facts?.best_time_to_visit)?.toLowerCase() ?? "";
    if (bestTime && months.some((month) => bestTime.includes(String(month)))) score += 4;
  }
  return score;
}

async function rankCountryCities(input: {
  country: KbCountry;
  cities: KbCity[];
  tripStyle: KbTripStyle | null;
  rank: StructuredPlaceNotesInput;
  stay: PlaceStayWindow;
  full: boolean;
}): Promise<{ itinerary: KbItinerary | null; cities: PlaceRankedRow[] }> {
  const visit = visitCities(input.cities).slice(0, CITY_SCORE_CAP);
  const route = await itineraryCityOrder(input.country.id, visit);
  const ranked: RankedCity[] = [];
  for (const city of visit) {
    const bundle = await loadKbCityPlaceBundle({
      city_id: city.id,
      trip_style: input.tripStyle,
    });
    const facts = bundle?.facts ?? null;
    const row = cityRowFromBundle({
      city,
      facts,
      audience: bundle?.audience_note?.note ?? null,
    });
    const routeIndex = route.cityIds.indexOf(city.id);
    ranked.push({
      city,
      row,
      routeIndex,
      score: cityScore({
        city,
        row,
        facts,
        routeIndex,
        rank: input.rank,
        stay: input.stay,
      }),
    });
  }
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      (a.routeIndex === -1 ? 99 : a.routeIndex) - (b.routeIndex === -1 ? 99 : b.routeIndex) ||
      a.city.name.localeCompare(b.city.name),
  );
  const cap = input.full ? CITY_CAP_FULL : CITY_CAP_SHORT;
  const withFacts = ranked.filter((item) => item.row);
  const picked = (withFacts.length > 0 ? withFacts : ranked).slice(0, cap);
  const cities = picked
    .map((item) => item.row)
    .filter((row): row is PlaceRankedRow => Boolean(row));
  return { itinerary: route.itinerary, cities: rankRows(cities, input.rank) };
}

function wantsWhen(topic: PlaceNoteTopic): boolean {
  return topic === "when" || topic === "when_and_where" || topic === "overview";
}

function wantsWhere(topic: PlaceNoteTopic): boolean {
  return (
    topic === "where" ||
    topic === "when_and_where" ||
    topic === "overview" ||
    topic === "neighbourhood"
  );
}

function wantsExperiences(topic: PlaceNoteTopic): boolean {
  return (
    topic === "restaurants" ||
    topic === "activities" ||
    topic === "experiences" ||
    topic === "overview"
  );
}

function experienceLimits(
  topic: PlaceNoteTopic,
  full: boolean,
): { activityLimit: number; restaurantLimit: number } {
  if (topic === "restaurants") return { activityLimit: 0, restaurantLimit: full ? 6 : 3 };
  if (topic === "activities") return { activityLimit: full ? 8 : 4, restaurantLimit: 0 };
  if (topic === "overview") return { activityLimit: 2, restaurantLimit: 2 };
  return { activityLimit: full ? 6 : 3, restaurantLimit: full ? 4 : 2 };
}

function emptyResult(
  topic: PlaceNoteTopic,
  stay: PlaceStayWindow,
  basis: PlaceShortlistBasis,
): StructuredPlaceNotes {
  return {
    matched: false,
    title: null,
    topic,
    place: { city: null, country: null },
    stay,
    shortlist_basis: basis,
    when: null,
    where: null,
    visa: null,
    itineraries: [],
    logistics: null,
    hotel: null,
    notes: placeMessages.note.notMatched,
    hotels: [],
    experiences: [],
  };
}

async function resolvePlace(input: StructuredPlaceNotesInput): Promise<{
  country: KbCountry | null;
  city: KbCity | null;
  hotel: KbEntity | null;
}> {
  const countries = await listActiveKbCountries();
  const cityLists = await Promise.all(
    countries.map(async (country) => ({
      country,
      cities: await listActiveKbCitiesForCountry(country.id),
    })),
  );
  const allCities = cityLists.flatMap((row) => row.cities);
  const destination =
    shopCityFromStay(input.destination) || input.destination?.trim() || "";
  const hint = shopCityFromStay(input.cityHint) || input.cityHint?.trim() || "";

  let country: KbCountry | null = null;
  let city: KbCity | null = null;
  if (destination) {
    country = resolveCountryByName(destination, countries);
    city = country ? null : resolveCityByName(destination, allCities);
    if (city) {
      country = countries.find((row) => row.id === city!.country_id) ?? null;
    }
  }
  if (!country && !city && hint) {
    country = resolveCountryByName(hint, countries);
    city = country ? null : resolveCityByName(hint, allCities);
    if (city) {
      country = countries.find((row) => row.id === city!.country_id) ?? null;
    }
  }

  let hotel: KbEntity | null = null;
  const hotelName = input.hotelName?.trim() || "";
  if (hotelName) {
    const rows = await listActiveKbEntities({
      q: hotelName,
      entity_type: "hotel",
      include_placeholders: false,
      include_not_yet_contracted: true,
      city_id: city?.id,
      country_id: city ? undefined : country?.id,
      limit: 8,
    });
    const kept = rows.filter(
      (row) => !isAdvisorSmokeHotel({ name: row.name, externalKey: row.external_key }),
    );
    hotel =
      kept.find((row) => row.name.toLowerCase() === hotelName.toLowerCase()) ??
      kept.find((row) => includesName(row.name, hotelName) || includesName(hotelName, row.name)) ??
      kept[0] ??
      null;
    if (hotel?.city_id && !city) {
      city = allCities.find((row) => row.id === hotel!.city_id) ?? null;
    }
    if (hotel?.country_id && !country) {
      country = countries.find((row) => row.id === hotel!.country_id) ?? null;
    }
  }

  return { country, city, hotel };
}

function buildWhen(input: {
  placeName: string;
  cityFacts: KbDestinationFacts | null;
  countryFacts: KbCountryFacts | null;
  windows: KbCountrySeasonWindow[];
  stay: PlaceStayWindow;
  full: boolean;
  cityScoped: boolean;
  otherPlaces: string[];
}): PlaceWhen {
  const cityWhen = publicText(input.cityFacts?.best_time_to_visit);
  const countryWhen = publicText(input.countryFacts?.best_season);
  const scope = {
    placeName: input.placeName,
    otherPlaces: input.otherPlaces,
    stay: input.stay,
    cityScoped: input.cityScoped,
  };
  const publicWindows = input.windows
    .map((window) => seasonRow(window, scope))
    .filter((row): row is PlaceSeasonRow => Boolean(row));
  const months = monthsTouchedByTravel(input.stay.check_in, input.stay.check_out);
  const stayHit = input.stay.dates_passed
    ? pickStaySeason(input.windows, months)
    : null;
  const staySeason = stayHit ? seasonRow(stayHit, scope) : null;
  const staySummary = staySeason
    ? [staySeason.label, staySeason.months].filter(Boolean).join(" · ")
    : null;
  const summary = input.stay.dates_passed
    ? staySummary || cityWhen || countryWhen
    : cityWhen || countryWhen;
  return {
    summary,
    stay_season: staySeason,
    seasons: input.stay.dates_passed
      ? staySeason
        ? [staySeason]
        : []
      : publicWindows,
    heads_up: input.stay.dates_passed
      ? seasonHeadsUp(input.placeName, staySeason, input.stay)
      : null,
  };
}

async function cityAirport(city: KbCity): Promise<KbAirport | null> {
  if (!city.preferred_airport_id) return null;
  return findActiveKbAirportById(city.preferred_airport_id);
}

function airportArrival(airport: KbAirport | null): string | null {
  const code = airport?.iata_code?.trim().toUpperCase() || null;
  const name = publicText(airport?.name);
  if (name && code) return placeMessages.note.airportArrival(name, code);
  return code || name;
}

function expandAirportCode(text: string | null, airport: KbAirport | null): string | null {
  const raw = publicText(text);
  const arrival = airportArrival(airport);
  const code = airport?.iata_code?.trim().toUpperCase() || null;
  if (!raw) return arrival;
  if (!code || !arrival || arrival === code) return raw;
  return publicText(raw.replace(new RegExp(`\\b${code}\\b`, "g"), arrival));
}

function scopeGettingThere(
  countryLine: string | null,
  cityName: string,
  airport: KbAirport | null,
): string | null {
  const raw = publicText(countryLine);
  const airportCode = airport?.iata_code?.trim().toUpperCase() || null;
  if (!raw) return airportArrival(airport);
  const codes: string[] = raw.match(/\b[A-Z]{3}\b/g) ?? [];
  if (airportCode && codes.includes(airportCode)) {
    let scoped = raw;
    for (const code of codes) {
      if (code !== airportCode) {
        scoped = scoped.replace(new RegExp(`\\b${code}\\b(?:\\s+or\\s+)?`, "g"), "");
      }
    }
    return expandAirportCode(scoped.replace(/\s{2,}/g, " "), airport);
  }
  if (includesName(raw, cityName)) return expandAirportCode(firstSentence(raw, 180), airport);
  return airportArrival(airport);
}

async function buildCityWhere(input: {
  city: KbCity;
  country: KbCountry | null;
  facts: KbCountryFacts | null;
  tripStyle: KbTripStyle | null;
  rank: StructuredPlaceNotesInput;
  full: boolean;
}): Promise<PlaceWhere> {
  const bundle = await loadKbCityPlaceBundle({
    city_id: input.city.id,
    trip_style: input.tripStyle,
  });
  const facts = bundle?.facts ?? null;
  const familyNote = publicText(bundle?.audience_note?.note);
  const bestFor = firstSentence(facts?.best_for, 120);
  const neighbourhoods = rankRows(
    withAreaChooseIf(parseNeighbourhoods(facts?.staff_notes ?? null, input.city.name)),
    input.rank,
    { familyNote, bestFor },
  );
  const airport = await cityAirport(input.city);
  return {
    ideal_nights: firstSentence(facts?.ideal_length_of_stay, 120),
    vibe: firstSentence(facts?.vibe, 180),
    best_for: bestFor,
    family_note: familyNote,
    neighbourhoods,
    cities: [],
    getting_there: scopeGettingThere(input.facts?.getting_there ?? null, input.city.name, airport),
    getting_around: firstSentence(input.facts?.getting_around, 180),
    first_trip_shape: null,
  };
}

async function buildCountryWhere(input: {
  country: KbCountry;
  facts: KbCountryFacts | null;
  cities: KbCity[];
  tripStyle: KbTripStyle | null;
  rank: StructuredPlaceNotesInput;
  stay: PlaceStayWindow;
  full: boolean;
}): Promise<PlaceWhere> {
  const ranked = await rankCountryCities({
    country: input.country,
    cities: input.cities,
    tripStyle: input.tripStyle,
    rank: input.rank,
    stay: input.stay,
    full: input.full,
  });
  const shape = ranked.itinerary
    ? [
        ranked.itinerary.title,
        ranked.itinerary.duration_nights != null ? `${ranked.itinerary.duration_nights} nights` : null,
        firstSentence(ranked.itinerary.destination_summary, 140),
      ]
        .filter(Boolean)
        .join(" — ")
    : null;
  return {
    ideal_nights: firstSentence(input.facts?.ideal_trip_length, 180),
    vibe: firstSentence(input.facts?.general_notes, 180),
    best_for: null,
    family_note: null,
    neighbourhoods: [],
    cities: ranked.cities,
    getting_there: firstSentence(input.facts?.getting_there, 180),
    getting_around: firstSentence(input.facts?.getting_around, 180),
    first_trip_shape: publicText(shape),
  };
}

function buildVisa(
  countryName: string,
  passport: string,
  visa: KbCountryVisaRule | null,
  applyIn: string | null,
  travelFrom: string | null,
  full: boolean,
): PlaceVisa {
  if (!visa) {
    return {
      passport,
      summary: placeMessages.note.visaMissing(countryName, passport),
      entry_type: null,
      fee: null,
      processing: null,
      where_to_apply: null,
      apply_in: applyIn,
      documents: [],
      tips: null,
      alternate: null,
      official_url: null,
      heads_up: null,
    };
  }
  const processing = publicText(visa.processing_text);
  return {
    passport,
    summary: publicText(visa.summary),
    entry_type: visaLabel(visa.entry_type),
    fee: publicText(visa.fee_text),
    processing,
    where_to_apply: publicText(visa.where_to_apply),
    apply_in: applyIn,
    documents: full ? visaDocuments(visa.documents_text) : visaDocuments(visa.documents_text).slice(0, 4),
    tips: full ? publicText(visa.advisor_tips) : firstSentence(visa.advisor_tips, 180),
    alternate: publicText(visa.alternate_routes),
    official_url: publicText(visa.official_url),
    heads_up: visaLeadTimeHeadsUp(processing, travelFrom),
  };
}

function toItinerary(row: KbItinerary): PlaceItinerary | null {
  const title = publicText(row.title);
  if (!title) return null;
  return {
    title,
    nights: row.duration_nights,
    route: firstSentence(row.destination_summary, 160),
    suits: firstSentence(row.suits, 80),
  };
}

async function buildHotelBrief(hotel: KbEntity): Promise<PlaceHotelBrief> {
  const details = await findKbHotelDetails(hotel.id);
  return {
    name: hotel.name,
    brand: publicText(hotel.brand),
    city: null,
    area: publicText(details?.guide_area),
    about: firstSentence(hotel.description, 220),
    advisor_note: firstSentence(hotel.advisor_take, 180),
  };
}

function synthesizeNotes(result: StructuredPlaceNotes): string | null {
  if (!result.matched) return null;
  const lines: string[] = [];
  const placeName = result.place.city || result.place.country || result.title;
  if (placeName) lines.push(placeName);
  if (result.when) {
    lines.push("When to go");
    if (result.when.summary) lines.push(result.when.summary);
    if (result.when.stay_season) {
      const season = result.when.stay_season;
      const seasonLine = joinSentences([
        season.label,
        season.months,
        season.climate,
        season.watch_out,
        season.book_ahead,
      ]);
      if (seasonLine) lines.push(seasonLine);
    }
    for (const season of result.when.seasons) {
      if (result.when.stay_season && season.label === result.when.stay_season.label) continue;
      const seasonLine = joinSentences([
        season.label,
        season.months,
        season.climate,
        season.best_for,
        season.watch_out,
      ]);
      if (seasonLine) lines.push(seasonLine);
    }
    if (result.when.heads_up) lines.push(result.when.heads_up);
  }
  if (result.where) {
    lines.push("Where to stay");
    if (result.where.ideal_nights) lines.push(result.where.ideal_nights);
    if (result.where.vibe) lines.push(result.where.vibe);
    if (result.where.best_for) lines.push(result.where.best_for);
    if (result.where.family_note) lines.push(result.where.family_note);
    for (const row of result.where.neighbourhoods) {
      lines.push([row.name, row.why, row.choose_if].filter(Boolean).join(" — "));
    }
    for (const row of result.where.cities) {
      lines.push(
        [row.name, row.nights, row.why, row.choose_if].filter(Boolean).join(" — "),
      );
    }
    if (result.where.getting_there) lines.push(result.where.getting_there);
    if (result.where.getting_around) lines.push(result.where.getting_around);
    if (result.where.first_trip_shape) lines.push(result.where.first_trip_shape);
  }
  if (result.visa) {
    lines.push("Visa");
    lines.push(
      [
        result.visa.summary,
        result.visa.entry_type,
        result.visa.fee,
        result.visa.processing,
        result.visa.where_to_apply,
      ]
        .filter(Boolean)
        .join(". "),
    );
    if (result.visa.heads_up) lines.push(result.visa.heads_up);
  }
  if (result.itineraries.length > 0) {
    lines.push("Itineraries");
    for (const row of result.itineraries) {
      lines.push([row.title, row.nights != null ? `${row.nights} nights` : null, row.route, row.suits].filter(Boolean).join(" — "));
    }
  }
  if (result.logistics) {
    for (const [label, value] of Object.entries(result.logistics)) {
      if (value) lines.push(`${label}: ${value}`);
    }
  }
  if (result.hotel) {
    lines.push(result.hotel.name);
    if (result.hotel.area) lines.push(result.hotel.area);
    if (result.hotel.about) lines.push(result.hotel.about);
    if (result.hotel.advisor_note) lines.push(result.hotel.advisor_note);
  }
  if (result.experiences.length > 0) {
    for (const row of result.experiences) {
      lines.push(
        [row.name, row.why, row.who_it_suits, row.lead_time, row.veg_jain]
          .filter(Boolean)
          .join(" — "),
      );
    }
  }
  const notes = lines.map((line) => line.trim()).filter(Boolean).join("\n");
  return notes || placeMessages.note.notMatched;
}

/** Structured Atlas place brief. Hotel shopping stays on hotel_find. */
export async function loadStructuredPlaceNotes(
  input: StructuredPlaceNotesInput,
): Promise<StructuredPlaceNotes> {
  const stay = stayWindow(input.travelFrom, input.travelTo);
  const basis = shortlistBasis(input, stay);
  const topic = input.topic;
  const full = input.full === true;
  if (topic === "hotel" && !input.hotelName?.trim()) {
    return emptyResult(topic, stay, basis);
  }
  if (!input.destination?.trim() && !input.cityHint?.trim() && !input.hotelName?.trim()) {
    return emptyResult(topic, stay, basis);
  }

  const resolved = await resolvePlace(input);
  const matched = Boolean(resolved.country || resolved.city || resolved.hotel);
  if (!matched) return emptyResult(topic, stay, basis);

  const setting = await getKnowledgeBaseSetting();
  const passport =
    countryCodeFrom(input.passportCountryCode) ||
    countryCodeFrom(setting.default_passport_country_code);
  const tripStyle = tripStyleFromParty(input.adults, input.children, input);
  const cityScoped =
    Boolean(resolved.city) &&
    input.scope !== "country" &&
    !(resolved.country && input.destination?.trim().toLowerCase() === resolved.country.name.toLowerCase());

  let countryFacts: KbCountryFacts | null = null;
  let windows: KbCountrySeasonWindow[] = [];
  let visaRule: KbCountryVisaRule | null = null;
  let countryCities: KbCity[] = [];
  if (resolved.country) {
    if (passport) {
      const bundle = await loadKbCountryPlaceBundle({
        country_code: resolved.country.country_code,
        passport_country_code: passport,
      });
      countryFacts = bundle?.facts ?? null;
      windows =
        bundle?.seasonWindows ??
        (await listActiveKbCountrySeasonWindows(resolved.country.id));
      visaRule = bundle?.visa ?? null;
      countryCities = bundle?.cities ?? [];
    } else {
      const [facts, seasonWindows, cities] = await Promise.all([
        findKbCountryFacts(resolved.country.id),
        listActiveKbCountrySeasonWindows(resolved.country.id),
        listActiveKbCitiesForCountry(resolved.country.id),
      ]);
      countryFacts = facts;
      windows = seasonWindows;
      countryCities = cities;
    }
  }

  const cityBundle = resolved.city
    ? await loadKbCityPlaceBundle({
        city_id: resolved.city.id,
        trip_style: tripStyle,
      })
    : null;

  const placeName =
    resolved.city?.name || resolved.country?.name || resolved.hotel?.name || null;
  const result: StructuredPlaceNotes = {
    matched: true,
    title: placeName,
    topic,
    place: {
      city: resolved.city?.name ?? null,
      country: resolved.country?.name ?? null,
    },
    stay,
    shortlist_basis: basis,
    when: null,
    where: null,
    visa: null,
    itineraries: [],
    logistics: null,
    hotel: null,
    notes: null,
    hotels: [],
    experiences: [],
  };

  if (wantsWhen(topic) && placeName) {
    result.when = buildWhen({
      placeName,
      cityFacts: cityScoped ? cityBundle?.facts ?? null : null,
      countryFacts,
      windows,
      stay,
      full,
      cityScoped,
      otherPlaces: visitCities(countryCities)
        .map((city) => city.name)
        .filter((name) => name !== placeName),
    });
    if (!result.when.summary && result.when.seasons.length === 0) {
      result.when.summary = placeMessages.note.whenMissing(placeName);
    }
  }

  if (wantsWhere(topic)) {
    if (cityScoped && resolved.city) {
      result.where = await buildCityWhere({
        city: resolved.city,
        country: resolved.country,
        facts: countryFacts,
        tripStyle,
        rank: input,
        full,
      });
    } else if (resolved.country) {
      result.where = await buildCountryWhere({
        country: resolved.country,
        facts: countryFacts,
        cities: countryCities,
        tripStyle,
        rank: input,
        stay,
        full,
      });
    }
    if (
      result.where &&
      result.where.neighbourhoods.length === 0 &&
      result.where.cities.length === 0 &&
      !result.where.vibe
    ) {
      result.where.vibe = placeMessages.note.whereMissing(
        placeName || result.place.country || result.title || result.topic,
      );
    }
    if (
      result.when &&
      !result.when.heads_up &&
      stay.nights != null &&
      result.where?.ideal_nights
    ) {
      const firstStay = firstStayNights(result.where.ideal_nights);
      if (firstStay != null && stay.nights < firstStay) {
        result.when.heads_up = placeMessages.note.stayLengthHeadsUp(
          stay.nights,
          result.where.ideal_nights,
        );
      }
    }
  }

  if (topic === "visa" && resolved.country) {
    if (!passport) {
      result.visa = {
        passport: "",
        summary: placeMessages.note.visaPassportMissing(resolved.country.name),
        entry_type: null,
        fee: null,
        processing: null,
        where_to_apply: null,
        apply_in: input.applyIn?.trim() || null,
        documents: [],
        tips: null,
        alternate: null,
        official_url: null,
        heads_up: null,
      };
    } else {
      result.visa = buildVisa(
        resolved.country.name,
        passport,
        visaRule,
        input.applyIn?.trim() || null,
        stay.check_in,
        full,
      );
    }
  }

  if (topic === "itinerary" && resolved.country) {
    const rows = await listKbItineraries({
      country_id: resolved.country.id,
      active_only: true,
      limit: full ? 12 : 6,
    });
    result.itineraries = rows
      .map(toItinerary)
      .filter((row): row is PlaceItinerary => Boolean(row));
  }

  if (
    topic === "length" ||
    topic === "money" ||
    topic === "etiquette" ||
    topic === "getting"
  ) {
    const money =
      [publicText(countryFacts?.currency_code), publicText(countryFacts?.currency_notes)]
        .filter(Boolean)
        .join(". ") || null;
    result.logistics = {
      length:
        topic === "length"
          ? firstSentence(
              cityScoped
                ? cityBundle?.facts?.ideal_length_of_stay
                : countryFacts?.ideal_trip_length,
              180,
            )
          : null,
      money: topic === "money" ? money : null,
      etiquette: topic === "etiquette" ? firstSentence(countryFacts?.etiquette_notes, 220) : null,
      getting_there:
        topic === "getting"
          ? cityScoped && resolved.city
            ? scopeGettingThere(
                countryFacts?.getting_there ?? null,
                resolved.city.name,
                await cityAirport(resolved.city),
              )
            : firstSentence(countryFacts?.getting_there, 220)
          : null,
      getting_around: topic === "getting" ? firstSentence(countryFacts?.getting_around, 220) : null,
      safety: null,
    };
  }

  if (topic === "hotel") {
    if (resolved.hotel) {
      const brief = await buildHotelBrief(resolved.hotel);
      brief.city = resolved.city?.name ?? null;
      result.hotel = brief;
      result.title = resolved.hotel.name;
    } else {
      result.matched = false;
      result.notes = placeMessages.note.hotelMissing(input.hotelName!.trim());
      return result;
    }
  }

  if (wantsExperiences(topic)) {
    const place = resolved.city?.name || resolved.country?.name;
    if (place) {
      try {
        const limits = experienceLimits(topic, full);
        let experiencePlaces = cityScoped ? [place] : [];
        if (!cityScoped && resolved.country) {
          const rankedNames = (result.where?.cities ?? [])
            .map((row) => row.name)
            .filter(Boolean);
          if (rankedNames.length > 0) {
            experiencePlaces = rankedNames;
          } else {
            const ranked = await rankCountryCities({
              country: resolved.country,
              cities: countryCities,
              tripStyle,
              rank: input,
              stay,
              full,
            });
            experiencePlaces =
              ranked.cities.map((row) => row.name).filter(Boolean).length > 0
                ? ranked.cities.map((row) => row.name)
                : visitCities(countryCities).map((city) => city.name);
          }
        }
        if (experiencePlaces.length === 0) experiencePlaces = [place];
        const rows: Awaited<ReturnType<typeof listKbExperiencesForPlaceSuggest>> = [];
        for (const experiencePlace of experiencePlaces) {
          if (rows.length >= limits.activityLimit + limits.restaurantLimit) break;
          const hits = await listKbExperiencesForPlaceSuggest({
            place: experiencePlace,
            activityLimit: Math.max(limits.activityLimit - rows.filter((row) => row.kind === "activity").length, 0),
            restaurantLimit: Math.max(
              limits.restaurantLimit - rows.filter((row) => row.kind === "restaurant").length,
              0,
            ),
            preferFamily: input.preferFamily,
            preferCouples: input.preferCouples,
            preferVeg: input.preferVeg,
            preferMobility: input.preferMobility,
            prefHints: input.prefHints,
          });
          for (const hit of hits) {
            if (rows.some((row) => row.kind === hit.kind && row.name === hit.name)) continue;
            rows.push(hit);
          }
        }
        result.experiences = rows
          .filter((hit) => !DEMO_TEXT.test([hit.name, hit.why].filter(Boolean).join(" ")))
          .map((hit) => ({
            kind: hit.kind,
            name: hit.name,
            city: hit.city,
            guide_type: hit.guide_type,
            who_it_suits: publicText(hit.who_it_suits),
            lead_time: publicText(hit.lead_time),
            veg_jain: publicText(hit.veg_jain),
            why: publicText(hit.why),
          }));
      } catch {
        result.experiences = [];
      }
      if (result.experiences.length === 0 && topic !== "overview") {
        result.notes = placeMessages.note.experiencesMissing(place);
      }
    }
  }

  result.notes = result.notes ?? synthesizeNotes(result);
  return result;
}
