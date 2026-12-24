import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors";
import type {
  PropertyContract,
  PropertyContractBenefit,
  PropertyContractedRate,
  PropertyContractOffer,
  PropertyContractOfferType,
  PropertyContractPayout,
  PropertyContractPolicies,
  PropertyContractType,
  PropertyRateAddon,
  PropertyRateAddonType,
  PropertyRateAddonUnit,
  PropertyRateBasis,
  PropertyRatePerk,
  PropertyRatePerkKey,
  PropertyRateSeasonCode,
  PropertySupplierCode,
} from "../../schema";

function presentOnlyPatch(
  rest: Record<string, unknown>,
  trimKeys: ReadonlySet<string> = new Set(["name"]),
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue;
    if (trimKeys.has(key) && typeof value === "string") {
      patch[key] = value.trim();
    } else {
      patch[key] = value;
    }
  }
  return patch;
}

/** Contract by frozen Excel contract_external_key (case-insensitive). */
export async function findContractByExternalKey(
  externalKey: string,
): Promise<PropertyContract | null> {
  const key = externalKey.trim().toLowerCase();
  if (!key) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contracts")
      .select("*")
      .eq("external_key", key)
      .limit(1)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContract | null;
}

/** Contract by id (Extras merge reads existing policies/benefits). */
export async function findContractById(
  contractId: string,
): Promise<PropertyContract | null> {
  const id = contractId.trim();
  if (!id) return null;

  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contracts")
      .select("*")
      .eq("id", id)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContract | null;
}

export type InsertPropertyContractInput = {
  property_id: string;
  name: string;
  external_key: string;
  valid_from: string;
  valid_to: string;
  contract_type?: PropertyContractType;
  market_codes?: string[];
  currency?: string;
  booking_code?: string | null;
  min_markup_percent?: number | null;
  commission_percent?: number | null;
  source_document_name?: string | null;
  taxes_included?: boolean;
  service_charge_pct?: number | null;
  tax_pct?: number | null;
  notes?: string | null;
  active?: boolean;
};

