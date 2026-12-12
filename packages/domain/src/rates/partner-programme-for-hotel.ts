import { listActiveNegotiatedRateCodes } from "@pureluxe/db";

const PROGRAMME_FILLER =
  /\b(preferred|partner|programme|program|rates?|hotels?|collection)\b/gi;

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function brandFromLabel(label: string): string {
  return norm(label.replace(PROGRAMME_FILLER, " "));
}

/** True when a negotiated programme label belongs to this hotel chain/name. */
export function programmeMatchesHotel(
  label: string,
  hotelName: string,
  chainName?: string | null,
): boolean {
  const brand = brandFromLabel(label);
  if (brand.length < 4) return false;
  const hay = norm(`${hotelName} ${chainName ?? ""}`);
  if (!hay) return false;
  if (hay.includes(brand) || brand.includes(hay)) return true;
  const tokens = brand.split(" ").filter((token) => token.length >= 4);
  return tokens.length > 0 && tokens.every((token) => hay.includes(token));
}

/**
 * Partner programmes for a live/named hotel when the caller did not name one.
 * Returns undefined so the shop keeps every active code when no chain matches.
 */
export async function rateProgramsForHotel(input: {
  hotelName: string;
  chainName?: string | null;
  requested?: string[];
}): Promise<string[] | undefined> {
  const requested = (input.requested ?? [])
    .map((label) => label.trim())
    .filter(Boolean);
  if (requested.length > 0) return requested;

  const rows = await listActiveNegotiatedRateCodes();
  const matched = [
    ...new Set(
      rows
        .map((row) => row.label.trim())
        .filter((label) =>
          programmeMatchesHotel(label, input.hotelName, input.chainName),
        ),
    ),
  ];
  return matched.length > 0 ? matched : undefined;
}
