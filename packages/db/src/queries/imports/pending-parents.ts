/**
 * Keys from parent-tab plans that will exist after Apply,
 * so sibling-tab dry-run does not false-fail on missing parents.
 */

type KeyedPlanRow = {
  action: string;
  external_key?: string | null;
};

type CityPlanRow = {
  action: string;
  parsed?: { country_code: string; city_name: string } | null;
};

type ContractsPlanRow = {
  action: string;
  parsed?: {
    contract_external_key: string;
    property_external_key: string;
  } | null;
};

/** Hotel external_keys that create/update on this workbook apply. */
export function pendingHotelKeysFromPlan(plan: {
  rows: KeyedPlanRow[];
}): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const row of plan.rows) {
    if (
      (row.action === "create" || row.action === "update") &&
      row.external_key
    ) {
      keys.add(row.external_key);
    }
  }
  return keys;
}

type RoomPlanRow = {
  action: string;
  external_key?: string | null;
  room_name?: string | null;
};

/** `hotelKey|roomNameLower` for Rooms create/update in this workbook. */
export function pendingRoomKeysFromPlan(plan: {
  rows: RoomPlanRow[];
}): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const row of plan.rows) {
    if (row.action !== "create" && row.action !== "update") continue;
    if (!row.external_key || !row.room_name) continue;
    keys.add(roomPendingKey(row.external_key, row.room_name));
  }
  return keys;
}

export function roomPendingKey(hotelKey: string, roomName: string): string {
  return `${hotelKey}|${roomName.trim().toLowerCase()}`;
}

/** Normalized "CC:city" keys for cities create/update in this workbook. */
export function pendingCityKeysFromPlan(plan: {
  rows: CityPlanRow[];
}): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const row of plan.rows) {
    if (row.action !== "create" && row.action !== "update") continue;
    const parsed = row.parsed;
    if (!parsed?.country_code || !parsed.city_name) continue;
    keys.add(cityPendingKey(parsed.country_code, parsed.city_name));
  }
  return keys;
}

export function cityPendingKey(countryCode: string, cityName: string): string {
  return `${countryCode.trim().toUpperCase()}:${cityName.trim().toLowerCase()}`;
}

/** Contract external_keys that create/update on this Rates workbook apply. */
export function pendingContractKeysFromPlan(plan: {
  rows: ContractsPlanRow[];
}): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const row of plan.rows) {
    if (row.action !== "create" && row.action !== "update") continue;
    const key = row.parsed?.contract_external_key;
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * Property external_keys that will exist after Contracts apply
 * (existing property or thin shell created with the contract).
 */
export function pendingPropertyKeysFromPlan(plan: {
  rows: ContractsPlanRow[];
}): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const row of plan.rows) {
    if (row.action !== "create" && row.action !== "update") continue;
    const key = row.parsed?.property_external_key;
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * contract_external_key → property_external_key from Contracts create/update rows.
 * Used to validate Rates/Extras property pairing when parents are pending.
 */
export function pendingContractPropertyMapFromPlan(plan: {
  rows: ContractsPlanRow[];
}): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const row of plan.rows) {
    if (row.action !== "create" && row.action !== "update") continue;
    const parsed = row.parsed;
    if (!parsed?.contract_external_key || !parsed.property_external_key) {
      continue;
    }
    map.set(parsed.contract_external_key, parsed.property_external_key);
  }
  return map;
}

export type PlanParentOpts = {
  pendingHotelKeys?: ReadonlySet<string>;
  pendingCityKeys?: ReadonlySet<string>;
  pendingRoomKeys?: ReadonlySet<string>;
};

export type RatesParentOpts = {
  pendingContractKeys?: ReadonlySet<string>;
  pendingPropertyKeys?: ReadonlySet<string>;
  pendingContractPropertyByKey?: ReadonlyMap<string, string>;
};
