import type {
  HotelSuggestParty,
  KbHotelGuideScoreFactorKey,
  KbHotelGuideScoreFactors,
} from "@pureluxe/db";

/** Stay need taken from a client pack, party, or advisor ask. */
export type StayNeedKind =
  | "party"
  | "prefer"
  | "avoid"
  | "require"
  | "diet"
  | "mobility"
  | "ask";

export type StayNeed = {
  kind: StayNeedKind;
  label: string;
  factors: KbHotelGuideScoreFactorKey[];
  terms: string[];
  hard: boolean;
};

export type StayMatchEvidence = "matrix" | "notes" | "unknown" | "clash";

export type StayMatchPart = {
  need: string;
  kind: StayNeedKind;
  match: number | null;
  evidence: StayMatchEvidence;
};

/** Structured match only. The host writes the advisor sentence. */
export type StayMatchResult = {
  percent: number | null;
  scored_needs: number;
  known_needs: number;
  hard_fail: boolean;
  parts: StayMatchPart[];
};

export type StayMatchHotel = {
  name?: string | null;
  area?: string | null;
  why?: string | null;
  choose_if?: string | null;
  partner?: string | null;
  style_tags?: string[] | null;
  guide_score_factors?: KbHotelGuideScoreFactors | null;
  amenities?: string[] | null;
  dining_notes?: string | null;
  wellness_notes?: string | null;
  best_for?: string[] | null;
  not_ideal_for?: string[] | null;
};

type NeedRule = {
  test: RegExp;
  label: string;
  factors: KbHotelGuideScoreFactorKey[];
  terms: string[];
};

const NEED_RULES: NeedRule[] = [
  {
    test: /\bfamil\w*|\bkids?\b|\bchildren\b|\bconnecting\b|\binterconnecting\b|\bteen/i,
    label: "family",
    factors: ["family", "rooms"],
    terms: ["family", "kids", "children", "connecting", "interconnecting"],
  },
  {
    test: /\bspa\b|\bwellness\b|\bonsen\b/i,
    label: "spa",
    factors: ["wellness"],
    terms: ["spa", "wellness", "onsen"],
  },
  {
    test: /\bquiet\b|\bcalm\b|\bpeaceful\b|\bnoise\b/i,
    label: "quiet",
    factors: ["neighbourhood", "character"],
    terms: ["quiet", "calm", "peaceful"],
  },
  {
    test: /\bview\b|\bprivacy\b|\bocean\b|\bbeach\b|\bfuji\b/i,
    label: "view",
    factors: ["views_and_privacy"],
    terms: ["view", "privacy", "ocean", "beach"],
  },
  {
    test: /\bfood\b|\bdining\b|\brestaurant\b|\bculinary\b/i,
    label: "dining",
    factors: ["food_and_beverage"],
    terms: ["dining", "restaurant", "food"],
  },
  {
    test: /\bindian\b|\bjain\b|\bvegetarian\b|\bvegan\b|\bpescatarian\b|\bveg\b|\bhalal\b|\bkosher\b|\bdiet\b|\bpeanut|\bnut\b|\ballerg/i,
    label: "diet",
    factors: ["food_and_beverage", "indian_client_fit"],
    terms: ["vegetarian", "jain", "vegan", "indian", "veg", "halal", "kosher", "peanut", "nut", "allergy"],
  },
  {
    test: /\bservice\b|\bbutler\b|\battentive\b/i,
    label: "service",
    factors: ["service", "support"],
    terms: ["service", "butler"],
  },
  {
    test: /\bmobil\w*|\bwheelchair\b|\baccessib\w*|\bstep-?free\b|\belevator\b|\blift\b|\blimited walking\b/i,
    label: "mobility",
    factors: ["access", "support"],
    terms: ["accessible", "wheelchair", "step-free", "elevator", "lift"],
  },
  {
    test: /\bbusiness\b|\bmeeting\b|\bwork\b/i,
    label: "business",
    factors: ["access", "support", "consistency"],
    terms: ["business", "meeting"],
  },
  {
    test: /\bhoneymoon\b|\bromantic\b|\bcouples?\b/i,
    label: "couples",
    factors: ["views_and_privacy", "character", "wellness"],
    terms: ["honeymoon", "romantic", "couples"],
  },
  {
    test: /\bnightlife\b|\bparty\b|\bclub\b/i,
    label: "nightlife",
    factors: ["neighbourhood", "character"],
    terms: ["nightlife", "club"],
  },
];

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
  "need",
  "needs",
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
  if (!needle) return false;
  if (haystack.includes(needle)) return true;
  const parts = tokens(label);
  return parts.length > 0 && parts.some((part) => haystack.includes(part));
}

