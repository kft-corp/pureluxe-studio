import type { NormalizedRateOption } from "@pureluxe/rates";

function rawOf(option: NormalizedRateOption): Record<string, unknown> {
  return option.raw && typeof option.raw === "object" ? option.raw : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function refundableOf(option: NormalizedRateOption): boolean | null {
  const raw = rawOf(option).refundable;
  return typeof raw === "boolean" ? raw : null;
}

function isOffline(option: NormalizedRateOption): boolean {
  return (
    option.rate_source_code === "offline_contracted" ||
    option.rate_source_code === "offline_manual"
  );
}

function isPartner(option: NormalizedRateOption): boolean {
  if (option.rate_source_code === "gds_negotiated") return true;
  return Boolean(text(rawOf(option).programme));
}

function roomKey(option: NormalizedRateOption): string {
  const raw = rawOf(option);
  return [
    text(option.property_name),
    text(raw.room_type) || text(option.room_name) || "room",
    text(raw.bed_type),
    text(raw.room_view),
  ].join("|");
}

function cheapest(
  rows: Array<{ option: NormalizedRateOption; index: number }>,
): { option: NormalizedRateOption; index: number } | null {
  return (
    rows
      .slice()
      .sort((a, b) => a.option.cost_internal - b.option.cost_internal)[0] ?? null
  );
}

/**
 * Stage 5 shop store: keep the rates the host skill will show or compare.
 * Contracted / pasted rows stay. Live GDS keeps lowest refundable, partner
 * when it equals or beats public, public compare row, and a cheaper
 * non-refundable row when one exists. Other plans stay in the search JSON only.
 */
export function stage5StoredOptionIndexes(
  options: NormalizedRateOption[],
): number[] {
  const keep = new Set<number>();
  const gdsGroups = new Map<
    string,
    Array<{ option: NormalizedRateOption; index: number }>
  >();

  options.forEach((option, index) => {
    if (isOffline(option)) {
      keep.add(index);
      return;
    }
    const key = roomKey(option);
    const list = gdsGroups.get(key) ?? [];
    list.push({ option, index });
    gdsGroups.set(key, list);
  });

  for (const rows of gdsGroups.values()) {
    const refundable = rows.filter((row) => refundableOf(row.option) !== false);
    const pool = refundable.length > 0 ? refundable : rows;
    const lowest = cheapest(pool);
    if (lowest) keep.add(lowest.index);

    const cheapestCost = lowest?.option.cost_internal ?? Number.POSITIVE_INFINITY;
    const partner = cheapest(
      pool.filter(
        (row) =>
          isPartner(row.option) &&
          row.option.cost_internal <= cheapestCost + 0.009,
      ),
    );
    if (partner) keep.add(partner.index);

    const publicRow = cheapest(pool.filter((row) => !isPartner(row.option)));
    if (publicRow) keep.add(publicRow.index);

    const nonRefundable = cheapest(
      rows.filter((row) => refundableOf(row.option) === false),
    );
    if (
      nonRefundable &&
      lowest &&
      nonRefundable.option.cost_internal + 0.009 < lowest.option.cost_internal
    ) {
      keep.add(nonRefundable.index);
    }
  }

  return [...keep].sort((a, b) => a - b);
}
