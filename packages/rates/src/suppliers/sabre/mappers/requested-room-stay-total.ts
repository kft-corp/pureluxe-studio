import type { RawRateInput } from "../../../results";

const MONEY_EPS = 0.02;

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function amountsNear(left: number, right: number): boolean {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  return Math.abs(left - right) <= Math.max(1, Math.abs(right) * MONEY_EPS);
}

function roomIndexOf(quote: RawRateInput): number | null {
  const raw = quote.raw?.room_index;
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 1
    ? Math.floor(raw)
    : null;
}

function stayGroupKey(quote: RawRateInput): string {
  const raw = quote.raw ?? {};
  const plan =
    typeof raw.rate_plan_name === "string"
      ? raw.rate_plan_name.trim().toLowerCase()
      : "";
  return [
    (quote.room_name ?? "").trim().toLowerCase(),
    (quote.board ?? "").trim().toLowerCase(),
    plan,
    quote.rate_source_code,
    quote.currency,
  ].join("|");
}

function scaleNumber(value: unknown, rooms: number): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? roundMoney(value * rooms)
    : null;
}

function scaleNightly(
  value: unknown,
  rooms: number,
): Array<{ start: string; end: string; amount: number; currency: string }> | null {
  if (!Array.isArray(value)) return null;
  const next: Array<{
    start: string;
    end: string;
    amount: number;
    currency: string;
  }> = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    if (
      typeof rec.start !== "string" ||
      typeof rec.end !== "string" ||
      typeof rec.amount !== "number" ||
      typeof rec.currency !== "string"
    ) {
      continue;
    }
    next.push({
      start: rec.start,
      end: rec.end,
      amount: roundMoney(rec.amount * rooms),
      currency: rec.currency,
    });
  }
  return next.length > 0 ? next : null;
}