function hotelText(hotel: StayMatchHotel): string {
  return [
    hotel.name,
    hotel.area,
    hotel.why,
    hotel.choose_if,
    hotel.partner,
    hotel.dining_notes,
    hotel.wellness_notes,
    ...(hotel.style_tags ?? []),
    ...(hotel.amenities ?? []),
    ...(hotel.best_for ?? []),
    ...(hotel.not_ideal_for ?? []),
  ]
    .filter(Boolean)
    .join(" ");
}

function notesHit(hotel: StayMatchHotel, terms: string[]): boolean {
  const blob = hotelText(hotel);
  if (!blob) return false;
  return terms.some((term) => matchesText(blob, term));
}

function notIdealHit(hotel: StayMatchHotel, terms: string[]): boolean {
  const rows = hotel.not_ideal_for ?? [];
  if (rows.length === 0) return false;
  const blob = rows.join(" ");
  return terms.some((term) => matchesText(blob, term));
}

function factorPercent(
  factors: KbHotelGuideScoreFactors | null | undefined,
  keys: KbHotelGuideScoreFactorKey[],
): number | null {
  if (!factors) return null;
  const values: number[] = [];
  for (const key of keys) {
    const value = factors[key];
    if (value == null || !Number.isFinite(value)) continue;
    values.push(value);
  }
  if (values.length === 0) return null;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.round((average / 5) * 100);
}

function needKey(need: StayNeed): string {
  return `${need.kind}|${need.label.toLowerCase()}`;
}

function pushNeed(needs: StayNeed[], need: StayNeed): void {
  const key = needKey(need);
  if (needs.some((row) => needKey(row) === key)) return;
  const sameLabel = need.label.trim().toLowerCase();
  if (
    need.kind !== "avoid" &&
    needs.some(
      (row) => row.kind !== "avoid" && row.label.trim().toLowerCase() === sameLabel,
    )
  ) {
    return;
  }
  needs.push(need);
}

function ruleForText(text: string): NeedRule | null {
  return NEED_RULES.find((rule) => rule.test.test(text)) ?? null;
}

/** Main guide factor for a stay need label. Null when the label has no rule. */
export function stayNeedPrimaryFactor(need: string): KbHotelGuideScoreFactorKey | null {
  return ruleForText(need)?.factors[0] ?? null;
}

/** True when a hotel audience phrase speaks to this stay need. */
export function stayNeedRelatesTo(need: string, text: string): boolean {
  const label = need.trim();
  const phrase = text.trim();
  if (!label || !phrase) return false;
  const rule = ruleForText(label);
  if (rule) return rule.test.test(phrase);
  const haystack = phrase.toLowerCase();
  const needle = label.toLowerCase();
  return haystack.includes(needle) || needle.includes(haystack);
}

function needFromLabel(
  kind: StayNeedKind,
  label: string,
  hard: boolean,
): StayNeed {
  const rule = ruleForText(label);
  return {
    kind,
    label,
    factors: rule?.factors ?? [],
    terms: rule ? [...rule.terms, label] : [label],
    hard,
  };
}

function needsFromText(kind: StayNeedKind, text: string, hard: boolean): StayNeed[] {
  const needs: StayNeed[] = [];
  for (const rule of NEED_RULES) {
    if (!rule.test.test(text)) continue;
    if (rule.label === "nightlife" && kind !== "avoid") continue;
    pushNeed(needs, {
      kind: rule.label === "diet" && kind === "ask" ? "diet" : kind,
      label: rule.label === "diet" && kind !== "ask" ? text : rule.label,
      factors: rule.factors,
      terms: rule.terms,
      hard: hard || rule.label === "mobility" || kind === "require" || kind === "diet",
    });
  }
  if (needs.length === 0 && kind !== "ask" && kind !== "party") {
    pushNeed(needs, needFromLabel(kind, text, hard));
  }
  return needs;
}

/**
 * Build the stay-need matrix from party, client pref hints, and advisor ask.
 * Destination-only ask text produces no needs.
 */
