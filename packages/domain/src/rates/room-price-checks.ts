import {
  occupancyRoomLabel,
  occupancyRoomsOf,
  perRoomText,
  priceCheckLooksLikeOneRoom,
  strictestCancelFacts,
  type NormalizedRateOption,
  type SabrePriceCheckConfirmed,
} from "@pureluxe/rates";

/** Live check of one room on a stay whose rooms have their own rates. */
export type RoomPriceCheck = {
  /** "Room for 2 adults". */
  guests: string;
  room: string | null;
  rooms: number;
  cost_on_file: number | null;
  cost_today: number;
  currency: string;
  price_changed: boolean;
  confirmed: SabrePriceCheckConfirmed | null;
};

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function timesRooms(value: number | null, rooms: number): number | null {
  return value == null ? null : roundMoney(value * rooms);
}

/**
 * Sabre can check one room of a key that was searched for several with the same guests.
 * Returns the amounts for all of them.
 */
export function checkForAllRooms<
  T extends { cost: number; confirmed: SabrePriceCheckConfirmed | null },
>(checked: T, costOnFile: number | null, rooms: number): T {
  if (
    costOnFile == null ||
    !priceCheckLooksLikeOneRoom({
      shoppedTotal: costOnFile,
      checkedTotal: checked.cost,
      rooms,
    })
  ) {
    return checked;
  }
  const facts = checked.confirmed;
  return {
    ...checked,
    cost: roundMoney(checked.cost * rooms),
    confirmed: facts && {
      ...facts,
      amount_before_tax: timesRooms(facts.amount_before_tax, rooms),
      amount_after_tax: timesRooms(facts.amount_after_tax, rooms),
      tax_amount: timesRooms(facts.tax_amount, rooms),
      fee_amount: timesRooms(facts.fee_amount, rooms),
      cancel_penalty_amount: timesRooms(facts.cancel_penalty_amount, rooms),
      nightly_rates: facts.nightly_rates.map((night) => ({
        ...night,
        amount: roundMoney(night.amount * rooms),
      })),
      commission: facts.commission && {
        ...facts.commission,
        amount: timesRooms(facts.commission.amount, rooms),
      },
    },
  };
}

/** The rooms to check on a saved row, each with its key and searched price. */
export function roomsToCheck(option: NormalizedRateOption | null | undefined): Array<{
  guests: string;
  room: string | null;
  rooms: number;
  rateKey: string;
  costOnFile: number;
}> | null {
  const rooms = option ? occupancyRoomsOf(option) : null;
  return (
    rooms?.map(({ group, quote }) => ({
      guests: occupancyRoomLabel(group),
      room: quote.room_name,
      rooms: group.rooms,
      rateKey: typeof quote.raw.rate_key === "string" ? quote.raw.rate_key : "",
      costOnFile: quote.cost_internal,
    })) ?? null
  );
}

/**
 * Confirmed facts for the whole stay. Amounts are added up, the strictest cancellation
 * applies, and wording that differs names its room. Never one room's facts alone.
 */
export function confirmedForStay(checks: RoomPriceCheck[]): SabrePriceCheckConfirmed | null {
  const facts = checks.map((check) => check.confirmed);
  if (facts.length === 0 || !facts.every((row): row is SabrePriceCheckConfirmed => row != null)) {
    return null;
  }
  const first = facts[0]!;
  const shared = <K extends keyof SabrePriceCheckConfirmed>(key: K) =>
    facts.every((row) => JSON.stringify(row[key]) === JSON.stringify(first[key]))
      ? first[key]
      : null;
  const sum = (
    key: "amount_before_tax" | "amount_after_tax" | "tax_amount" | "fee_amount",
    currency: "currency" | "tax_currency" | "fee_currency",
  ) =>
    facts.every((row) => row[key] != null && row[currency] === first[currency])
      ? roundMoney(facts.reduce((total, row) => total + row[key]!, 0))
      : null;
  const text = (
    key:
      | "rate_plan_name"
      | "meal_plan_description"
      | "cancellation_policy"
      | "guarantee_rule"
      | "room_description"
      | "rate_plan_description",
  ) => perRoomText(checks.map((check, i) => ({ label: check.guests, text: facts[i]![key] })));
  const lines = (key: "inclusions" | "rate_notes") => [
    ...new Set(
      facts.flatMap((row, i) =>
        row[key].map((line) =>
          facts.every((other) => other[key].includes(line))
            ? line
            : `${checks[i]!.guests}: ${line}`,
        ),
      ),
    ),
  ];
  const cancel = strictestCancelFacts(
    facts.map((row) => ({
      refundable: row.refundable,
      cancel_deadline: row.cancellation_deadline,
    })),
  );
  return {
    amount_before_tax: sum("amount_before_tax", "currency"),
    amount_after_tax: sum("amount_after_tax", "currency"),
    currency: shared("currency"),
    rate_plan_name: text("rate_plan_name"),
    meal_plan_description: text("meal_plan_description"),
    meals_included: shared("meals_included"),
    inclusions: lines("inclusions"),
    refundable: cancel.refundable,
    cancellation_deadline: cancel.cancel_deadline,
    cancellation_policy: text("cancellation_policy"),
    cancel_penalty_nights: shared("cancel_penalty_nights"),
    // A fee belongs to one room. Read it from that room's own check.
    cancel_penalty_amount: null,
    cancel_penalty_currency: null,
    guarantee_rule: text("guarantee_rule"),
    rate_notes: lines("rate_notes"),
    nightly_rates: [],
    tax_amount: sum("tax_amount", "tax_currency"),
    tax_currency: shared("tax_currency"),
    fee_amount: sum("fee_amount", "fee_currency"),
    fee_currency: shared("fee_currency"),
    tax_inclusive: shared("tax_inclusive"),
    fees_inclusive: shared("fees_inclusive"),
    commission: shared("commission"),
    room_description: text("room_description"),
    rate_plan_description: text("rate_plan_description"),
  };
}
