/** Production shop-confirm limits: 16 per batch, 150/min, 3000/UTC day. */
const DEFAULT_BATCH_SIZE = 16;
const DEFAULT_PER_MINUTE = 150;
const DEFAULT_PER_DAY = 3000;

const MAX_BATCH_SIZE = 16;
const MAX_PER_MINUTE = 500;
const MAX_PER_DAY = 20_000;

function readPositiveInt(envName: string, fallback: number, max: number): number {
  const raw = process.env[envName]?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return fallback;
  const value = Number.parseInt(raw, 10);
  if (value < 1) return fallback;
  return Math.min(value, max);
}

export const PRICE_CHECK_BATCH_SIZE = readPositiveInt(
  "SABRE_PRICE_CHECK_BATCH_SIZE",
  DEFAULT_BATCH_SIZE,
  MAX_BATCH_SIZE,
);
export const PRICE_CHECK_PER_MINUTE = readPositiveInt(
  "SABRE_PRICE_CHECK_PER_MINUTE",
  DEFAULT_PER_MINUTE,
  MAX_PER_MINUTE,
);
export const PRICE_CHECK_PER_DAY = readPositiveInt(
  "SABRE_PRICE_CHECK_PER_DAY",
  DEFAULT_PER_DAY,
  MAX_PER_DAY,
);

type DayBucket = {
  date: string;
  count: number;
};

const minuteHits: number[] = [];
let dayBucket: DayBucket = { date: "", count: 0 };

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function pruneMinute(now: number): void {
  while (minuteHits.length > 0 && now - minuteHits[0]! >= 60_000) {
    minuteHits.shift();
  }
}

function ensureDay(now: number): void {
  const date = utcDay(now);
  if (dayBucket.date !== date) {
    dayBucket = { date, count: 0 };
  }
}

/** True when one more Price Check may run now. Does not wait out the minute window. */
export function takePriceCheckBudget(now = Date.now()): boolean {
  pruneMinute(now);
  ensureDay(now);
  if (dayBucket.count >= PRICE_CHECK_PER_DAY) return false;
  if (minuteHits.length >= PRICE_CHECK_PER_MINUTE) return false;
  minuteHits.push(now);
  dayBucket.count += 1;
  return true;
}
