import type { HotelPriceTier } from "@pureluxe/db";

import {
  isHotelFitPreference,
  meaningfulMobilityNotes,
} from "./planning-pack";
import type { TeamClientBrief } from "./team-desk";

export type ClientFitHint = {
  label: string;
  sentiment: "prefer" | "avoid" | "require" | "diet" | "mobility";
};

export type ClientPlanningContext = {
  selected: boolean;
  client_name: string | null;
  tier: string | null;
  hints: ClientFitHint[];
  note: string | null;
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

/** Preference, diet, and mobility labels used to rank hotels for the lead client. */
export function prefHintsFromClientBrief(brief: TeamClientBrief | null): string[] {
  if (!brief) return [];
  const hints: string[] = [];
  for (const pref of brief.preferences) {
    if (!isHotelFitPreference(pref.category)) continue;
    const label = clean(pref.label);
    if (!label) continue;
    hints.push(pref.sentiment === "avoid" ? `avoid:${label}` : label);
  }
  for (const diet of brief.health?.dietary_restrictions ?? []) {
    const line = clean(diet);
    if (line) hints.push(line);
  }
  const mobility = meaningfulMobilityNotes(brief.health?.mobility_notes);
  if (mobility) hints.push(mobility);
  return hints;
}

export function clientFitHintsFromBrief(brief: TeamClientBrief | null): ClientFitHint[] {
  if (!brief) return [];
  const hints: ClientFitHint[] = [];
  for (const pref of brief.preferences) {
    // Flight seat / airline prefs stay off hotel fit (C6).
    if (!isHotelFitPreference(pref.category)) continue;
    const label = clean(pref.label);
    if (!label) continue;
    const sentiment =
      pref.sentiment === "avoid" || pref.sentiment === "require" || pref.sentiment === "prefer"
        ? pref.sentiment
        : "prefer";
    hints.push({ label, sentiment });
  }
  for (const diet of brief.health?.dietary_restrictions ?? []) {
    const line = clean(diet);
    if (line) hints.push({ label: line, sentiment: "diet" });
  }
  // Mobility is never labelled as diet. “No” / none is not a mobility need.
  const mobility = meaningfulMobilityNotes(brief.health?.mobility_notes);
  if (mobility) hints.push({ label: mobility, sentiment: "mobility" });
  return hints;
}

/** VIP and VVIP default to the top hotel tier unless the advisor names a tier or hotel. */
export function hotelTierFromClientTier(slug: string | null | undefined): HotelPriceTier | null {
  const tier = slug?.trim().toLowerCase();
  if (tier === "vvip" || tier === "vip") return "Tier 1";
  return null;
}

export function clientPlanningContext(brief: TeamClientBrief | null): ClientPlanningContext {
  if (!brief) {
    return {
      selected: false,
      client_name: null,
      tier: null,
      hints: [],
      note: "No client is on this trip yet. Hotel and room results are destination-general.",
    };
  }
  const hints = clientFitHintsFromBrief(brief);
  return {
    selected: true,
    client_name: brief.display_name,
    tier: brief.tier.label,
    hints,
    note:
      hints.length > 0
        ? `Curated for ${brief.display_name}.`
        : `${brief.display_name} has no preferences, diet, or mobility notes on file. Ranked for party and destination.`,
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

function fitLine(text: string, hints: ClientFitHint[], empty: string): string {
  if (hints.length === 0) return empty;
  const fits: string[] = [];
  const watch: string[] = [];
  const unconfirmed: string[] = [];
  for (const hint of hints) {
    const matched = matchesText(text, hint.label);
    if (hint.sentiment === "avoid") {
      if (matched) watch.push(hint.label);
      continue;
    }
    if (matched) {
      fits.push(hint.label);
      continue;
    }
    if (hint.sentiment === "require" || hint.sentiment === "mobility" || hint.sentiment === "diet") {
      unconfirmed.push(hint.label);
    }
  }
  const parts: string[] = [];
  if (fits.length > 0) parts.push(`Fits: ${fits.join(", ")}`);
  if (watch.length > 0) parts.push(`Watch: ${watch.join(", ")}`);
  if (unconfirmed.length > 0) parts.push(`Cannot confirm: ${unconfirmed.join(", ")}`);
  return parts.join(". ") || empty;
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
    /** hotel_get stay brief / facts block. */
    facts?: string | null;
    markets?: string[] | null;
    stay_rules?: string[] | null;
    benefits?: string[] | null;
    transfers?: string[] | null;
  },
  brief: TeamClientBrief | null,
): string {
  const context = clientPlanningContext(brief);
  if (!context.selected) return context.note ?? "Destination-general hotel.";
  const text = [
    hotel.name,
    hotel.city,
    hotel.area,
    hotel.why,
    hotel.choose_if,
    hotel.partner,
    hotel.facts,
    ...(hotel.style_tags ?? []),
    ...(hotel.markets ?? []),
    ...(hotel.stay_rules ?? []),
    ...(hotel.benefits ?? []),
    ...(hotel.transfers ?? []),
  ]
    .filter(Boolean)
    .join(" ");
  return fitLine(
    text,
    context.hints,
    `${context.client_name} has no matching hotel preference on this record.`,
  );
}

/**
 * Room-fit hints: hotel prefs plus party occupancy and accessibility cues
 * so rates_search can flag connecting / family / accessible rooms.
 */
export function roomFitHintsFromBrief(brief: TeamClientBrief | null): ClientFitHint[] {
  const hints = clientFitHintsFromBrief(brief);
  if (!brief) return hints;

  const children = brief.travellers.filter(
    (row) => row.party_role === "child" || row.party_role === "infant",
  );
  if (children.length > 0) {
    for (const label of ["family", "connecting", "interconnecting", "suite", "twin"]) {
      if (!hints.some((hint) => hint.label.toLowerCase() === label)) {
        hints.push({ label, sentiment: "prefer" });
      }
    }
  }

  if (meaningfulMobilityNotes(brief.health?.mobility_notes)) {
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

/** Party, diet, and mobility flags used to rank activities and restaurants. */
export function experienceRankFromClient(
  brief: TeamClientBrief | null,
  party: { adults?: number; children?: number },
  query: string,
): ExperienceRankHints {
  const hints = prefHintsFromClientBrief(brief);
  const blob = [...hints, query].join(" ");
  const children = party.children ?? 0;
  return {
    preferFamily: children > 0 || /\bfamil\w*|\bkids?\b|\bchildren\b/i.test(blob),
    preferCouples:
      children === 0 &&
      party.adults === 2 &&
      /\bhoneymoon\b|\bcouples?\b|\bromantic\b/i.test(blob),
    preferVeg: /\bvegetarian\b|\bvegan\b|\bjain\b|\bveg\b/i.test(blob),
    preferMobility: Boolean(meaningfulMobilityNotes(brief?.health?.mobility_notes)),
    prefHints: hints,
  };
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
): { client_fit: string; recommended_for_client: boolean } {
  const context = clientPlanningContext(brief);
  if (!context.selected) {
    return {
      client_fit: context.note ?? "Destination-general experience.",
      recommended_for_client: false,
    };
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
  const client_fit = fitLine(
    text,
    context.hints,
    `${context.client_name} has no matching preference on this activity or restaurant.`,
  );
  const recommended_for_client =
    context.hints.length > 0 &&
    client_fit.startsWith("Fits:") &&
    !client_fit.includes("Watch:");
  return { client_fit, recommended_for_client };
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
): { client_fit: string; recommended_for_client: boolean } {
  const context = clientPlanningContext(brief);
  if (!context.selected) {
    return {
      client_fit: context.note ?? "Destination-general room.",
      recommended_for_client: false,
    };
  }
  const hints = roomFitHintsFromBrief(brief);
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
  let client_fit = fitLine(
    text,
    hints,
    `${context.client_name} has no matching room preference on this rate.`,
  );

  if (!brief) {
    return { client_fit, recommended_for_client: false };
  }

  // travellers[] excludes the lead — count the lead as one person on the pack.
  const children = brief.travellers.filter(
    (row) => row.party_role === "child" || row.party_role === "infant",
  ).length;
  const partySize = 1 + brief.travellers.length;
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
    const watch = `occupancy ${occupancyHint} may be tight for party of ${partySize}`;
    client_fit = client_fit.includes("Watch:")
      ? `${client_fit}, ${watch}`
      : `${client_fit}. Watch: ${watch}`;
  }

  const recommended_for_client =
    hints.length > 0 &&
    client_fit.startsWith("Fits:") &&
    !client_fit.includes("Watch:") &&
    !client_fit.includes("Cannot confirm:");
  return { client_fit, recommended_for_client };
}
