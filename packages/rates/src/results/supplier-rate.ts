/**
 * The supplier's own rate row, exactly as it was sent.
 *
 * It rides on `raw` under a symbol, so it survives `{ ...raw }` copies but never
 * reaches JSON. It cannot leak into an API reply, a chat, or a stored quote line.
 * Only code that asks for it by name (the rate ticket save) can read it.
 */
const SUPPLIER_RATE = Symbol("supplier_rate");

type RawWithSupplierRate = Record<string, unknown> & { [SUPPLIER_RATE]?: unknown };

/** Return raw with the untouched supplier row attached. */
export function withSupplierRate(
  raw: Record<string, unknown>,
  supplierRate: unknown,
): Record<string, unknown> {
  const next: RawWithSupplierRate = { ...raw, [SUPPLIER_RATE]: supplierRate };
  return next;
}

/** The untouched supplier row, or null when this rate has none (contracted, pasted). */
export function supplierRateFromRaw(
  raw: Record<string, unknown> | null | undefined,
): unknown {
  return (raw as RawWithSupplierRate | null | undefined)?.[SUPPLIER_RATE] ?? null;
}