function finiteCost(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function quoteCost(quote: RawRateInput): number {
  return finiteCost(quote.cost_internal) ?? 0;
}

function stampStayScope(
  quote: RawRateInput,
  rooms: number,
  perRoomCost: number | null,
): RawRateInput {
  return {
    ...quote,
    raw: {
      ...(quote.raw ?? {}),
      rooms_shopped: rooms,
      pricing_scope: "total",
      ...(perRoomCost != null ? { per_room_cost: perRoomCost } : {}),
    },
  };
}

/** Multiply a one-room Sabre quote so the stay total covers the requested rooms. */
export function multiplyQuoteForRooms(
  quote: RawRateInput,
  rooms: number,
): RawRateInput {
  if (rooms <= 1) return stampStayScope(quote, 1, finiteCost(quote.cost_internal));
  const perRoom = finiteCost(quote.cost_internal);
  if (perRoom == null) return stampStayScope(quote, rooms, null);
  const raw = { ...(quote.raw ?? {}) };
  const amountAfterTax = scaleNumber(raw.amount_after_tax, rooms);
  const amountBeforeTax = scaleNumber(raw.amount_before_tax, rooms);
  const taxAmount = scaleNumber(raw.tax_amount, rooms);
  const feeAmount = scaleNumber(raw.fee_amount, rooms);
  const averageNightly = scaleNumber(raw.average_nightly_rate, rooms);
  const highestNightly = scaleNumber(raw.highest_nightly_rate, rooms);
  const nightly = scaleNightly(raw.nightly_rates, rooms);
  const commission =
    raw.commission && typeof raw.commission === "object"
      ? {
          ...(raw.commission as Record<string, unknown>),
          amount: scaleNumber(
            (raw.commission as Record<string, unknown>).amount,
            rooms,
          ),
        }
      : raw.commission;
  return stampStayScope(
    {
      ...quote,
      cost_internal: roundMoney(perRoom * rooms),
      raw: {
        ...raw,
        ...(amountAfterTax != null ? { amount_after_tax: amountAfterTax } : {}),
        ...(amountBeforeTax != null
          ? { amount_before_tax: amountBeforeTax }
          : {}),
        ...(taxAmount != null ? { tax_amount: taxAmount } : {}),
        ...(feeAmount != null ? { fee_amount: feeAmount } : {}),
        ...(averageNightly != null
          ? { average_nightly_rate: averageNightly }
          : {}),
        ...(highestNightly != null
          ? { highest_nightly_rate: highestNightly }
          : {}),
        ...(nightly ? { nightly_rates: nightly } : {}),
        ...(commission ? { commission } : {}),
      },
    },
    rooms,
    perRoom,
  );
}

function sumRoomQuotes(quotes: RawRateInput[], rooms: number): RawRateInput {
  const first = quotes[0]!;
  const cost = roundMoney(
    quotes.reduce((sum, quote) => sum + quoteCost(quote), 0),
  );
  const taxValues = quotes
    .map((quote) => quote.raw?.tax_amount)
    .filter((value): value is number => typeof value === "number");
  const feeValues = quotes
    .map((quote) => quote.raw?.fee_amount)
    .filter((value): value is number => typeof value === "number");
  const afterTax = quotes
    .map((quote) => quote.raw?.amount_after_tax)
    .filter((value): value is number => typeof value === "number");
  const beforeTax = quotes
    .map((quote) => quote.raw?.amount_before_tax)
    .filter((value): value is number => typeof value === "number");
  const perRoom =
    quotes.length > 0 ? roundMoney(cost / quotes.length) : finiteCost(first.cost_internal);
  return stampStayScope(
    {
      ...first,
      cost_internal: cost,
      raw: {
        ...(first.raw ?? {}),
        ...(afterTax.length === quotes.length
          ? {
              amount_after_tax: roundMoney(
                afterTax.reduce((sum, value) => sum + value, 0),
              ),
            }
          : {}),
        ...(beforeTax.length === quotes.length
          ? {
              amount_before_tax: roundMoney(
                beforeTax.reduce((sum, value) => sum + value, 0),
              ),
            }
          : {}),
        ...(taxValues.length === quotes.length
          ? {
              tax_amount: roundMoney(
                taxValues.reduce((sum, value) => sum + value, 0),
              ),
            }
          : {}),
        ...(feeValues.length === quotes.length
          ? {
              fee_amount: roundMoney(
                feeValues.reduce((sum, value) => sum + value, 0),
              ),
            }
          : {}),
      },
    },
    rooms,
    perRoom,
  );
}

function collapseRequestedRoomIndexes(
  quotes: RawRateInput[],
  rooms: number,
): RawRateInput[] | null {
  const indexes = new Set(
    quotes
      .map(roomIndexOf)
      .filter((index): index is number => index != null),
  );
  if (indexes.size < rooms) return null;

  const groups = new Map<string, RawRateInput[]>();
  for (const quote of quotes) {
    const key = stayGroupKey(quote);
    const list = groups.get(key) ?? [];
    list.push(quote);
    groups.set(key, list);
  }

  const collapsed: RawRateInput[] = [];
  for (const group of groups.values()) {
    const byIndex = new Map<number, RawRateInput>();
    for (const quote of group) {
      const index = roomIndexOf(quote);
      if (index == null) continue;
      const existing = byIndex.get(index);
      if (!existing || quoteCost(quote) < quoteCost(existing)) {
        byIndex.set(index, quote);
      }
    }
    if (byIndex.size >= rooms) {
      collapsed.push(sumRoomQuotes([...byIndex.values()], rooms));
      continue;
    }
    collapsed.push(...group);
  }
  return collapsed.length > 0 ? collapsed : null;
}

function cheapestCost(quotes: RawRateInput[]): number | null {
  const costs = quotes
    .map((quote) => quote.cost_internal)
    .filter(
      (cost): cost is number =>
        typeof cost === "number" && Number.isFinite(cost) && cost > 0,
    );
  return costs.length > 0 ? Math.min(...costs) : null;
}

/**
 * Make each GDS stay total cover the rooms requested on this shop.
 * Sum requested room indexes when Sabre returns one row per room.
 * Multiply only when the hotel lead total is the per-room amount times rooms.
 */
export function applyRequestedRoomStayTotal(input: {
  quotes: RawRateInput[];
  rooms: number;
  hotelLeadAmount?: number | null;
}): RawRateInput[] {
  const rooms = Math.max(1, Math.floor(input.rooms) || 1);
  if (input.quotes.length === 0) return input.quotes;
  if (rooms <= 1) {
    return input.quotes.map((quote) =>
      stampStayScope(quote, 1, finiteCost(quote.cost_internal)),
    );
  }

  const collapsed = collapseRequestedRoomIndexes(input.quotes, rooms);
  if (collapsed) {
    return collapsed.map((quote) =>
      typeof quote.raw?.rooms_shopped === "number"
        ? quote
        : stampStayScope(
            quote,
            rooms,
            roundMoney(quoteCost(quote) / rooms),
          ),
    );
  }

  const cheapest = cheapestCost(input.quotes);
  const hotelLead =
    typeof input.hotelLeadAmount === "number" &&
    Number.isFinite(input.hotelLeadAmount) &&
    input.hotelLeadAmount > 0
      ? input.hotelLeadAmount
      : null;
  const perRoomLead =
    cheapest != null &&
    hotelLead != null &&
    amountsNear(hotelLead, cheapest * rooms) &&
    !amountsNear(hotelLead, cheapest);

  if (perRoomLead) {
    return input.quotes.map((quote) => multiplyQuoteForRooms(quote, rooms));
  }

  return input.quotes.map((quote) =>
    stampStayScope(quote, rooms, roundMoney(quoteCost(quote) / rooms)),
  );
}

/** True when a later price check returned one room and the shop total was for all rooms. */
export function priceCheckLooksLikeOneRoom(input: {
  shoppedTotal: number;
  checkedTotal: number;
  rooms: number;
}): boolean {
  const rooms = Math.max(1, Math.floor(input.rooms) || 1);
  if (rooms <= 1) return false;
  return (
    amountsNear(input.checkedTotal * rooms, input.shoppedTotal) &&
    !amountsNear(input.checkedTotal, input.shoppedTotal)
  );
}