/** Insert offline contract header (Rates Contracts tab). */
export async function insertPropertyContract(
  input: InsertPropertyContractInput,
): Promise<PropertyContract> {
  const supabase = getServiceClient();
  const key = input.external_key.trim().toLowerCase();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contracts")
      .insert({
        property_id: input.property_id,
        name: input.name.trim(),
        external_key: key,
        valid_from: input.valid_from,
        valid_to: input.valid_to,
        contract_type: input.contract_type ?? "wholesale",
        market_codes: input.market_codes ?? [],
        currency: input.currency ?? "USD",
        booking_code: input.booking_code ?? null,
        min_markup_percent: input.min_markup_percent ?? null,
        commission_percent: input.commission_percent ?? null,
        source_document_name: input.source_document_name ?? null,
        taxes_included: input.taxes_included ?? false,
        service_charge_pct: input.service_charge_pct ?? null,
        tax_pct: input.tax_pct ?? null,
        notes: input.notes ?? null,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContract;
}

export type UpdatePropertyContractInput = {
  id: string;
  name?: string;
  contract_type?: PropertyContractType;
  market_codes?: string[];
  valid_from?: string | null;
  valid_to?: string | null;
  currency?: string;
  booking_code?: string | null;
  min_markup_percent?: number | null;
  commission_percent?: number | null;
  source_document_name?: string | null;
  policies?: PropertyContractPolicies;
  benefits?: PropertyContractBenefit[];
  payout?: PropertyContractPayout;
  taxes_included?: boolean;
  service_charge_pct?: number | null;
  tax_pct?: number | null;
  tax_on_service_charge?: boolean;
  notes?: string | null;
  active?: boolean;
};

/** Present-only patch on property_contracts (incl. policies / benefits). */
export async function updatePropertyContract(
  input: UpdatePropertyContractInput,
): Promise<PropertyContract | null> {
  const { id, ...rest } = input;
  const patch = presentOnlyPatch(rest as Record<string, unknown>);

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase.from("property_contracts").select("*").eq("id", id).maybeSingle(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as PropertyContract | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contracts")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContract | null;
}

export type FindContractedRateMatchInput = {
  contract_id: string;
  room_category: string;
  season_code: PropertyRateSeasonCode | null;
  valid_from: string;
  valid_to: string;
  rate_basis: PropertyRateBasis;
};

/**
 * Upsert match for Rates tab: contract + room + season + dates + basis.
 * cost_amount is updated in place — not part of identity (price edits must not duplicate).
 */
export async function findContractedRateMatch(
  input: FindContractedRateMatchInput,
): Promise<PropertyContractedRate | null> {
  const supabase = getServiceClient();

  let query = supabase
    .from("property_contracted_rates")
    .select("*")
    .eq("contract_id", input.contract_id)
    .eq("room_category", input.room_category)
    .eq("valid_from", input.valid_from)
    .eq("valid_to", input.valid_to)
    .eq("rate_basis", input.rate_basis);

  query =
    input.season_code == null
      ? query.is("season_code", null)
      : query.eq("season_code", input.season_code);

  const { data, error } = await runSupabaseQuery(() =>
    query.limit(1).maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractedRate | null;
}

/** Latest rate for property + exact room_category (optional contract scope). */
export async function findContractedRateByRoomCategory(input: {
  property_id: string;
  contract_id: string | null;
  room_category: string;
}): Promise<PropertyContractedRate | null> {
  const supabase = getServiceClient();

  let query = supabase
    .from("property_contracted_rates")
    .select("*")
    .eq("property_id", input.property_id)
    .eq("room_category", input.room_category);

  if (input.contract_id) {
    query = query.eq("contract_id", input.contract_id);
  }

  const { data, error } = await runSupabaseQuery(() =>
    query.order("valid_from", { ascending: false }).limit(1).maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractedRate | null;
}

export type InsertContractedRateInput = {
  property_id: string;
  contract_id: string;
  room_category: string;
  season_code?: PropertyRateSeasonCode | null;
  rate_basis?: PropertyRateBasis;
  valid_from: string;
  valid_to: string;
  currency?: string;
  cost_amount: number;
  cost_unit?: PropertyContractedRate["cost_unit"];
  package_nights?: number | null;
  extra_night_amount?: number | null;
  base_adults?: number;
  base_children?: number;
  max_adults?: number | null;
  max_children?: number | null;
  max_occupancy?: number | null;
  board?: string | null;
  includes_breakfast?: boolean;
  includes_lunch?: boolean;
  includes_dinner?: boolean;
  includes_transfer?: boolean;
  includes_green_tax?: boolean;
  min_nights?: number | null;
  units_count?: number | null;
  sort_order?: number;
  inclusions?: unknown[];
  notes?: string | null;
  room_category_external_key?: string | null;
  active?: boolean;
};

export async function insertContractedRate(
  input: InsertContractedRateInput,
): Promise<PropertyContractedRate> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contracted_rates")
      .insert({
        property_id: input.property_id,
        contract_id: input.contract_id,
        room_category: input.room_category,
        season_code: input.season_code ?? null,
        rate_basis: input.rate_basis ?? "nightly",
        valid_from: input.valid_from,
        valid_to: input.valid_to,
        currency: input.currency ?? "USD",
        cost_amount: input.cost_amount,
        cost_unit: input.cost_unit ?? "per_night",
        package_nights: input.package_nights ?? null,
        extra_night_amount: input.extra_night_amount ?? null,
        base_adults: input.base_adults ?? 2,
        base_children: input.base_children ?? 0,
        max_adults: input.max_adults ?? null,
        max_children: input.max_children ?? null,
        max_occupancy: input.max_occupancy ?? null,
        board: input.board ?? null,
        includes_breakfast: input.includes_breakfast ?? false,
        includes_lunch: input.includes_lunch ?? false,
        includes_dinner: input.includes_dinner ?? false,
        includes_transfer: input.includes_transfer ?? false,
        includes_green_tax: input.includes_green_tax ?? false,
        min_nights: input.min_nights ?? null,
        units_count: input.units_count ?? null,
        sort_order: input.sort_order ?? 0,
        inclusions: input.inclusions ?? [],
        notes: input.notes ?? null,
        room_category_external_key: input.room_category_external_key ?? null,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractedRate;
}

export type UpdateContractedRateInput = {
  id: string;
  room_category?: string;
  room_category_external_key?: string | null;
  season_code?: PropertyRateSeasonCode | null;
  rate_basis?: PropertyRateBasis;
  valid_from?: string | null;
  valid_to?: string | null;
  currency?: string;
  cost_amount?: number;
  cost_unit?: PropertyContractedRate["cost_unit"];
  package_nights?: number | null;
  extra_night_amount?: number | null;
  base_adults?: number;
  base_children?: number;
  max_adults?: number | null;
  max_children?: number | null;
  max_occupancy?: number | null;
  board?: string | null;
  includes_breakfast?: boolean;
  includes_lunch?: boolean;
  includes_dinner?: boolean;
  includes_transfer?: boolean;
  includes_green_tax?: boolean;
  min_nights?: number | null;
  units_count?: number | null;
  sort_order?: number;
  inclusions?: unknown[];
  notes?: string | null;
  active?: boolean;
};

export async function updateContractedRate(
  input: UpdateContractedRateInput,
): Promise<PropertyContractedRate | null> {
  const { id, ...rest } = input;
  const patch = presentOnlyPatch(rest as Record<string, unknown>, new Set());

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("property_contracted_rates")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as PropertyContractedRate | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contracted_rates")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractedRate | null;
}

export type FindRateAddonMatchInput = {
  contract_id: string;
  name: string;
  addon_type: PropertyRateAddonType;
  valid_from?: string | null;
};

function sameTrimmedText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Upsert match: (contract_id, name, addon_type, valid_from?). */
export async function findRateAddonMatch(
  input: FindRateAddonMatchInput,
): Promise<PropertyRateAddon | null> {
  const supabase = getServiceClient();

  let query = supabase
    .from("property_rate_addons")
    .select("*")
    .eq("contract_id", input.contract_id)
    .eq("name", input.name.trim())
    .eq("addon_type", input.addon_type);

  if (input.valid_from !== undefined) {
    query =
      input.valid_from == null
        ? query.is("valid_from", null)
        : query.eq("valid_from", input.valid_from);
  }

  const { data, error } = await runSupabaseQuery(() =>
    query.limit(1).maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyRateAddon | null;
}

/** True when contract already has this addon_type under a different name. */
export async function hasRateAddonOtherName(
  contractId: string,
  addonType: PropertyRateAddonType,
  name: string,
): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_rate_addons")
      .select("id, name")
      .eq("contract_id", contractId)
      .eq("addon_type", addonType),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return ((data ?? []) as Array<{ name: string }>).some(
    (row) => !sameTrimmedText(row.name, name),
  );
}

export type InsertRateAddonInput = {
  property_id: string;
  contract_id: string;
  addon_type: PropertyRateAddonType;
  name: string;
  amount: number;
  currency?: string;
  unit?: PropertyRateAddonUnit;
  age_from?: number | null;
  age_to?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  board_required?: string | null;
  mandatory?: boolean;
  applies_to_room_categories?: unknown[];
  notes?: string | null;
  active?: boolean;
};

export async function insertRateAddon(
  input: InsertRateAddonInput,
): Promise<PropertyRateAddon> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_rate_addons")
      .insert({
        property_id: input.property_id,
        contract_id: input.contract_id,
        addon_type: input.addon_type,
        name: input.name.trim(),
        amount: input.amount,
        currency: input.currency ?? "USD",
        unit: input.unit ?? "per_person",
        age_from: input.age_from ?? null,
        age_to: input.age_to ?? null,
        valid_from: input.valid_from ?? null,
        valid_to: input.valid_to ?? null,
        board_required: input.board_required ?? null,
        mandatory: input.mandatory ?? false,
        applies_to_room_categories: input.applies_to_room_categories ?? ["*"],
        notes: input.notes ?? null,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyRateAddon;
}

export type UpdateRateAddonInput = {
  id: string;
  addon_type?: PropertyRateAddonType;
  name?: string;
  amount?: number;
  currency?: string;
  unit?: PropertyRateAddonUnit;
  age_from?: number | null;
  age_to?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  board_required?: string | null;
  mandatory?: boolean;
  applies_to_room_categories?: unknown[];
  notes?: string | null;
  active?: boolean;
};

export async function updateRateAddon(
  input: UpdateRateAddonInput,
): Promise<PropertyRateAddon | null> {
  const { id, ...rest } = input;
  const patch = presentOnlyPatch(rest as Record<string, unknown>);

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("property_rate_addons")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as PropertyRateAddon | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_rate_addons")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyRateAddon | null;
}

export type FindContractOfferMatchInput = {
  contract_id: string;
  name: string;
  offer_type: PropertyContractOfferType;
  valid_from?: string | null;
};

/** Upsert match: (contract_id, name, offer_type, valid_from?). */
export async function findContractOfferMatch(
  input: FindContractOfferMatchInput,
): Promise<PropertyContractOffer | null> {
  const supabase = getServiceClient();

  let query = supabase
    .from("property_contract_offers")
    .select("*")
    .eq("contract_id", input.contract_id)
    .eq("name", input.name.trim())
    .eq("offer_type", input.offer_type);

  if (input.valid_from !== undefined) {
    query =
      input.valid_from == null
        ? query.is("valid_from", null)
        : query.eq("valid_from", input.valid_from);
  }

  const { data, error } = await runSupabaseQuery(() =>
    query.limit(1).maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractOffer | null;
}

/** True when contract already has this offer_type under a different name. */
export async function hasContractOfferOtherName(
  contractId: string,
  offerType: PropertyContractOfferType,
  name: string,
): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contract_offers")
      .select("id, name")
      .eq("contract_id", contractId)
      .eq("offer_type", offerType),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return ((data ?? []) as Array<{ name: string }>).some(
    (row) => !sameTrimmedText(row.name, name),
  );
}

export type InsertContractOfferInput = {
  property_id: string;
  contract_id: string;
  name: string;
  offer_type: PropertyContractOfferType;
  percent_off_villa?: number | null;
  free_board?: string | null;
  transfer_discount_percent?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  book_by?: string | null;
  book_ahead_days?: number | null;
  min_nights?: number | null;
  blackout_dates?: unknown[];
  excluded_room_categories?: unknown[];
  combinable_flags?: Record<string, unknown>;
  notes?: string | null;
  active?: boolean;
};

export async function insertContractOffer(
  input: InsertContractOfferInput,
): Promise<PropertyContractOffer> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contract_offers")
      .insert({
        property_id: input.property_id,
        contract_id: input.contract_id,
        name: input.name.trim(),
        offer_type: input.offer_type,
        percent_off_villa: input.percent_off_villa ?? null,
        free_board: input.free_board ?? null,
        transfer_discount_percent: input.transfer_discount_percent ?? null,
        valid_from: input.valid_from ?? null,
        valid_to: input.valid_to ?? null,
        book_by: input.book_by ?? null,
        book_ahead_days: input.book_ahead_days ?? null,
        min_nights: input.min_nights ?? null,
        blackout_dates: input.blackout_dates ?? [],
        excluded_room_categories: input.excluded_room_categories ?? [],
        combinable_flags: input.combinable_flags ?? {},
        notes: input.notes ?? null,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractOffer;
}

export type UpdateContractOfferInput = {
  id: string;
  name?: string;
  offer_type?: PropertyContractOfferType;
  percent_off_villa?: number | null;
  free_board?: string | null;
  transfer_discount_percent?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  book_by?: string | null;
  book_ahead_days?: number | null;
  min_nights?: number | null;
  blackout_dates?: unknown[];
  excluded_room_categories?: unknown[];
  combinable_flags?: Record<string, unknown>;
  notes?: string | null;
  active?: boolean;
};

export async function updateContractOffer(
  input: UpdateContractOfferInput,
): Promise<PropertyContractOffer | null> {
  const { id, ...rest } = input;
  const patch = presentOnlyPatch(rest as Record<string, unknown>);

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("property_contract_offers")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as PropertyContractOffer | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_contract_offers")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyContractOffer | null;
}

/** One supplier code row for property + supplier_key (any active flag). */
export async function findSupplierCode(
  propertyId: string,
  supplierKey: string,
): Promise<PropertySupplierCode | null> {
  const key = supplierKey.trim().toLowerCase();
  if (!key) return null;

  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .select("*")
      .eq("property_id", propertyId)
      .eq("supplier_key", key)
      .limit(1)
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertySupplierCode | null;
}

export type UpsertSupplierCodeInput = {
  property_id: string;
  supplier_key: string;
  supplier_property_code: string;
  meta?: Record<string, unknown>;
  active?: boolean;
};

/** Insert or update by unique (property_id, supplier_key). */
export async function upsertSupplierCode(
  input: UpsertSupplierCodeInput,
): Promise<PropertySupplierCode> {
  const supplier_key = input.supplier_key.trim().toLowerCase();
  const existing = await findSupplierCode(input.property_id, supplier_key);
  const supabase = getServiceClient();

  if (existing) {
    const patch: Record<string, unknown> = {
      supplier_property_code: input.supplier_property_code.trim(),
    };
    if (input.meta !== undefined) patch.meta = input.meta;
    if (input.active !== undefined) patch.active = input.active;

    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("property_supplier_codes")
        .update(patch)
        .eq("id", existing.id)
        .select("*")
        .single(),
    );

    if (error) {
      throw dbQueryError(error);
    }

    return data as PropertySupplierCode;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_supplier_codes")
      .insert({
        property_id: input.property_id,
        supplier_key,
        supplier_property_code: input.supplier_property_code.trim(),
        meta: input.meta ?? {},
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertySupplierCode;
}

export type FindRatePerkMatchInput = {
  property_id: string;
  perk_key: PropertyRatePerkKey;
  label: string;
  contract_id?: string | null;
  contracted_rate_id?: string | null;
};

/** Upsert match for Rate_Perks: property + perk_key + label + optional contract/rate. */
export async function findRatePerkMatch(
  input: FindRatePerkMatchInput,
): Promise<PropertyRatePerk | null> {
  const supabase = getServiceClient();

  let query = supabase
    .from("property_rate_perks")
    .select("*")
    .eq("property_id", input.property_id)
    .eq("perk_key", input.perk_key)
    .eq("label", input.label.trim());

  if (input.contract_id !== undefined) {
    query =
      input.contract_id == null
        ? query.is("contract_id", null)
        : query.eq("contract_id", input.contract_id);
  }

  if (input.contracted_rate_id !== undefined) {
    query =
      input.contracted_rate_id == null
        ? query.is("contracted_rate_id", null)
        : query.eq("contracted_rate_id", input.contracted_rate_id);
  }

  const { data, error } = await runSupabaseQuery(() =>
    query.limit(1).maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyRatePerk | null;
}

/** True when property already has this perk_key under a different label. */
export async function hasRatePerkOtherLabel(
  propertyId: string,
  perkKey: PropertyRatePerkKey,
  label: string,
): Promise<boolean> {
  const supabase = getServiceClient();
  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_rate_perks")
      .select("id, label")
      .eq("property_id", propertyId)
      .eq("perk_key", perkKey),
  );
  if (error) {
    throw dbQueryError(error);
  }
  return ((data ?? []) as Array<{ label: string }>).some(
    (row) => !sameTrimmedText(row.label, label),
  );
}

export type InsertRatePerkInput = {
  property_id: string;
  perk_key: PropertyRatePerkKey;
  label: string;
  contract_id?: string | null;
  contracted_rate_id?: string | null;
  applies_to_all_rates?: boolean;
  active?: boolean;
};

export async function insertRatePerk(
  input: InsertRatePerkInput,
): Promise<PropertyRatePerk> {
  const supabase = getServiceClient();

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_rate_perks")
      .insert({
        property_id: input.property_id,
        contract_id: input.contract_id ?? null,
        contracted_rate_id: input.contracted_rate_id ?? null,
        perk_key: input.perk_key,
        label: input.label.trim(),
        applies_to_all_rates: input.applies_to_all_rates ?? true,
        active: input.active ?? true,
      })
      .select("*")
      .single(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyRatePerk;
}

export type UpdateRatePerkInput = {
  id: string;
  perk_key?: PropertyRatePerkKey;
  label?: string;
  contract_id?: string | null;
  contracted_rate_id?: string | null;
  applies_to_all_rates?: boolean;
  active?: boolean;
};

export async function updateRatePerk(
  input: UpdateRatePerkInput,
): Promise<PropertyRatePerk | null> {
  const { id, ...rest } = input;
  const patch = presentOnlyPatch(rest as Record<string, unknown>, new Set(["label"]));

  const supabase = getServiceClient();

  if (Object.keys(patch).length === 0) {
    const { data, error } = await runSupabaseQuery(() =>
      supabase
        .from("property_rate_perks")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
    );
    if (error) {
      throw dbQueryError(error);
    }
    return data as PropertyRatePerk | null;
  }

  const { data, error } = await runSupabaseQuery(() =>
    supabase
      .from("property_rate_perks")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  );

  if (error) {
    throw dbQueryError(error);
  }

  return data as PropertyRatePerk | null;
}
