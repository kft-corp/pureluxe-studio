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
  /\b(breakfast|bkfst|credit|upgrade|upg|benefit|amenit|welcome|check[- ]?in|check[- ]?out|transfer|parking|lounge|spa|dinner|lunch|half board|full board)\b/i;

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

export function lineAppliesToStay(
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

function creditBenefit(line: string): string | null {
  if (!/\bcredit\b/i.test(line)) return null;
  const coded = line.match(/\b([A-Z]{3})\s*(\d+(?:\.\d+)?)\b/i) ??
    line.match(/\b(\d+(?:\.\d+)?)\s*([A-Z]{3})\b/i);
  if (!coded) return "Hotel credit";
  const first = coded[1] ?? "";
  const second = coded[2] ?? "";
  const currency = /^[A-Za-z]{3}$/.test(first) ? first.toUpperCase() : second.toUpperCase();
  const amount = /^[A-Za-z]{3}$/.test(first) ? second : first;
  return `${currency} ${amount} credit`;
}

function upgradeBenefit(line: string): string | null {
  if (!/\b(?:upgrade|upg)\b/i.test(line)) return null;
  if (/\bexec(?:utive)?\s+breakfast\b/i.test(line)) {
    return "Upgrade to executive breakfast";
  }
  return "Upgrade";
}

/** Short advisor benefit. Unknown short lines stay as returned. */
function shortBenefitLine(line: string): string {
  const text = line.trim().replace(/\s+/g, " ");
  if (!text) return text;
  const credit = creditBenefit(text);
  if (credit) return credit;
  const upgrade = upgradeBenefit(text);
  if (upgrade) return upgrade;
  if (/\b(?:wi-?fi|internet)\b/i.test(text)) return "Wi-Fi";
  if (
    /\bincl(?:udes?|\.)?\s*b(?:rea)?kfast\b|\bincl\.?\s*bkfst\b|\bbreakfast\s+included\b|\bincludes?\s+breakfast\b/i.test(
      text,
    )
  ) {
    return "Breakfast";
  }
  return text;
}

export function shortUniqueBenefitLines(lines: string[]): string[] {
  const shortened = uniqueLines(
    lines.map(shortBenefitLine).filter((line) => line.length > 0),
  );
  const hasNamedUpgrade = shortened.some((line) => /^Upgrade to /i.test(line));
  return hasNamedUpgrade
    ? shortened.filter((line) => line !== "Upgrade")
    : shortened;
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
  if (/\b(?:upgrade|upg)\b/i.test(line)) return false;
  if (!/\b(breakfast|bkfst|bed and breakfast|b\s*&\s*b)\b/i.test(line)) return false;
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

  return shortUniqueBenefitLines(
    filterLinesForConfirmedMeal(
      uniqueLines([...fromText, ...fromInclusions]),
      input.board,
      input.mealsIncluded,
    ),
  );
}
