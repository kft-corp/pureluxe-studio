import type { NegotiatedRateCode } from "@pureluxe/db";

/** Lowercase, strip accents, treat _, -, and spaces as the same. */
export function normalizeRateProgram(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function aliasList(row: NegotiatedRateCode): string[] {
  if (!Array.isArray(row.aliases)) return [];
  return row.aliases
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function programmeKeys(row: NegotiatedRateCode): string[] {
  return [row.label, row.code, ...aliasList(row)]
    .map((value) => normalizeRateProgram(value ?? ""))
    .filter(Boolean);
}

function rowMatchesRequest(row: NegotiatedRateCode, requested: string): boolean {
  const wanted = normalizeRateProgram(requested);
  if (!wanted) return false;
  return programmeKeys(row).includes(wanted);
}

/**
 * Resolve caller programme names to active negotiated rows.
 * Matches stored label, code, or aliases from negotiated_rate_codes.
 */
export function matchRatePrograms(
  requested: string[] | undefined,
  rows: NegotiatedRateCode[],
): { matched: NegotiatedRateCode[]; unmatched: string[] } {
  const names = (requested ?? []).map((label) => label.trim()).filter(Boolean);
  if (names.length === 0) return { matched: rows, unmatched: [] };

  const matched: NegotiatedRateCode[] = [];
  const seen = new Set<string>();
  const unmatched: string[] = [];

  for (const name of names) {
    const hits = rows.filter((row) => rowMatchesRequest(row, name));
    if (hits.length === 0) {
      unmatched.push(name);
      continue;
    }
    for (const row of hits) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      matched.push(row);
    }
  }

  return { matched, unmatched };
}
