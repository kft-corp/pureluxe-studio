/**
 * Atlas Hotels tab — dry-run plan + apply upsert.
 *
 * Geo: region → country → city → entity + hotel details.
 * Money link: create/link properties from external_key.
 * Always placeholder=false, not_yet_open=false.
 * advisor_take writes as the signed-in admin (human writer + author id).
 */
import {
  AppError,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  HOTELS_IMPORT_SOFT_LIMIT,
  getCountryName,
  isValidCountryCode,
  messages,
  type HotelsImportPlanSummary,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type {
  KbContractStatus,
  KbHotelGuideScoreFactors,
  KbHotelPriceTier,
  KbTier,
} from "../../schema";
import { findDestinationProfileByText } from "../rates/destination-profiles";
import {
  findPropertyByExternalKey,
  insertProperty,
  updateProperty,
} from "../rates/properties";
import { writeKbEntityAdvisorTake } from "../kb/advisor-take-write";
import { findKbEntityByExternalKey, insertKbEntity, updateKbEntity } from "../kb/entities";
import { upsertKbHotelDetails } from "../kb/entity-details";
import {
  findActiveKbCountryByCode,
  upsertKbCityByCountryAndName,
  upsertKbCountryByCode,
  upsertKbRegionByName,
} from "../kb/places";
import { resolveOrCreateKbSourceByName } from "../kb/sources";
import {
  cellBool,
  cellNumber,
  cellStringList,
  cellText,
  isHttpUrl,
  normalizeExternalKey,
  parseContractStatus,
  parseGuideScoreFactors,
  parseKbTier,
  parseLuxuryBand,
} from "./cells";
import {
  findWorkbookSheet,
  parseWorkbookBuffer,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";
import { createImportBatch, finishImportBatch } from "./batches";

const HOTELS_TAB = "Hotels";
const REQUIRED_HEADERS = [
  "external_key",
  "country_code",
  "city_name",
  "hotel_name",
] as const;

const DEFAULT_SOURCE_NAME = "excel_import";
const UNKNOWN_REGION = "Unknown";

export type HotelsParsedRow = {
  sheet_row: number;
  external_key: string;
  region: string | null;
  country_name: string | null;
  country_code: string;
  city_name: string;
  hotel_name: string;
  brand: string | null;
  aliases: string[];
  description: string | null;
  advisor_take: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  latitude: number | null;
  longitude: number | null;
  website_url: string | null;
  kb_tier: KbTier;
  contract_status: KbContractStatus;
  client_ready: boolean;
  active: boolean;
  source_name: string;
  luxury_band: KbHotelPriceTier | null;
  luxury_band_legacy: boolean;
  guide_area: string | null;
  guide_partner: string | null;
  guide_score: number | null;
  guide_score_factors: KbHotelGuideScoreFactors | null;
  style_tags: string[];
  dining_notes: string | null;
  wellness_notes: string | null;
  best_for: string[];
  not_ideal_for: string[];
  preferred_partner: boolean;
  booking_notes: string | null;
  /** Columns that had a non-blank Excel value (details present-only). */
  present: {
    dining_notes: boolean;
    wellness_notes: boolean;
    style_tags: boolean;
    luxury_band: boolean;
    guide_area: boolean;
    guide_partner: boolean;
    guide_score: boolean;
    guide_score_factors: boolean;
    best_for: boolean;
    not_ideal_for: boolean;
    preferred_partner: boolean;
    booking_notes: boolean;
    aliases: boolean;
    brand: boolean;
    description: boolean;
    advisor_take: boolean;
    address_line_1: boolean;
    address_line_2: boolean;
    latitude: boolean;
    longitude: boolean;
    website_url: boolean;
    kb_tier: boolean;
    contract_status: boolean;
    client_ready: boolean;
    active: boolean;
    region: boolean;
  };
};

export type HotelsImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  hotel_name: string | null;
  entity_id: string | null;
  property_id: string | null;
  message: string | null;
  parsed: HotelsParsedRow | null;
};

export type HotelsImportPlan = {
  workbook_kind: "atlas_kb";
  tab_name: "Hotels";
  counts: ImportPlanCounts;
  rows: HotelsImportPlanRow[];
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
};

function emptyCounts(): ImportPlanCounts {
  return { total: 0, create: 0, update: 0, skip: 0, fail: 0 };
}

function bump(counts: ImportPlanCounts, action: ImportRowAction): void {
  counts.total += 1;
  counts[action] += 1;
}

function issue(
  row: number,
  code: string,
  message: string,
  level: "error" | "warn",
  external_key?: string | null,
): ImportRowIssue {
  return makeImportIssue({
    sheet: HOTELS_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

function parseHotelsRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): HotelsParsedRow | null {
  const external_key = normalizeExternalKey(values.external_key);
  const country_code_raw = cellText(values.country_code);
  const city_name = cellText(values.city_name);
  const hotel_name = cellText(values.hotel_name);

  // Blank required set → skip (not fail)
  if (!external_key && !country_code_raw && !city_name && !hotel_name) {
    return null;
  }

  if (!external_key || !country_code_raw || !city_name || !hotel_name) {
    issues.push(
      issue(
        sheetRow,
        "row_required_missing",
        messages.error.rowRequiredMissing,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
    issues.push(
      issue(
        sheetRow,
        "invalid_country_code",
        messages.error.invalidCountryCode,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const present = {
    dining_notes: cellText(values.dining_notes) != null,
    wellness_notes: cellText(values.wellness_notes) != null,
    style_tags: cellText(values.style_tags) != null,
    luxury_band:
      cellText(values.luxury_band) != null ||
      cellText(values.price_tier) != null,
    guide_area: cellText(values.guide_area) != null,
    guide_partner: cellText(values.guide_partner) != null,
    guide_score: cellText(values.guide_score) != null,
    guide_score_factors: cellText(values.guide_score_factors) != null,
    best_for: cellText(values.best_for) != null,
    not_ideal_for: cellText(values.not_ideal_for) != null,
    preferred_partner: cellText(values.preferred_partner) != null,
    booking_notes: cellText(values.booking_notes) != null,
    aliases: cellText(values.aliases) != null,
    brand: cellText(values.brand) != null,
    description: cellText(values.description) != null,
    advisor_take: cellText(values.advisor_take) != null,
    address_line_1: cellText(values.address_line_1) != null,
    address_line_2: cellText(values.address_line_2) != null,
    latitude: cellText(values.latitude) != null,
    longitude: cellText(values.longitude) != null,
    website_url: cellText(values.website_url) != null,
    kb_tier: cellText(values.kb_tier) != null,
    contract_status: cellText(values.contract_status) != null,
    client_ready: cellText(values.client_ready) != null,
    active: cellText(values.active) != null,
    region: cellText(values.region) != null,
  };

  const region = cellText(values.region);
  if (!region) {
    issues.push(
      issue(
        sheetRow,
        "region_unknown",
        messages.warn.regionUnknown,
        "warn",
        external_key,
      ),
    );
  }

  const website_url = cellText(values.website_url);
  if (website_url && !isHttpUrl(website_url)) {
    issues.push(
      issue(
        sheetRow,
        "invalid_website_url",
        messages.error.invalidWebsiteUrl,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const tierParsed = parseKbTier(values.kb_tier);
  if (!tierParsed.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_kb_tier",
        messages.error.invalidKbTier,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const statusParsed = parseContractStatus(values.contract_status);
  if (!statusParsed.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_contract_status",
        messages.error.invalidContractStatus,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const luxuryParsed = parseLuxuryBand(
    values.luxury_band ?? values.price_tier,
  );
  if (!luxuryParsed.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_luxury_band",
        messages.error.invalidLuxuryBand,
        "error",
        external_key,
      ),
    );
    return null;
  }
  if (luxuryParsed.legacy) {
    issues.push(
      issue(
        sheetRow,
        "luxury_band_legacy",
        messages.warn.luxuryBandLegacy,
        "warn",
        external_key,
      ),
    );
  }

  const guideScore = cellNumber(values.guide_score);
  if (!guideScore.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_guide_score",
        messages.error.invalidGuideScore,
        "error",
        external_key,
      ),
    );
    return null;
  }
  if (
    guideScore.value != null &&
    (guideScore.value < 1 || guideScore.value > 5)
  ) {
    issues.push(
      issue(
        sheetRow,
        "invalid_guide_score",
        messages.error.invalidGuideScore,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const factorsParsed = parseGuideScoreFactors(values.guide_score_factors);
  if (!factorsParsed.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_guide_score_factors",
        messages.error.invalidGuideScoreFactors,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const lat = cellNumber(values.latitude);
  const lng = cellNumber(values.longitude);
  if (!lat.ok || !lng.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_number",
        messages.error.invalidNumber,
        "error",
        external_key,
      ),
    );
    return null;
  }

  const clientReady = cellBool(values.client_ready);
  const active = cellBool(values.active);
  const preferred = cellBool(values.preferred_partner);
  if (!clientReady.ok || !active.ok || !preferred.ok) {
    issues.push(
      issue(
        sheetRow,
        "invalid_boolean",
        messages.error.invalidBoolean,
        "error",
        external_key,
      ),
    );
    return null;
  }

  if (tierParsed.value === "kb_verified") {
    issues.push(
      issue(
        sheetRow,
        "kb_verified_gated",
        messages.warn.kbVerifiedGated,
        "warn",
        external_key,
      ),
    );
  }
  const country_name =
    cellText(values.country_name) ?? getCountryName(country_code);

  return {
    sheet_row: sheetRow,
    external_key,
    region,
    country_name,
    country_code,
    city_name,
    hotel_name,
    brand: cellText(values.brand),
    aliases: cellStringList(values.aliases),
    description: cellText(values.description),
    advisor_take: cellText(values.advisor_take),
    address_line_1: cellText(values.address_line_1),
    address_line_2: cellText(values.address_line_2),
    latitude: lat.value,
    longitude: lng.value,
    website_url,
    kb_tier: tierParsed.value ?? "kb_scraped",
    contract_status: statusParsed.value ?? "unknown",
    client_ready: clientReady.value ?? false,
    active: active.value ?? true,
    source_name: cellText(values.source_name) ?? DEFAULT_SOURCE_NAME,
    luxury_band: luxuryParsed.value,
    luxury_band_legacy: luxuryParsed.legacy,
    guide_area: cellText(values.guide_area),
    guide_partner: cellText(values.guide_partner),
    guide_score: guideScore.value,
    guide_score_factors: factorsParsed.value,
    style_tags: cellStringList(values.style_tags),
    dining_notes: cellText(values.dining_notes),
    wellness_notes: cellText(values.wellness_notes),
    best_for: cellStringList(values.best_for),
    not_ideal_for: cellStringList(values.not_ideal_for),
    preferred_partner: preferred.value ?? false,
    booking_notes: cellText(values.booking_notes),
    present,
  };
}

function toSummary(plan: HotelsImportPlan): HotelsImportPlanSummary {
  return {
    workbook_kind: "atlas_kb",
    tab_name: "Hotels",
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      sheet_row: r.sheet_row,
      action: r.action,
      external_key: r.external_key,
      hotel_name: r.hotel_name,
      entity_id: r.entity_id,
      property_id: r.property_id,
      message: r.message,
    })),
    issues: plan.issues,
    soft_limit_exceeded: plan.soft_limit_exceeded,
    hard_warn_exceeded: plan.hard_warn_exceeded,
  };
}

/**
 * Build a Hotels dry-run plan from a parsed workbook (no DB writes except
 * optional batch audit when batch options are passed).
 */
export async function planHotelsImport(
  workbook: ParsedWorkbook,
): Promise<HotelsImportPlan> {
  const sheet = findWorkbookSheet(workbook, HOTELS_TAB);
  const issues: ImportRowIssue[] = [];
  const rows: HotelsImportPlanRow[] = [];
  const counts = emptyCounts();

  if (!sheet) {
    throw new AppError({
      userMessage: messages.error.hotelsTabMissing,
      code: "import.hotels_tab_missing",
      status: 400,
    });
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.hotelsHeadersMissing,
      code: "import.hotels_headers_missing",
      status: 400,
    });
  }

  const seenKeys = new Set<string>();

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseHotelsRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        bump(counts, "fail");
        rows.push({
          sheet_row: row.sheet_row,
          action: "fail",
          external_key: normalizeExternalKey(row.values.external_key),
          hotel_name: cellText(row.values.hotel_name),
          entity_id: null,
          property_id: null,
          message: newErrors[0]?.message ?? messages.error.rowRequiredMissing,
          parsed: null,
        });
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          hotel_name: null,
          entity_id: null,
          property_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    if (seenKeys.has(parsed.external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_external_key",
          messages.error.duplicateExternalKey,
          "error",
          parsed.external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        hotel_name: parsed.hotel_name,
        entity_id: null,
        property_id: null,
        message: messages.error.duplicateExternalKey,
        parsed: null,
      });
      continue;
    }
    seenKeys.add(parsed.external_key);

    const [existingEntity, existingProperty] = await Promise.all([
      findKbEntityByExternalKey(parsed.external_key),
      findPropertyByExternalKey(parsed.external_key),
    ]);

    if (existingEntity && existingEntity.entity_type !== "hotel") {
      issues.push(
        issue(
          row.sheet_row,
          "external_key_not_hotel",
          messages.error.externalKeyNotHotel,
          "error",
          parsed.external_key,
        ),
      );
      bump(counts, "fail");
      rows.push({
        sheet_row: row.sheet_row,
        action: "fail",
        external_key: parsed.external_key,
        hotel_name: parsed.hotel_name,
        entity_id: existingEntity.id,
        property_id: existingProperty?.id ?? null,
        message: messages.error.externalKeyNotHotel,
        parsed: null,
      });
      continue;
    }

    const action: ImportRowAction = existingEntity ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key: parsed.external_key,
      hotel_name: parsed.hotel_name,
      entity_id: existingEntity?.id ?? null,
      property_id:
        existingEntity?.property_id ?? existingProperty?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > HOTELS_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows > HOTELS_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

  if (soft_limit_exceeded) {
    issues.unshift(
      issue(1, "soft_limit_exceeded", messages.warn.softLimitExceeded, "warn"),
    );
  }
  if (hard_warn_exceeded) {
    issues.unshift(
      issue(1, "hard_warn_exceeded", messages.warn.hardWarnExceeded, "warn"),
    );
  }

  return {
    workbook_kind: "atlas_kb",
    tab_name: "Hotels",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
  };
}

/** Parse buffer → Hotels dry-run plan (no writes). */
export async function planHotelsImportFromBuffer(
  buffer: ArrayBuffer | Buffer | Uint8Array,
): Promise<HotelsImportPlan> {
  const workbook = await parseWorkbookBuffer(buffer);
  return planHotelsImport(workbook);
}

async function applyOneHotel(
  parsed: HotelsParsedRow,
  authorId: string | null,
): Promise<{
  entity_id: string;
  property_id: string;
  action: "create" | "update";
  advisor_take_skipped: boolean;
}> {
  // Never re-parent an existing country from a blank hotel region ("Unknown").
  const regionName = parsed.region?.trim() || null;
  let regionId: string | undefined;
  let regionLabel: string | null = regionName;
  if (regionName) {
    const region = await upsertKbRegionByName(regionName);
    regionId = region.id;
    regionLabel = region.name;
  } else {
    const existingCountry = await findActiveKbCountryByCode(
      parsed.country_code,
    );
    if (!existingCountry) {
      const region = await upsertKbRegionByName(UNKNOWN_REGION);
      regionId = region.id;
      regionLabel = region.name;
    }
  }

  const country = await upsertKbCountryByCode({
    country_code: parsed.country_code,
    name: parsed.country_name ?? parsed.country_code,
    ...(regionId !== undefined ? { region_id: regionId } : {}),
  });

  let destinationProfileId: string | null = null;
  const profile = await findDestinationProfileByText(parsed.city_name);
  if (profile) {
    destinationProfileId = profile.id;
  }

  const city = await upsertKbCityByCountryAndName({
    country_id: country.id,
    name: parsed.city_name,
    destination_profile_id: destinationProfileId,
  });

  if (!destinationProfileId && !city.destination_profile_id) {
    // soft warn only at plan time; apply stays quiet
  }

  const source = await resolveOrCreateKbSourceByName(parsed.source_name);

  const existingEntity = await findKbEntityByExternalKey(parsed.external_key);
  if (existingEntity && existingEntity.entity_type !== "hotel") {
    throw new AppError({
      userMessage: messages.error.externalKeyNotHotel,
      code: "import.external_key_not_hotel",
      status: 400,
    });
  }
  const action: "create" | "update" = existingEntity ? "update" : "create";

  let property = await findPropertyByExternalKey(parsed.external_key);
  if (!property) {
    property = await insertProperty({
      name: parsed.hotel_name,
      external_key: parsed.external_key,
      brand: parsed.brand,
      city: parsed.city_name,
      country: country.name,
      region: regionLabel,
      aliases: parsed.aliases,
      kb_country_id: country.id,
      kb_city_id: city.id,
      destination_profile_id:
        city.destination_profile_id ?? destinationProfileId,
      preferred_partner: parsed.preferred_partner,
      booking_notes: parsed.booking_notes,
      active: parsed.active,
    });
  } else {
    await updateProperty({
      id: property.id,
      name: parsed.hotel_name,
      brand: parsed.present.brand ? parsed.brand : undefined,
      city: parsed.city_name,
      country: country.name,
      region: regionLabel ?? undefined,
      aliases: parsed.present.aliases ? parsed.aliases : undefined,
      kb_country_id: country.id,
      kb_city_id: city.id,
      destination_profile_id:
        city.destination_profile_id ?? destinationProfileId ?? undefined,
      preferred_partner: parsed.present.preferred_partner
        ? parsed.preferred_partner
        : undefined,
      booking_notes: parsed.present.booking_notes
        ? parsed.booking_notes
        : undefined,
      active: parsed.present.active ? parsed.active : undefined,
    });
  }

  const gatedTier =
    parsed.kb_tier === "kb_verified" ? "kb_scraped" : parsed.kb_tier;
  const gatedClientReady =
    parsed.client_ready === true ? false : parsed.client_ready;

  const entityFields = {
    entity_type: "hotel" as const,
    name: parsed.hotel_name,
    brand: parsed.brand,
    description: parsed.description,
    kb_tier: gatedTier,
    provenance: "kb" as const,
    source_id: source.id,
    source_name: source.name,
    region_id: regionId ?? country.region_id,
    country_id: country.id,
    city_id: city.id,
    address_line_1: parsed.address_line_1,
    address_line_2: parsed.address_line_2,
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    website_url: parsed.website_url,
    destination_profile_id:
      city.destination_profile_id ?? destinationProfileId,
    property_id: property.id,
    contract_status: parsed.contract_status,
    client_ready: gatedClientReady,
    placeholder: false,
    not_yet_open: false,
    external_key: parsed.external_key,
    aliases: parsed.aliases,
    active: parsed.active,
  };

  let entityId: string;
  if (!existingEntity) {
    const created = await insertKbEntity(entityFields);
    entityId = created.id;
  } else {
    const patchKbTier =
      parsed.present.kb_tier && parsed.kb_tier !== "kb_verified"
        ? entityFields.kb_tier
        : undefined;
    const patchClientReady =
      parsed.present.client_ready && parsed.client_ready !== true
        ? entityFields.client_ready
        : undefined;
    await updateKbEntity({
      id: existingEntity.id,
      name: entityFields.name,
      brand: parsed.present.brand ? entityFields.brand : undefined,
      description: parsed.present.description
        ? entityFields.description
        : undefined,
      kb_tier: patchKbTier,
      source_id: entityFields.source_id,
      source_name: entityFields.source_name,
      region_id: entityFields.region_id,
      country_id: entityFields.country_id,
      city_id: entityFields.city_id,
      address_line_1: parsed.present.address_line_1
        ? entityFields.address_line_1
        : undefined,
      address_line_2: parsed.present.address_line_2
        ? entityFields.address_line_2
        : undefined,
      latitude: parsed.present.latitude ? entityFields.latitude : undefined,
      longitude: parsed.present.longitude ? entityFields.longitude : undefined,
      website_url: parsed.present.website_url
        ? entityFields.website_url
        : undefined,
      destination_profile_id: entityFields.destination_profile_id,
      property_id: property.id,
      contract_status: parsed.present.contract_status
        ? entityFields.contract_status
        : undefined,
      client_ready: patchClientReady,
      placeholder: false,
      not_yet_open: false,
      external_key: entityFields.external_key,
      aliases: parsed.present.aliases ? entityFields.aliases : undefined,
      active: parsed.present.active ? entityFields.active : undefined,
    });
    entityId = existingEntity.id;
  }

  const detailsInput: Parameters<typeof upsertKbHotelDetails>[0] = {
    entity_id: entityId,
    present_only: true,
  };
  if (parsed.present.dining_notes) {
    detailsInput.dining_notes = parsed.dining_notes;
  }
  if (parsed.present.wellness_notes) {
    detailsInput.wellness_notes = parsed.wellness_notes;
  }
  if (parsed.present.style_tags) {
    detailsInput.style_tags = parsed.style_tags;
  }
  if (parsed.present.luxury_band) {
    detailsInput.luxury_band = parsed.luxury_band;
  }
  if (parsed.present.guide_area) {
    detailsInput.guide_area = parsed.guide_area;
  }
  if (parsed.present.guide_partner) {
    detailsInput.guide_partner = parsed.guide_partner;
  }
  if (parsed.present.guide_score) {
    detailsInput.guide_score = parsed.guide_score;
  }
  if (parsed.present.guide_score_factors) {
    detailsInput.guide_score_factors = parsed.guide_score_factors ?? {};
  }
  if (parsed.present.best_for) {
    detailsInput.best_for = parsed.best_for;
  }
  if (parsed.present.not_ideal_for) {
    detailsInput.not_ideal_for = parsed.not_ideal_for;
  }

  // Always ensure a details row exists on create; on update only if any field present
  if (action === "create" || Object.keys(detailsInput).length > 2) {
    await upsertKbHotelDetails(detailsInput);
  }

  let advisor_take_skipped = false;
  if (parsed.present.advisor_take) {
    if (authorId) {
      await writeKbEntityAdvisorTake({
        entity_id: entityId,
        advisor_take: parsed.advisor_take,
        author_id: authorId,
      });
    } else {
      advisor_take_skipped = true;
    }
  }

  return {
    entity_id: entityId,
    property_id: property.id,
    action,
    advisor_take_skipped,
  };
}

export type ApplyHotelsImportInput = {
  plan: HotelsImportPlan;
  source_path: string;
  started_by_id?: string | null;
  /** When set, finish this batch instead of creating a new one. */
  batch_id?: string | null;
  /** When false, apply rows only — caller persists import_batches (multi-tab). */
  persist_batch?: boolean;
};

export type ApplyHotelsImportResult = {
  plan: HotelsImportPlanSummary;
  batch_id: string;
  applied: {
    create: number;
    update: number;
    skip: number;
    fail: number;
  };
};

/**
 * Apply a Hotels plan (writes). Skips fail/skip rows. Idempotent on external_key.
 */
export async function applyHotelsImport(
  input: ApplyHotelsImportInput,
): Promise<ApplyHotelsImportResult> {
  const applied = { create: 0, update: 0, skip: 0, fail: 0 };
  const issues: ImportRowIssue[] = [...input.plan.issues];
  const resultRows: HotelsImportPlanRow[] = [];

  for (const row of input.plan.rows) {
    if (row.action === "skip") {
      applied.skip += 1;
      resultRows.push(row);
      continue;
    }
    if (row.action === "fail" || !row.parsed) {
      applied.fail += 1;
      resultRows.push(row);
      continue;
    }

    try {
      const result = await applyOneHotel(
        row.parsed,
        input.started_by_id ?? null,
      );
      if (result.action === "create") applied.create += 1;
      else applied.update += 1;
      if (result.advisor_take_skipped) {
        issues.push(
          issue(
            row.sheet_row,
            "advisor_take_skipped",
            messages.warn.advisorTakeSkipped,
            "warn",
            row.external_key,
          ),
        );
      }
      resultRows.push({
        ...row,
        action: result.action,
        entity_id: result.entity_id,
        property_id: result.property_id,
      });
    } catch (cause) {
      applied.fail += 1;
      const message =
        cause instanceof AppError
          ? cause.userMessage
          : messages.error.applyFailed;
      issues.push(
        issue(
          row.sheet_row,
          "apply_failed",
          message,
          "error",
          row.external_key,
        ),
      );
      resultRows.push({
        ...row,
        action: "fail",
        message,
        parsed: row.parsed,
      });
    }
  }

  const counts: ImportPlanCounts = {
    total: resultRows.length,
    create: applied.create,
    update: applied.update,
    skip: applied.skip,
    fail: applied.fail,
  };

  const plan: HotelsImportPlan = {
    ...input.plan,
    counts,
    rows: resultRows,
    issues,
  };

  if (input.persist_batch === false) {
    return {
      plan: toSummary(plan),
      batch_id: input.batch_id ?? "",
      applied,
    };
  }

  const batch =
    input.batch_id != null
      ? await finishImportBatch({
          id: input.batch_id,
          dry_run: false,
          counts,
          issues,
          workbook_kind: "atlas_kb",
          tab_name: HOTELS_TAB,
          meta: {
            soft_limit_exceeded: input.plan.soft_limit_exceeded,
            hard_warn_exceeded: input.plan.hard_warn_exceeded,
          },
        })
      : await createImportBatch({
          source_path: input.source_path,
          workbook_kind: "atlas_kb",
          tab_name: HOTELS_TAB,
          dry_run: false,
          started_by_id: input.started_by_id ?? null,
          meta: {
            soft_limit_exceeded: input.plan.soft_limit_exceeded,
            hard_warn_exceeded: input.plan.hard_warn_exceeded,
          },
        }).then(async (created) =>
          finishImportBatch({
            id: created.id,
            dry_run: false,
            counts,
            issues,
            workbook_kind: "atlas_kb",
            tab_name: HOTELS_TAB,
          }),
        );

  if (!batch) {
    throw new AppError({
      userMessage: messages.error.applyFailed,
      code: "import.apply_batch_missing",
      status: 500,
    });
  }

  return {
    plan: toSummary(plan),
    batch_id: batch.id,
    applied,
  };
}

/** Empty Hotels plan when the tab is missing (child-tab-only drops). */
export function emptyHotelsImportPlan(): HotelsImportPlan {
  return {
    workbook_kind: "atlas_kb",
    tab_name: "Hotels",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
  };
}

export type DryRunHotelsImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

/**
 * Dry-run Hotels import and persist an import_batches audit row.
 */
export async function dryRunHotelsImport(
  input: DryRunHotelsImportInput,
): Promise<{ plan: HotelsImportPlanSummary; batch_id: string; full: HotelsImportPlan }> {
  const full = await planHotelsImportFromBuffer(input.buffer);
  const summary = toSummary(full);

  const batch =
    input.batch_id != null
      ? await finishImportBatch({
          id: input.batch_id,
          dry_run: true,
          counts: full.counts,
          issues: full.issues,
          workbook_kind: "atlas_kb",
          tab_name: HOTELS_TAB,
          meta: {
            soft_limit_exceeded: full.soft_limit_exceeded,
            hard_warn_exceeded: full.hard_warn_exceeded,
          },
        })
      : await createImportBatch({
          source_path: input.source_path,
          workbook_kind: "atlas_kb",
          tab_name: HOTELS_TAB,
          dry_run: true,
          started_by_id: input.started_by_id ?? null,
        }).then((created) =>
          finishImportBatch({
            id: created.id,
            dry_run: true,
            counts: full.counts,
            issues: full.issues,
            workbook_kind: "atlas_kb",
            tab_name: HOTELS_TAB,
            meta: {
              soft_limit_exceeded: full.soft_limit_exceeded,
              hard_warn_exceeded: full.hard_warn_exceeded,
            },
          }),
        );

  if (!batch) {
    throw new AppError({
      userMessage: messages.error.dryRunFailed,
      code: "import.dry_run_batch_missing",
      status: 500,
    });
  }

  return { plan: summary, batch_id: batch.id, full };
}

export { toSummary as hotelsImportPlanToSummary };
