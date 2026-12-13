const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

const DROP_LINE =
  /\b(commission|commissionable|gala|terms and conditions|cancellation|cancel fee|tax(?:es)?|vat|surcharge)\b/i;

const ROOM_FACT =
  /\b(sq\.?\s*ft|sqft|sqm|sq\.?\s*m|king bed|queen bed|double bed|twin bed|wifi|wi-fi|occupancy|bathroom|housekeeping|floor[- ]ceiling|crib)\b/i;

const BENEFIT_CUE =
  /\b(breakfast|credit|upgrade|benefit|amenit|welcome|check[- ]?in|check[- ]?out|transfer|parking|lounge|spa|dinner|lunch|half board|full board)\b/i;

function monthIndex(name: string): number {
  return MONTHS.findIndex((month) => month.startsWith(name.slice(0, 3).toLowerCase()));
}

function stayMonths(checkIn: string, checkOut: string): Set<number> {
  const months = new Set<number>();
  const start = Date.parse(`${checkIn}T12:00:00Z`);
  const end = Date.parse(`${checkOut}T12:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return months;
  const cursor = new Date(start);
  while (cursor.getTime() <= end) {
    months.add(cursor.getUTCMonth());
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

function stayYears(checkIn: string, checkOut: string): Set<number> {
  const years = new Set<number>();
  const inYear = Number(checkIn.slice(0, 4));
  const outYear = Number(checkOut.slice(0, 4));
  if (Number.isFinite(inYear)) years.add(inYear);
  if (Number.isFinite(outYear)) years.add(outYear);
  return years;
}

function lineAppliesToStay(
  line: string,
  checkIn: string,
  checkOut: string,
): boolean {
  const years = [...line.matchAll(/\b(20\d{2})\b/g)].map((row) => Number(row[1]));
  const allowedYears = stayYears(checkIn, checkOut);
  if (years.some((year) => !allowedYears.has(year))) return false;

  const isoDates = [...line.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((row) => row[1]!);
  if (isoDates.some((date) => date < checkIn || date > checkOut)) return false;

  const months = stayMonths(checkIn, checkOut);
  const namedMonths = [...line.matchAll(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi,
  )]
    .map((row) => monthIndex(row[1] ?? ""))
    .filter((index) => index >= 0);
  if (namedMonths.length > 0 && namedMonths.every((index) => !months.has(index))) {
    return false;
  }
  return true;
}

function splitDescription(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/\s+-\s*/)
    .map((part) => part.trim().replace(/^[\s.]+|[\s.]+$/g, ""))
    .filter(Boolean);
}

function isRoomFactOnly(line: string): boolean {
  return ROOM_FACT.test(line) && !BENEFIT_CUE.test(line);
}

function uniqueLines(lines: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

function mealIncludesBreakfast(
  board: string | null | undefined,
  mealsIncluded?: {
    breakfast: boolean | null;
    lunch: boolean | null;
    dinner: boolean | null;
  } | null,
): boolean | null {
  const meal = board?.trim() ?? "";
  if (meal) {
    if (/room[\s-]?only|\bro\b/i.test(meal)) return false;
    if (/breakfast|half[\s-]?board|full[\s-]?board|all[\s-]?inclus/i.test(meal)) {
      return true;
    }
  }
  if (mealsIncluded?.breakfast === true) return true;
  if (mealsIncluded?.breakfast === false) return false;
  return null;
}

function presentsBreakfastIncluded(line: string): boolean {
  if (!/\b(breakfast|bed and breakfast|b\s*&\s*b)\b/i.test(line)) return false;
  if (/\b(credit|voucher|allowance)\b/i.test(line)) return false;
  return true;
}

/** Drop breakfast-as-included lines when the confirmed meal is room only. */
export function filterLinesForConfirmedMeal(
  lines: string[],
  board: string | null | undefined,
  mealsIncluded?: {
    breakfast: boolean | null;
    lunch: boolean | null;
    dinner: boolean | null;
  } | null,
): string[] {
  if (mealIncludesBreakfast(board, mealsIncluded) !== false) return lines;
  return lines.filter((line) => !presentsBreakfastIncluded(line));
}

/**
 * Clean partner / room benefit lines from a Price Check description.
 * Keeps stay-date lines and drops cancel, tax, commission, and old offers.
 */
export function benefitLinesFromPriceCheck(input: {
  roomDescription: string | null | undefined;
  inclusions: string[];
  checkIn: string;
  checkOut: string;
  board?: string | null;
  mealsIncluded?: {
    breakfast: boolean | null;
    lunch: boolean | null;
    dinner: boolean | null;
  } | null;
}): string[] {
  const checkIn = input.checkIn.trim();
  const checkOut = input.checkOut.trim();
  const parts = splitDescription(input.roomDescription ?? "");
  const marker = parts.findIndex((part) =>
    /preferred partner benefits|\bbenefits\b/i.test(part),
  );
  const candidates =
    marker >= 0
      ? parts.slice(marker + 1)
      : parts.filter((part) => BENEFIT_CUE.test(part) && !isRoomFactOnly(part));

  const fromText = candidates.filter((line) => {
    if (DROP_LINE.test(line)) return false;
    if (/^terms\b/i.test(line)) return false;
    if (isRoomFactOnly(line)) return false;
    if (checkIn && checkOut && !lineAppliesToStay(line, checkIn, checkOut)) return false;
    return true;
  });

  const fromInclusions = input.inclusions
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !DROP_LINE.test(line))
    .filter((line) => (checkIn && checkOut ? lineAppliesToStay(line, checkIn, checkOut) : true));

  return filterLinesForConfirmedMeal(
    uniqueLines([...fromText, ...fromInclusions]),
    input.board,
    input.mealsIncluded,
  );
}