export function stayNeedsFromRankContext(
  party?: HotelSuggestParty | null,
): StayNeed[] {
  const needs: StayNeed[] = [];
  const children = typeof party?.children === "number" ? party.children : 0;
  if (children > 0) {
    pushNeed(needs, {
      kind: "party",
      label: "family",
      factors: ["family", "rooms"],
      terms: ["family", "kids", "children", "connecting"],
      hard: false,
    });
  }

  for (const raw of party?.prefHints ?? []) {
    const text = clean(raw);
    if (!text) continue;
    const avoid = text.toLowerCase().startsWith("avoid:");
    const label = avoid ? text.slice(6).trim() : text;
    if (!label) continue;
    const kind: StayNeedKind = avoid
      ? "avoid"
      : /\bvegetarian|\bjain|\bvegan|\bpescatarian|\bveg\b|\bhalal|\bkosher|\bdiet|\bpeanut|\bnut\b|\ballerg/i.test(
            label,
          )
        ? "diet"
        : /\bmobil|\bwheelchair|\baccessib|\bstep-?free|\blimited walking/i.test(label)
          ? "mobility"
          : "prefer";
    const mapped = needsFromText(kind, label, kind === "diet" || kind === "mobility");
    for (const need of mapped) {
      pushNeed(needs, {
        ...need,
        kind,
        label: mapped.length === 1 ? label : need.label,
        hard: avoid || need.hard,
      });
    }
  }

  const ask = clean(party?.ask);
  if (ask) {
    const avoidNightlife = /\bavoid\b.+\bnightlife|\bno nightlife|\bwithout nightlife/i.test(
      ask,
    );
    for (const rule of NEED_RULES) {
      if (!rule.test.test(ask)) continue;
      if (rule.label === "nightlife") {
        if (!avoidNightlife) continue;
        pushNeed(needs, {
          kind: "avoid",
          label: "nightlife",
          factors: rule.factors,
          terms: rule.terms,
          hard: true,
        });
        continue;
      }
      const kind: StayNeedKind =
        rule.label === "diet" ? "diet" : rule.label === "mobility" ? "mobility" : "ask";
      pushNeed(needs, {
        kind,
        label: rule.label,
        factors: rule.factors,
        terms: rule.terms,
        hard: kind === "diet" || kind === "mobility",
      });
    }
  }

  return needs;
}

function scoreNeed(hotel: StayMatchHotel, need: StayNeed): StayMatchPart {
  const clash = notIdealHit(hotel, need.terms) || (need.kind === "avoid" && notesHit(hotel, need.terms));
  if (clash) {
    return { need: need.label, kind: need.kind, match: 0, evidence: "clash" };
  }
  if (need.kind === "avoid") {
    return { need: need.label, kind: need.kind, match: null, evidence: "unknown" };
  }

  const matrix = factorPercent(hotel.guide_score_factors, need.factors);
  const noted = notesHit(hotel, need.terms);
  if (matrix != null && noted) {
    return {
      need: need.label,
      kind: need.kind,
      match: Math.max(matrix, 75),
      evidence: "matrix",
    };
  }
  if (matrix != null) {
    return { need: need.label, kind: need.kind, match: matrix, evidence: "matrix" };
  }
  if (noted) {
    return { need: need.label, kind: need.kind, match: 75, evidence: "notes" };
  }
  return { need: need.label, kind: need.kind, match: null, evidence: "unknown" };
}

/** Score one hotel against known stay needs. Unknown hotel facts stay null, not zero. */
export function stayMatchForHotel(
  hotel: StayMatchHotel,
  needs: StayNeed[],
): StayMatchResult | null {
  if (needs.length === 0) return null;
  const parts = needs.map((need) => scoreNeed(hotel, need));
  const scored = parts.filter((part) => part.match != null);
  const percent =
    scored.length === 0
      ? null
      : Math.round(
          scored.reduce((sum, part) => sum + (part.match ?? 0), 0) / scored.length,
        );
  const hard_fail = needs.some((need, index) => {
    const part = parts[index];
    return Boolean(need.hard && part?.evidence === "clash");
  });
  return {
    percent,
    scored_needs: scored.length,
    known_needs: needs.length,
    hard_fail,
    parts,
  };
}

export function stayMatchRankValue(match: StayMatchResult | null | undefined): number {
  if (!match) return -1;
  if (match.hard_fail) return -1000;
  return match.percent ?? -1;
}
