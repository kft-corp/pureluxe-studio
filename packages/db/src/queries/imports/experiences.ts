/**
 * Atlas Experiences tab — dry-run plan + apply (activity / restaurant entities).
 * Match by entity_type + city + name. external_key is built on create only
 * as `{country}-{city}-{type}-{name}` and never rewritten.
 * City must already exist — rows with a missing city fail (or pendingCityKeys).
 */
import {
  AppError,
  EXPERIENCES_IMPORT_SOFT_LIMIT,
  HOTELS_IMPORT_HARD_WARN_MULTIPLIER,
  isValidCountryCode,
  messages,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import { makeImportIssue } from "./issue";

import type { KbTier } from "../../schema";
import {
  findActiveKbEntityByIdentity,
  insertKbEntity,
  updateKbEntity,
} from "../kb/entities";
import {
  upsertKbActivityDetails,
  upsertKbRestaurantDetails,
} from "../kb/entity-details";
import {
  findActiveKbCityByCountryAndName,
  findActiveKbCountryByCode,
  findActiveKbCountryById,
} from "../kb/places";
import {
  buildExperienceExternalKey,
  cellBool,
  cellText,
  parseKbTier,
} from "./cells";
import {
  findWorkbookSheet,
  sheetHasHeaders,
  type ParsedWorkbook,
} from "./parse-workbook";
import { cityPendingKey } from "./pending-parents";

const EXPERIENCES_TAB = "Experiences";
const REQUIRED_HEADERS = [
  "country_code",
  "city_name",
  "name",
  "entity_type",
] as const;

type ExperienceEntityType = "activity" | "restaurant";

const GUIDE_FIELDS = [
  "guide_type",
  "who_it_suits",
  "lead_time",
  "veg_jain_notes",
  "seen_in",
] as const;

type ExperienceGuideField = (typeof GUIDE_FIELDS)[number];

export type ExperiencesParsedRow = {
  sheet_row: number;
  country_code: string;
  city_name: string;
  name: string;
  entity_type: ExperienceEntityType;
  guide: Partial<Record<ExperienceGuideField, string>>;
  about: string | null;
  kb_tier: KbTier | null;
  client_ready: boolean | null;
  active: boolean | null;
};

export type ExperiencesImportPlanRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  name: string | null;
  /** Resolved entity id (update) or created id (after apply). */
  entity_id: string | null;
  country_id: string | null;
  city_id: string | null;
  message: string | null;
  parsed: ExperiencesParsedRow | null;
};

export type ExperiencesImportPlan = {
  tab_name: "Experiences";
  counts: ImportPlanCounts;
  rows: ExperiencesImportPlanRow[];
  issues: ImportRowIssue[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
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
    sheet: EXPERIENCES_TAB,
    row,
    code,
    message,
    level,
    external_key: external_key ?? null,
  });
}

/** Sheet-level identity (not the stored entity external_key). */
function experienceIdentityKey(
  countryCode: string,
  cityName: string,
  entityType: string,
  name: string,
): string {
  return `${countryCode}:${cityName}:${entityType}:${name}`.toLowerCase();
}

function emptySkippedPlan(): ExperiencesImportPlan {
  return {
    tab_name: "Experiences",
    counts: emptyCounts(),
    rows: [],
    issues: [],
    soft_limit_exceeded: false,
    hard_warn_exceeded: false,
    skipped: true,
  };
}

function parseExperienceRow(
  sheetRow: number,
  values: Record<string, unknown>,
  issues: ImportRowIssue[],
): ExperiencesParsedRow | null {
  const country_code_raw = cellText(values.country_code);
  const city_name = cellText(values.city_name);
  const name = cellText(values.name);
  const typeText = cellText(values.entity_type)?.toLowerCase() ?? null;

  if (!country_code_raw && !city_name && !name && !typeText) return null;

  const rawKey =
    country_code_raw && city_name && name && typeText
      ? experienceIdentityKey(
          country_code_raw.toUpperCase(),
          city_name,
          typeText,
          name,
        )
      : null;

  const fail = (code: string, message: string): null => {
    issues.push(issue(sheetRow, code, message, "error", rawKey));
    return null;
  };

  if (!country_code_raw || !city_name || !name || !typeText) {
    return fail(
      "experiences_row_required",
      messages.error.experiencesRowRequiredMissing,
    );
  }

  const country_code = country_code_raw.toUpperCase();
  if (!isValidCountryCode(country_code)) {
    return fail("invalid_country_code", messages.error.invalidCountryCode);
  }

  if (typeText !== "activity" && typeText !== "restaurant") {
    return fail("invalid_entity_type", messages.error.invalidEntityType);
  }

  const tier = parseKbTier(values.kb_tier);
  if (!tier.ok) {
    return fail("invalid_kb_tier", messages.error.invalidKbTier);
  }

  const clientReady = cellBool(values.client_ready);
  const active = cellBool(values.active);
  if (!clientReady.ok || !active.ok) {
    return fail("invalid_boolean", messages.error.invalidBoolean);
  }

  if (tier.value === "kb_verified") {
    issues.push(
      issue(
        sheetRow,
        "kb_verified_gated",
        messages.warn.kbVerifiedGated,
        "warn",
        rawKey,
      ),
    );
  }
  const guide: Partial<Record<ExperienceGuideField, string>> = {};
  for (const key of GUIDE_FIELDS) {
    const text = cellText(values[key]);
    if (text != null) guide[key] = text;
  }

  return {
    sheet_row: sheetRow,
    country_code,
    city_name,
    name,
    entity_type: typeText,
    guide,
    about: cellText(values.about),
    kb_tier: tier.value,
    client_ready: clientReady.value,
    active: active.value,
  };
}

