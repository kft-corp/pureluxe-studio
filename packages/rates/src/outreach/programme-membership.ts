import type { ProgrammeOutreachHotel } from "@pureluxe/db";

/**
 * How we know a hotel belongs to a programme, by Sabre rate access code.
 * Programmes not listed here never trigger outreach.
 *
 * V2M = Serandipians, Traveller Made's partner programme. Atlas KB records
 * Traveller Made partners by source (the Traveller Made partner directory),
 * and sometimes names Serandipians in brand or partner notes.
 */
const MEMBERSHIP_PATTERNS: Record<string, RegExp[]> = {
  V2M: [/serandip/i, /traveller\s*made/i],
};

type EntityRow = ProgrammeOutreachHotel["entities"][number];

export function hasMembershipRule(programmeCode: string): boolean {
  return Boolean(MEMBERSHIP_PATTERNS[programmeCode.trim().toUpperCase()]);
}

/** True when this KB hotel row says it is part of the programme. */
export function entityIsProgrammeMember(
  programmeCode: string,
  row: EntityRow,
): boolean {
  const patterns = MEMBERSHIP_PATTERNS[programmeCode.trim().toUpperCase()];
  if (!patterns) return false;
  const haystack = [
    row.entity.source_name,
    row.entity.brand,
    row.guide_partner,
  ]
    .filter((value): value is string => Boolean(value?.trim()))
    .join(" | ");
  return patterns.some((pattern) => pattern.test(haystack));
}

/** Member KB rows for the hotel (empty = not a programme hotel). */
export function programmeMemberEntities(
  programmeCode: string,
  hotel: ProgrammeOutreachHotel,
): EntityRow[] {
  return hotel.entities.filter((row) =>
    entityIsProgrammeMember(programmeCode, row),
  );
}
