import type { PropertyContract, PropertyContractBenefit } from "@pureluxe/db";
import { rateMessages } from "@pureluxe/shared";

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function benefitItems(benefit: PropertyContractBenefit): string[] {
  if (!Array.isArray(benefit.items)) return [];
  return benefit.items
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim());
}

function benefitRequires(benefit: PropertyContractBenefit): string | null {
  return textValue(benefit.requires);
}

function benefitMinNights(benefit: PropertyContractBenefit): number | null {
  const raw: unknown = benefit.min_nights;
  const nights =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim()
        ? Number(raw)
        : NaN;
  return Number.isFinite(nights) && nights > 0 ? nights : null;
}

function stayMeetsMinNights(
  benefit: PropertyContractBenefit,
  stayNightCount: number,
): boolean {
  const minNights = benefitMinNights(benefit);
  if (minNights == null) return true;
  return stayNightCount >= minNights;
}

/**
 * True when this group comes with the room for this stay.
 * Needs `included: true`, no `requires`, and a stay that meets `min_nights`.
 * Missing `included` fails closed. `type` is not used.
 */
export function isIncludedContractBenefit(
  benefit: PropertyContractBenefit,
  stayNightCount: number,
): boolean {
  if (benefit.included !== true) return false;
  if (benefitRequires(benefit)) return false;
  return stayMeetsMinNights(benefit, stayNightCount);
}

/** One advisor line: type, conditions, then items. Null when the group is empty. */
export function formatContractBenefitLine(
  benefit: PropertyContractBenefit,
): string | null {
  const rawType = textValue(benefit.type)?.replaceAll("_", " ");
  const type = rawType
    ? rawType.charAt(0).toUpperCase() + rawType.slice(1)
    : "";
  const items = benefitItems(benefit);
  if (!type && items.length === 0) return null;

  const needs: string[] = [];
  const minNights = benefitMinNights(benefit);
  if (minNights != null) {
    needs.push(rateMessages.benefit.nightsOrMore(minNights));
  }
  const requires = benefitRequires(benefit)?.replaceAll("_", " ");
  if (requires) needs.push(requires);
  if (benefit.included !== true && !requires) {
    needs.push(rateMessages.benefit.confirmEligibility);
  }

  return rateMessages.benefit.offerLine(
    type || rateMessages.benefit.unnamed,
    needs,
    items,
  );
}

/** Item names that belong on room inclusions for this stay. */
export function includedContractBenefitItems(
  contract: PropertyContract | null,
  stayNightCount: number,
): string[] {
  if (!contract?.benefits?.length) return [];
  const lines: string[] = [];
  for (const benefit of contract.benefits) {
    if (!isIncludedContractBenefit(benefit, stayNightCount)) continue;
    lines.push(...benefitItems(benefit));
  }
  return lines;
}

/**
 * Groups that are not automatic room inclusions.
 * Includes missing `included`, `included: false`, `requires`, and unmet min nights.
 */
export function conditionalContractBenefitLines(
  contract: PropertyContract | null,
  stayNightCount: number,
): string[] {
  if (!contract?.benefits?.length) return [];
  const lines: string[] = [];
  for (const benefit of contract.benefits) {
    if (isIncludedContractBenefit(benefit, stayNightCount)) continue;
    const line = formatContractBenefitLine(benefit);
    if (line) lines.push(line);
  }
  return lines;
}