/** Plan Experiences tab; skip quietly when sheet missing/empty. */
export async function planExperiencesImport(
  workbook: ParsedWorkbook,
  opts?: { pendingCityKeys?: ReadonlySet<string> },
): Promise<ExperiencesImportPlan> {
  const sheet = findWorkbookSheet(workbook, EXPERIENCES_TAB);
  if (!sheet || sheet.rows.length === 0) {
    return emptySkippedPlan();
  }

  if (!sheetHasHeaders(sheet, REQUIRED_HEADERS)) {
    throw new AppError({
      userMessage: messages.error.experiencesHeadersMissing,
      code: "import.experiences_headers_missing",
      status: 400,
    });
  }

  const issues: ImportRowIssue[] = [];
  const rows: ExperiencesImportPlanRow[] = [];
  const counts = emptyCounts();
  const seen = new Set<string>();
  const countryIdByCode = new Map<string, string | null>();

  const failRow = (
    sheetRow: number,
    external_key: string | null,
    name: string | null,
    message: string,
    country_id: string | null = null,
  ): void => {
    bump(counts, "fail");
    rows.push({
      sheet_row: sheetRow,
      action: "fail",
      external_key,
      name,
      entity_id: null,
      country_id,
      city_id: null,
      message,
      parsed: null,
    });
  };

  for (const row of sheet.rows) {
    const beforeIssues = issues.length;
    const parsed = parseExperienceRow(row.sheet_row, row.values, issues);
    const newErrors = issues
      .slice(beforeIssues)
      .filter((i) => i.level === "error");

    if (!parsed) {
      if (newErrors.length > 0) {
        const code = cellText(row.values.country_code)?.toUpperCase();
        const city = cellText(row.values.city_name);
        const name = cellText(row.values.name);
        const type = cellText(row.values.entity_type);
        failRow(
          row.sheet_row,
          code && city && name && type
            ? experienceIdentityKey(code, city, type, name)
            : null,
          name,
          newErrors[0]?.message ?? messages.error.experiencesRowRequiredMissing,
        );
      } else {
        bump(counts, "skip");
        rows.push({
          sheet_row: row.sheet_row,
          action: "skip",
          external_key: null,
          name: null,
          entity_id: null,
          country_id: null,
          city_id: null,
          message: null,
          parsed: null,
        });
      }
      continue;
    }

    const external_key = experienceIdentityKey(
      parsed.country_code,
      parsed.city_name,
      parsed.entity_type,
      parsed.name,
    );
    if (seen.has(external_key)) {
      issues.push(
        issue(
          row.sheet_row,
          "duplicate_experience",
          messages.error.duplicateExperience,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.name,
        messages.error.duplicateExperience,
      );
      continue;
    }
    seen.add(external_key);

    let countryId = countryIdByCode.get(parsed.country_code);
    if (countryId === undefined) {
      countryId =
        (await findActiveKbCountryByCode(parsed.country_code))?.id ?? null;
      countryIdByCode.set(parsed.country_code, countryId);
    }

    const city = countryId
      ? await findActiveKbCityByCountryAndName(countryId, parsed.city_name)
      : null;
    const cityPending =
      !city &&
      Boolean(
        opts?.pendingCityKeys?.has(
          cityPendingKey(parsed.country_code, parsed.city_name),
        ),
      );
    if (!city && !cityPending) {
      issues.push(
        issue(
          row.sheet_row,
          "parent_city_missing",
          messages.error.parentCityMissing,
          "error",
          external_key,
        ),
      );
      failRow(
        row.sheet_row,
        external_key,
        parsed.name,
        messages.error.parentCityMissing,
        countryId,
      );
      continue;
    }

    const existing = city
      ? await findActiveKbEntityByIdentity({
          entity_type: parsed.entity_type,
          city_id: city.id,
          name: parsed.name,
        })
      : null;

    const action: ImportRowAction = existing ? "update" : "create";
    bump(counts, action);
    rows.push({
      sheet_row: row.sheet_row,
      action,
      external_key,
      name: parsed.name,
      entity_id: existing?.id ?? null,
      country_id: countryId,
      city_id: city?.id ?? null,
      message: null,
      parsed,
    });
  }

  const dataRows = counts.create + counts.update + counts.fail;
  const soft_limit_exceeded = dataRows > EXPERIENCES_IMPORT_SOFT_LIMIT;
  const hard_warn_exceeded =
    dataRows >
    EXPERIENCES_IMPORT_SOFT_LIMIT * HOTELS_IMPORT_HARD_WARN_MULTIPLIER;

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
    tab_name: "Experiences",
    counts,
    rows,
    issues,
    soft_limit_exceeded,
    hard_warn_exceeded,
    skipped: false,
  };
}

