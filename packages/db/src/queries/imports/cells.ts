/**
 * Excel cell coercions for workbook import (shared by tab parsers).
 */
import {
  KB_HOTEL_GUIDE_SCORE_FACTOR_KEYS,
  type KbContractStatus,
  type KbFeedbackVisibility,
  type KbHotelGuideScoreFactors,
  type KbHotelPriceTier,
  type KbTier,
  type KbTripStyle,
} from "../../schema";

export function cellText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const t = value.trim();
    return t.length > 0 ? t : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  const t = String(value).trim();
  return t.length > 0 ? t : null;
}

export function cellBool(
  value: unknown,
): { ok: true; value: boolean | null } | { ok: false } {
  const text = cellText(value);
  if (text == null) return { ok: true, value: null };
  const lower = text.toLowerCase();
  if (["true", "yes", "y", "1"].includes(lower)) {
    return { ok: true, value: true };
  }
  if (["false", "no", "n", "0"].includes(lower)) {
    return { ok: true, value: false };
  }
  return { ok: false };
}

export function cellNumber(
  value: unknown,
): { ok: true; value: number | null } | { ok: false } {
  if (value == null || value === "") return { ok: true, value: null };
  if (typeof value === "number" && Number.isFinite(value)) {
    return { ok: true, value };
  }
  const text = cellText(value);
  if (text == null) return { ok: true, value: null };
  const n = Number(text);
  if (!Number.isFinite(n)) return { ok: false };
  return { ok: true, value: n };
}

/** Pipe or comma list → trimmed unique strings. */
export function cellStringList(value: unknown): string[] {
  const text = cellText(value);
  if (!text) return [];
  return [
    ...new Set(
      text
        .split(/[|,]/)
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  ];
}

export function normalizeExternalKey(value: unknown): string | null {
  const text = cellText(value);
  if (!text) return null;
  return text.toLowerCase();
}

/** Excel date / ISO string → YYYY-MM-DD (UTC calendar day). */
export function cellDateIso(
  value: unknown,
): { ok: true; value: string | null } | { ok: false } {
  if (value == null || value === "") return { ok: true, value: null };
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { ok: true, value: value.toISOString().slice(0, 10) };
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    // Excel serial date (days since 1899-12-30)
    const utc = Date.UTC(1899, 11, 30) + value * 86400000;
    const d = new Date(utc);
    if (Number.isNaN(d.getTime())) return { ok: false };
    return { ok: true, value: d.toISOString().slice(0, 10) };
  }
  const text = cellText(value);
  if (text == null) return { ok: true, value: null };
  const iso = text.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { ok: false };
  return { ok: true, value: iso };
}

/** Kebab slug for BTS keys (rooms, seasons, experiences). */
export function slugLabel(name: string, fallback = "item"): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

/** Slug for BTS room_external_key = {hotel_key}__{slug(room_name)}. */
export function slugRoomName(name: string): string {
  return slugLabel(name, "room");
}

export function buildRoomExternalKey(
  hotelKey: string,
  roomName: string,
): string {
  return `${hotelKey}__${slugRoomName(roomName)}`;
}

/**
 * Experiences create key (frozen on create):
 * `{country}-{city}-{type}-{name}` slugs — includes country + type to avoid collisions.
 */
export function buildExperienceExternalKey(
  countryCode: string,
  cityName: string,
  entityType: string,
  experienceName: string,
): string {
  return [
    slugLabel(countryCode, "xx"),
    slugLabel(cityName, "city"),
    slugLabel(entityType, "type"),
    slugLabel(experienceName, "experience"),
  ].join("-");
}

export function parseKbTier(
  value: unknown,
): { ok: true; value: KbTier | null; legacy?: boolean } | { ok: false } {
  const text = cellText(value);
  if (!text) return { ok: true, value: null };
  const lower = text.toLowerCase();
  if (lower === "kb_verified") return { ok: true, value: "kb_verified" };
  if (lower === "kb_scraped") return { ok: true, value: "kb_scraped" };
  // Never invent llm_general from Excel
  if (lower === "llm_general") return { ok: false };
  return { ok: false };
}

export function parseFeedbackVisibility(
  value: unknown,
): { ok: true; value: KbFeedbackVisibility | null } | { ok: false } {
  const text = cellText(value);
  if (!text) return { ok: true, value: null };
  const lower = text.toLowerCase();
  if (lower === "staff" || lower === "studio" || lower === "client_safe") {
    return { ok: true, value: lower };
  }
  return { ok: false };
}

const TRIP_STYLES: readonly KbTripStyle[] = [
  "honeymoon",
  "family",
  "business",
  "solo",
  "group",
];

export function parseTripStyle(
  value: unknown,
): { ok: true; value: KbTripStyle | null } | { ok: false } {
  const text = cellText(value);
  if (!text) return { ok: true, value: null };
  const lower = text.toLowerCase() as KbTripStyle;
  return TRIP_STYLES.includes(lower)
    ? { ok: true, value: lower }
    : { ok: false };
}

export function parseContractStatus(
  value: unknown,
): { ok: true; value: KbContractStatus | null } | { ok: false } {
  const text = cellText(value);
  if (!text) return { ok: true, value: null };
  const lower = text.toLowerCase();
  if (
    lower === "contracted" ||
    lower === "not_yet_contracted" ||
    lower === "unknown"
  ) {
    return { ok: true, value: lower };
  }
  return { ok: false };
}

const LEGACY_LUXURY: Record<string, KbHotelPriceTier> = {
  ultra_luxury: "Tier 1",
  luxury: "Tier 2",
  premium: "Tier 3",
};

export function parseLuxuryBand(
  value: unknown,
):
  | { ok: true; value: KbHotelPriceTier | null; legacy: boolean }
  | { ok: false } {
  const text = cellText(value);
  if (!text) return { ok: true, value: null, legacy: false };
  const trimmed = text.trim();
  if (trimmed === "Tier 1" || trimmed === "Tier 2" || trimmed === "Tier 3") {
    return { ok: true, value: trimmed, legacy: false };
  }
  const legacy = LEGACY_LUXURY[trimmed.toLowerCase()];
  if (legacy) return { ok: true, value: legacy, legacy: true };
  // Also accept price_tier legacy column values with spaces
  const spaced = trimmed.toLowerCase().replace(/\s+/g, "_");
  if (LEGACY_LUXURY[spaced]) {
    return { ok: true, value: LEGACY_LUXURY[spaced]!, legacy: true };
  }
  return { ok: false };
}

export function parseGuideScoreFactors(
  value: unknown,
):
  | { ok: true; value: KbHotelGuideScoreFactors | null }
  | { ok: false } {
  const text = cellText(value);
  if (!text) return { ok: true, value: null };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false };
  }
  const allowed = new Set<string>(KB_HOTEL_GUIDE_SCORE_FACTOR_KEYS);
  const out: KbHotelGuideScoreFactors = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(key)) continue;
    if (val === "?" || val === "" || val == null) continue;
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n) || n < 1 || n > 5) return { ok: false };
    out[key as keyof KbHotelGuideScoreFactors] = n;
  }
  return { ok: true, value: out };
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
