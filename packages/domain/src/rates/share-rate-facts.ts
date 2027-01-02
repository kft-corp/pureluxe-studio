/**
 * A hotel search returns every room and every plan, and most facts repeat on
 * every row. Say each repeated fact once, so the reply is smaller and nothing
 * is lost: no rate, room, plan, or fact is dropped.
 *
 * A rate is: every_rate, then its room, then plans[rate_plan_name], then its own row.
 */
type Row = Record<string, unknown>;

/** Always written on the row itself, so price, meal, and cancel never need a lookup. */
const ALWAYS_ON_ROW = new Set([
  "rate_ref",
  "stay_total",
  "average_nightly",
  "meal",
  "refundable",
  "cancel_deadline",
  "rate_plan_name",
]);

const ROOM_FACTS = new Set([
  "room_name",
  "room_type",
  "bed",
  "view",
  "room_size",
  "room_description",
  "occupancy_guests",
  "client_fit",
  "recommended_for_client",
]);

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Facts on every one of these rows with the same value. One row shares nothing. */
function sharedFacts(rates: Row[]): Row {
  const [first, ...others] = rates;
  if (!first || others.length === 0) return {};
  return Object.fromEntries(
    Object.entries(first).filter(
      ([key, value]) =>
        !ALWAYS_ON_ROW.has(key) &&
        others.every((rate) => key in rate && same(rate[key], value)),
    ),
  );
}

function without(rate: Row, facts: Row): Row {
  return Object.fromEntries(Object.entries(rate).filter(([key]) => !(key in facts)));
}

/** "2027-05-13 to 2027-05-14: 18500". Left as it is when a night is in another currency. */
function shortNightly(rate: Row): Row {
  const nights = rate.nightly_rates;
  if (!Array.isArray(nights) || nights.length === 0) return rate;
  const lines: string[] = [];
  for (const night of nights as Row[]) {
    const { start, end, amount, currency, ...more } = night ?? {};
    if (
      typeof start !== "string" ||
      typeof end !== "string" ||
      typeof amount !== "number" ||
      currency !== rate.currency ||
      Object.keys(more).length > 0
    ) {
      return rate;
    }
    lines.push(`${start} to ${end}: ${amount}`);
  }
  return { ...rate, nightly_rates: lines };
}

export type SharedRateFacts = {
  rooms: Row[];
  every_rate?: Row;
  plans?: Record<string, Row>;
};

export function shareRateFacts(rooms: Row[]): SharedRateFacts {
  const ratesOf = (room: Row): Row[] => (Array.isArray(room.rates) ? (room.rates as Row[]) : []);
  let shown = rooms.map((room) => ({ ...room, rates: ratesOf(room).map(shortNightly) })) as Array<
    Row & { rates: Row[] }
  >;

  // A room row can name a fact differently from its rates, so only lift what agrees with it.
  const everyRate = Object.fromEntries(
    Object.entries(sharedFacts(shown.flatMap((room) => room.rates))).filter(([key, value]) =>
      shown.every((room) => !(key in room) || same(room[key], value)),
    ),
  );
  shown = shown.map((room) => ({
    ...room,
    rates: room.rates.map((rate) => without(rate, everyRate)),
  }));

  shown = shown.map((room) => {
    // A single rate can lean on its room row, when that row already says the same.
    const facts =
      room.rates.length === 1
        ? Object.fromEntries(
            Object.entries(room.rates[0]!).filter(
              ([key, value]) => key in room && same(room[key], value),
            ),
          )
        : sharedFacts(room.rates);
    const lifted = Object.fromEntries(
      Object.entries(facts).filter(
        ([key, value]) => ROOM_FACTS.has(key) && (!(key in room) || same(room[key], value)),
      ),
    );
    return {
      ...room,
      ...lifted,
      rates: room.rates.map((rate) => without(rate, lifted)),
    };
  });

  const byPlan = new Map<string, Row[]>();
  for (const rate of shown.flatMap((room) => room.rates)) {
    const plan = rate.rate_plan_name;
    if (typeof plan !== "string" || !plan) continue;
    byPlan.set(plan, [...(byPlan.get(plan) ?? []), rate]);
  }
  const plans = Object.fromEntries(
    [...byPlan]
      .map(([plan, rates]) => {
        // Room facts stay with the room, or a plan could rename another room.
        const facts = Object.entries(sharedFacts(rates)).filter(([key]) => !ROOM_FACTS.has(key));
        return [plan, Object.fromEntries(facts)] as const;
      })
      .filter(([, facts]) => Object.keys(facts).length > 0),
  );
  shown = shown.map((room) => ({
    ...room,
    rates: room.rates.map((rate) =>
      without(rate, plans[String(rate.rate_plan_name ?? "")] ?? {}),
    ),
  }));

  return {
    rooms: shown,
    ...(Object.keys(everyRate).length > 0 ? { every_rate: everyRate } : {}),
    ...(Object.keys(plans).length > 0 ? { plans } : {}),
  };
}