async function resolveRegionId(
  countryId: string,
  cache: Map<string, string | null>,
): Promise<string | null> {
  if (cache.has(countryId)) return cache.get(countryId) ?? null;
  const country = await findActiveKbCountryById(countryId);
  const regionId = country?.region_id ?? null;
  cache.set(countryId, regionId);
  return regionId;
}

async function applyOneExperience(
  row: ExperiencesImportPlanRow,
  parsed: ExperiencesParsedRow,
  countryId: string,
  cityId: string,
  regionCache: Map<string, string | null>,
): Promise<string> {
  let entityId = row.entity_id;

  if (entityId) {
    // external_key is frozen on create — never patched here.
    // Excel cannot promote kb_verified / client_ready=true.
    await updateKbEntity({
      id: entityId,
      name: parsed.name,
      ...(parsed.about != null ? { description: parsed.about } : {}),
      ...(parsed.kb_tier && parsed.kb_tier !== "kb_verified"
        ? { kb_tier: parsed.kb_tier }
        : {}),
      ...(parsed.client_ready === false ? { client_ready: false } : {}),
      ...(parsed.active != null ? { active: parsed.active } : {}),
    });
  } else {
    const created = await insertKbEntity({
      entity_type: parsed.entity_type,
      name: parsed.name,
      description: parsed.about,
      external_key: buildExperienceExternalKey(
        parsed.country_code,
        parsed.city_name,
        parsed.entity_type,
        parsed.name,
      ),
      country_id: countryId,
      city_id: cityId,
      region_id: await resolveRegionId(countryId, regionCache),
      kb_tier:
        parsed.kb_tier === "kb_verified"
          ? "kb_scraped"
          : (parsed.kb_tier ?? undefined),
      client_ready:
        parsed.client_ready === true
          ? false
          : (parsed.client_ready ?? undefined),
      active: parsed.active ?? undefined,
    });
    entityId = created.id;
  }

  const details = { entity_id: entityId, ...parsed.guide };
  if (parsed.entity_type === "activity") {
    await upsertKbActivityDetails(details);
  } else {
    await upsertKbRestaurantDetails(details);
  }
  return entityId;
}

/** Apply Experiences plan rows (Cities must already exist). */
export async function applyExperiencesImport(
  plan: ExperiencesImportPlan,
): Promise<{
  counts: ImportPlanCounts;
  issues: ImportRowIssue[];
  rows: ExperiencesImportPlanRow[];
}> {
  if (plan.skipped) {
    return { counts: emptyCounts(), issues: [], rows: [] };
  }

  const applied = emptyCounts();
  const issues: ImportRowIssue[] = [...plan.issues];
  const resultRows: ExperiencesImportPlanRow[] = [];
  const regionCache = new Map<string, string | null>();

  for (const row of plan.rows) {
    if (row.action === "skip") {
      bump(applied, "skip");
      resultRows.push(row);
      continue;
    }
    if (
      row.action === "fail" ||
      !row.parsed ||
      !row.country_id ||
      !row.city_id
    ) {
      bump(applied, "fail");
      resultRows.push(row);
      continue;
    }

    try {
      const entityId = await applyOneExperience(
        row,
        row.parsed,
        row.country_id,
        row.city_id,
        regionCache,
      );
      bump(applied, row.action);
      resultRows.push({ ...row, entity_id: entityId });
    } catch (cause) {
      bump(applied, "fail");
      const message =
        cause instanceof AppError
          ? cause.userMessage
          : messages.error.applyFailed;
      issues.push(
        issue(row.sheet_row, "apply_failed", message, "error", row.external_key),
      );
      resultRows.push({ ...row, action: "fail", message });
    }
  }

  return { counts: applied, issues, rows: resultRows };
}
