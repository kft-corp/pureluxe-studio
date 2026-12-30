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

/** "USD 100 credit, inclusive of tax" is a benefit, not a tax line. */
const TAX_INCLUDED =
  /\b(?:inclusive of|inclusive|including|includes|incl\.?|with)\s+(?:all\s+)?(?:tax(?:es)?|vat)\b|\b(?:tax(?:es)?|vat)\s+(?:is\s+|are\s+)?(?:included|inclusive)\b/gi;

/**
 * "may" the verb is not the month. It is a month only next to a day, a year, or a
 * date word: "1 May", "May 2027", "from May", "April-May", "May to October".
 */
const MAY_MONTH =
  /(?:\d(?:st|nd|rd|th)?|\b(?:from|until|till|to|through|thru|in|during|before|after|by|of|and|jan|feb|mar|apr|january|february|march|april|jun|june)|[-–/,&])\s*may\b(?!\s+(?:be|not|enjoy|have|apply|use|receive|include|vary)\b)|\bmay\s*(?:\d|[-–/&]|(?:to|until|till|through|thru|and)\s+(?:\d|jun|jul|aug|sep|oct|nov|dec|jan|feb|mar|apr))/i;

const ROOM_FACT =
  /\b(sq\.?\s*ft|sqft|sqm|sq\.?\s*m|\d+\s*m2|\d+\s*ft2|king bed|queen bed|double bed|twin bed|wifi|wi-fi|occupancy|bathroom|housekeeping|floor[- ]ceiling|crib|classic room|superior room|executive room|deluxe(?:\s+\w+){0,3}\s+room|junior suite|suite size|room size)\b/i;

const ROOM_TAIL =
  /\b(?:classic|superior|deluxe|executive|junior|mayfair|belgravia|regal)(?:\s+\w+){0,3}\s+(?:room|suite)\b|\bsuite size\b|\broom size\b|\bsq\.?\s*m\b|\bsqm\b|\bsq\.?\s*ft\b|\b\d+\s*m2\b|\b\d+\s*ft2\b|\bking bed\b|\bqueen bed\b|\btwin bed\b/i;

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
    .filter((index) => index >= 0)
    .filter((index) => index !== MONTHS.indexOf("may") || MAY_MONTH.test(line));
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

/** Cancel, commission, and tax lines are not benefits. A benefit with tax included is. */
function isDroppedLine(line: string): boolean {
  const text = BENEFIT_CUE.test(line) ? line.replace(TAX_INCLUDED, " ") : line;
  return DROP_LINE.test(text);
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

function collapseRepeatedPhrase(line: string): string {
  const text = line.trim().replace(/\s+/g, " ");
  const doubled = text.match(/^(.+?)\s+\1$/i);
  if (doubled?.[1]) return doubled[1].trim();
  if (text.length >= 8 && text.length % 2 === 0) {
    const half = text.slice(0, text.length / 2).trim();
    const rest = text.slice(text.length / 2).trim();
    if (half && half.toLowerCase() === rest.toLowerCase()) return half;
  }
  return text;
}

function benefitTokens(line: string): string[] {
  return line
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(
      (token) =>
        token.length > 1 &&
        !/^(a|an|and|or|the|of|for|to|in|on|with|if)$/.test(token),
    );
}

/** Drop a short line when a longer returned line already covers those words. */
function collapseCoveredBenefitLines(lines: string[]): string[] {
  const ranked = [...lines].sort((a, b) => b.length - a.length);
  const kept: string[] = [];
  for (const line of ranked) {
    const tokens = benefitTokens(line);
    if (tokens.length === 0) continue;
    const covered = kept.some((longer) => {
      const longerTokens = new Set(benefitTokens(longer));
      return tokens.every((token) => longerTokens.has(token));
    });
    if (!covered) kept.push(line);
  }
  return lines.filter((line) => kept.includes(line));
}

/** Keep the benefit cue. Drop room-size / bed copy glued onto the same line. */
function benefitWithoutRoomFacts(line: string): string | null {
  const text = collapseRepeatedPhrase(line);
  if (!text) return null;
  if (!ROOM_FACT.test(text) && !ROOM_TAIL.test(text)) return text;
  if (!BENEFIT_CUE.test(text)) return null;
  const cut = text.search(ROOM_TAIL);
  const prefix = collapseRepeatedPhrase(
    (cut > 0 ? text.slice(0, cut) : text).trim().replace(/[-–,:]+$/g, ""),
  );
  if (!prefix || !BENEFIT_CUE.test(prefix)) return null;
  if (cut > 0) return prefix;
  if (ROOM_FACT.test(prefix) || ROOM_TAIL.test(prefix)) return null;
  return prefix;
}

/**
 * Keep stay-date benefit lines in the returned wording.
 * Drops blanks, duplicate lines, and a short line already covered by a longer line.
 * Does not shorten credits or upgrades.
 */
export function shortUniqueBenefitLines(lines: string[]): string[] {
  return collapseCoveredBenefitLines(
    uniqueLines(
      lines
        .map((line) => benefitWithoutRoomFacts(line) ?? "")
        .filter((line) => line.length > 0),
    ),
  );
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

  const fromText = candidates
    .map((line) => benefitWithoutRoomFacts(line))
    .filter((line): line is string => Boolean(line))
    .filter((line) => {
      if (isDroppedLine(line)) return false;
      if (/^terms\b/i.test(line)) return false;
      if (isRoomFactOnly(line)) return false;
      if (checkIn && checkOut && !lineAppliesToStay(line, checkIn, checkOut)) return false;
      return true;
    });

  const fromInclusions = input.inclusions
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !isDroppedLine(line))
    .filter((line) => (checkIn && checkOut ? lineAppliesToStay(line, checkIn, checkOut) : true));

  return shortUniqueBenefitLines(
    filterLinesForConfirmedMeal(
      uniqueLines([...fromText, ...fromInclusions]),
      input.board,
      input.mealsIncluded,
    ),
  );
}
