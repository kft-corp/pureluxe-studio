import type { SavedQuote, SavedQuoteRate } from "@pureluxe/db";

import { nightsBetween } from "../bookings/booking-dates";

/** Our side of one rate: enough to recognise our cost inside client wording. */
export type CostFacts = {
  cost: number;
  currency: string | null;
  clientPrice: number | null;
  clientCurrency: string | null;
  rooms: number;
  nights: number;
  /** Other amounts at our cost, such as the confirmed nightly rates. */
  otherCosts?: number[];
  /** The supplier's payment and cancellation wording. Its deposits and fees are at our cost. */
  supplierTerms?: string[];
  /** The supplier's inclusions. A credit written there is the client's to know. */
  inclusions?: string[];
};

type Money = { text: string; amount: number; currency: string | null };

const SYMBOLS: Record<string, string> = { "€": "EUR", "£": "GBP", "₹": "INR" };
const NUMBER = String.raw`\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const CODE = "[A-Z]{3}|usd|eur|gbp|inr|jpy|aed|thb|sgd|chf|aud|idr|mvr|Rs\\.?";
/** "USD 2,000", "$2,000", "2,000 USD", or an amount written like money: "2,000.00". */
const MONEY = new RegExp(
  String.raw`(?:\b(${CODE})\s?|(?:\b[A-Z]{1,2})?([$€£₹¥])\s?)(${NUMBER})(?![\d%])|\b(${NUMBER})\s?(?:(${CODE})\b|([€£₹¥$]))(?!\s?\d)|\b(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2})(?![\d%])`,
  "g",
);
/** A bare number such as "2000 deposit". Not a year in a date, a time, or a percentage. */
const BARE =
  /(?<![\d,.:/#-])(?<!\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s(?:\d{1,2},?\s)?)\d{3,}(?![\d%]|[,.:/-]\d|\s?%)/gi;
/** Capitals that sit next to a number without being a currency. */
const NOT_CURRENCY =
  /^(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|THE|AND|FOR|GMT|UTC|IST|SQM|SQF)$/;

function currencyOf(code: string | undefined, symbol: string | undefined): string | null {
  if (code) return /^rs/i.test(code) ? "INR" : code.toUpperCase();
  return symbol ? (SYMBOLS[symbol] ?? null) : null;
}

/** Amounts of money in a text. `bare` also takes plain numbers of three digits or more. */
export function moneyIn(text: string, bare = false): Money[] {
  const found = [...text.matchAll(MONEY)].flatMap((match) => {
    const code = match[1] ?? match[5];
    if (code && NOT_CURRENCY.test(code)) return [];
    const amount = Number((match[3] ?? match[4] ?? match[7] ?? "").replace(/[,\s]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) return [];
    return [
      { text: match[0].trim(), amount, currency: currencyOf(code, match[2] ?? match[6]) },
    ];
  });
  if (!bare) return found;
  const rest = found.reduce((left, row) => left.replace(row.text, " "), text);
  return [
    ...found,
    ...[...rest.matchAll(BARE)].map((match) => ({
      text: match[0],
      amount: Number(match[0]),
      currency: null,
    })),
  ];
}

/** Written to the cent, or rounded to a whole amount. */
function sameAmount(written: number, exact: number): boolean {
  return (
    Math.abs(written - exact) < 0.011 ||
    (exact >= 100 && Number.isInteger(written) && Math.abs(written - exact) < 1)
  );
}

/** One total, as it may be written: whole stay, per room, per night, and per room per night. */
function shares(total: number, facts: CostFacts): number[] {
  const rooms = Math.max(1, facts.rooms);
  const nights = Math.max(1, facts.nights);
  return [total, total / rooms, total / nights, total / rooms / nights];
}

/** Usual deposits and penalties: a part of the total, or some nights of it. */
function parts(total: number, facts: CostFacts): number[] {
  const nights = Math.max(1, facts.nights);
  return [total, total / Math.max(1, facts.rooms)].flatMap((base) => [
    ...[0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75].map((share) => base * share),
    ...Array.from({ length: Math.min(nights, 30) }, (_, index) => (base * (index + 1)) / nights),
  ]);
}

const COUNT_WORDS = ["one", "two", "three", "four", "five", "six", "seven"];
const NIGHTS = new RegExp(String.raw`\b(\d{1,2}|${COUNT_WORDS.join("|")})[\s-]nights?\b`, "gi");
const PERCENT = /(\d{1,3}(?:\.\d+)?)\s?(?:%|per\s?cent\b)/gi;

/** Shares of the total a text names: "50%", "two nights". The rest is due later, so it counts too. */
function statedShares(text: string, facts: CostFacts): number[] {
  const nights = Math.max(1, facts.nights);
  return [
    ...[...text.matchAll(PERCENT)].map((match) => Number(match[1]) / 100),
    ...[...text.matchAll(NIGHTS)].map((match) => {
      const word = match[1]!.toLowerCase();
      return (COUNT_WORDS.includes(word) ? COUNT_WORDS.indexOf(word) + 1 : Number(word)) / nights;
    }),
  ]
    .filter((share) => share > 0 && share <= 1)
    .flatMap((share) => [share, 1 - share]);
}

/**
 * Amounts that follow from the client price. When the text names a share, only that share
 * counts: at a 25% markup, half of our cost is also 40% of the client price, so
 * "50% deposit of USD 2,000" would tell the client our cost.
 */
function clientFigures(total: number, text: string, facts: CostFacts, terms: boolean): number[] {
  const stated = terms ? statedShares(text, facts) : [];
  if (stated.length === 0) {
    return [...shares(total, facts), ...(terms ? parts(total, facts) : [])];
  }
  return [
    ...shares(total, facts),
    ...[total, total / Math.max(1, facts.rooms)].flatMap((base) => stated.map((share) => base * share)),
  ];
}

/** Below this share of the cost, a supplier amount is a hotel charge such as a resort fee. */
const SMALL_CHARGE = 0.05;

/**
 * Amounts in this wording that show our cost. `terms` is payment or cancellation wording,
 * where a deposit or fee can be a part of the cost. An amount that also follows from the
 * client price is fine: it gives nothing away.
 */
export function costAmountsIn(text: string, facts: CostFacts, terms = false): string[] {
  if (!(facts.cost > 0)) return [];
  const figures = (total: number) => [
    ...shares(total, facts),
    ...(terms ? parts(total, facts) : []),
  ];
  const ours = [
    ...figures(facts.cost),
    ...(facts.otherCosts ?? []),
    ...(facts.supplierTerms ?? [])
      .flatMap((line) => moneyIn(line, true))
      .filter((row) => !row.currency || !facts.currency || row.currency === facts.currency)
      .map((row) => row.amount)
      .filter((amount) => amount >= facts.cost * SMALL_CHARGE),
  ];
  const client = facts.clientPrice == null ? [] : clientFigures(facts.clientPrice, text, facts, terms);
  const offered = terms ? [] : (facts.inclusions ?? []).flatMap((line) => moneyIn(line)).map((row) => row.amount);
  return moneyIn(text, terms)
    .filter(({ amount, currency }) => {
      const ownCurrency = !currency || !facts.currency || currency === facts.currency;
      if (!ownCurrency || !ours.some((cost) => sameAmount(amount, cost))) return false;
      const clientCurrency = !currency || !facts.clientCurrency || currency === facts.clientCurrency;
      if (clientCurrency && client.some((price) => sameAmount(amount, price))) return false;
      return !offered.some((credit) => sameAmount(amount, credit));
    })
    .map((row) => row.text);
}

const TEAM_WORDS =
  /\b(?:mark[\s-]?up|(?:our|net|team|supplier|agency|agent)(?:'s)?\s+(?:cost|rate|price)|cost price|commission(?:able|s)?|wholesale)\b/i;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function strings(...values: unknown[]): string[] {
  return values
    .flat()
    .filter((value): value is string => typeof value === "string" && value.trim() !== "");
}

function numbers(...values: unknown[]): number[] {
  return values.filter((value): value is number => typeof value === "number" && value > 0);
}

/** What we know of our cost behind one saved rate. */
export function costFactsOf(rate: SavedQuoteRate): CostFacts {
  const option = record(rate.rate_option);
  const raw = record(option?.raw);
  const check = record(rate.price_check);
  const rooms = Array.isArray(check?.room_checks) ? check.room_checks.map(record) : [];
  const confirmed = [check?.confirmed, ...rooms.map((room) => room?.confirmed)]
    .map(record)
    .filter((terms): terms is Record<string, unknown> => terms != null);
  return {
    cost: rate.cost,
    currency: rate.currency,
    clientPrice: rate.client_price,
    clientCurrency: rate.client_currency,
    rooms: rate.rooms,
    nights: nightsBetween(rate.check_in, rate.check_out) ?? 1,
    otherCosts: [
      ...numbers(option?.cost_internal, ...rooms.map((room) => room?.cost_today)),
      ...confirmed.flatMap((terms) => [
        ...numbers(terms.amount_before_tax, terms.amount_after_tax, terms.cancel_penalty_amount),
        ...(Array.isArray(terms.nightly_rates)
          ? terms.nightly_rates.flatMap((night) => numbers(record(night)?.amount))
          : []),
      ]),
    ],
    supplierTerms: strings(
      option?.payment_summary,
      option?.cancellation_summary,
      raw?.guarantee_rule,
      ...confirmed.flatMap((terms) => [terms.guarantee_rule, terms.cancellation_policy]),
    ),
    inclusions: strings(
      option?.inclusions,
      ...confirmed.map((terms) => terms.inclusions),
    ),
  };
}

/**
 * Places in the client's side of a quote that show our cost or markup, in words an
 * advisor can act on. Empty when the quote is safe to save.
 */
export function costShownInQuote(quote: SavedQuote, rates: SavedQuoteRate[]): string[] {
  const found: string[] = [];
  const all = rates.map(costFactsOf);
  const check = (
    where: string,
    values: Array<string | null>,
    facts: CostFacts[],
    terms = false,
  ) => {
    for (const text of values) {
      if (!text) continue;
      const word = TEAM_WORDS.exec(text)?.[0];
      if (word) found.push(`${where} says "${word}"`);
      const amounts = new Set(facts.flatMap((fact) => costAmountsIn(text, fact, terms)));
      for (const amount of amounts) found.push(`${where} shows ${amount}, which is at our cost`);
    }
  };
  check("The title or intro", [quote.title, quote.intro], all);
  check("A quote note", quote.notes, all);
  for (const extra of quote.extras) {
    check(`The extra "${extra.title}"`, [extra.title, extra.details], all);
  }
  let index = 0;
  for (const hotel of quote.hotels) {
    const own = all.slice(index, index + hotel.rooms.length);
    check(hotel.hotel, [hotel.hotel, hotel.about, ...hotel.notes], own);
    hotel.rooms.forEach((room, position) => {
      const facts = own[position] ? [own[position]] : [];
      const at = `${room.room} at ${hotel.hotel}`;
      check(at, [room.room, room.guests, room.meal, ...room.inclusions, ...room.notes], facts);
      check(`${at}, cancellation,`, [room.cancellation], facts, true);
      check(`${at}, payment,`, [room.payment], facts, true);
    });
    index += hotel.rooms.length;
  }
  return found;
}

/**
 * Supplier payment wording for a client document that is written by code. A sentence
 * with an amount at our cost is replaced; the rest is kept.
 */
export function clientPaymentText(text: string | null, facts: CostFacts): string | null {
  if (!text?.trim()) return null;
  const asSupplier = { ...facts, supplierTerms: [text, ...(facts.supplierTerms ?? [])] };
  return replaceCostSentences(text, asSupplier, (sentence) =>
    /\bdeposit\b/i.test(sentence)
      ? "A deposit is required. The amount will be confirmed before booking."
      : "Payment terms will be confirmed before booking.",
  );
}

/** The same for cancellation wording that is kept as written. */
export function clientCancellationText(text: string | null, facts: CostFacts): string | null {
  if (!text?.trim()) return null;
  return replaceCostSentences(
    text,
    facts,
    () => "Cancellation charges will be confirmed before booking.",
  );
}

function replaceCostSentences(
  text: string,
  facts: CostFacts,
  replacement: (sentence: string) => string,
): string {
  const lines = text
    .split(/(?<=[.;])\s+|\n+/)
    .map((line) => (costAmountsIn(line, facts, true).length > 0 ? replacement(line) : line));
  return [...new Set(lines)].join(" ");
}
