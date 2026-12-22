function normHotelName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Waldorf Astoria Maldives must not be shopped on GDS.
 * Match the stored hotel name and aliases.
 */
export function isWaldorfAstoriaMaldives(
  name: string | null | undefined,
  aliases?: string[] | null,
): boolean {
  const names = [name, ...(aliases ?? [])]
    .filter((row): row is string => typeof row === "string" && Boolean(row.trim()))
    .map(normHotelName);
  return names.some(
    (row) =>
      row.includes("waldorf astoria maldives") ||
      row.includes("waldorf astoria ithaafushi"),
  );
}
