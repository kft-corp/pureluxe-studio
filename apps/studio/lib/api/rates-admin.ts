import type {
  ListPropertiesDirectoryResult,
  PropertyCommercialBundle,
  PropertyContract,
  PropertyContractedRate,
  PropertyDirectoryRow,
  PropertySupplierCode,
} from "@pureluxe/db";
import type {
  ListRatesPropertiesQuery,
  UpdateContractBody,
  UpdateContractedRateBody,
  UpdatePropertyBody,
  UpsertSupplierCodeBody,
} from "@pureluxe/shared";

import { apiRoutes } from "@/lib/routes";

import { fetchApi } from "./client";

export type RatesDirectoryData = ListPropertiesDirectoryResult;
export type RatesPropertyCommercialData = PropertyCommercialBundle;
export type { PropertyDirectoryRow };

function propertiesListUrl(query: Partial<ListRatesPropertiesQuery>) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.active) params.set("active", query.active);
  if (query.preferred) params.set("preferred", query.preferred);
  if (query.has_contracts) params.set("has_contracts", query.has_contracts);
  if (query.has_supplier_code) {
    params.set("has_supplier_code", query.has_supplier_code);
  }
  if (query.limit != null) params.set("limit", String(query.limit));
  if (query.offset != null) params.set("offset", String(query.offset));
  const search = params.toString();
  return search
    ? `${apiRoutes.rates.properties}?${search}`
    : apiRoutes.rates.properties;
}

function jsonInit(method: "PATCH" | "PUT", payload: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
}

export async function listRatesProperties(
  query: Partial<ListRatesPropertiesQuery> = {},
) {
  const body = await fetchApi<RatesDirectoryData>(propertiesListUrl(query), {
    method: "GET",
    cache: "no-store",
  });
  return body.data;
}

export async function getRatesProperty(propertyId: string) {
  const body = await fetchApi<RatesPropertyCommercialData>(
    apiRoutes.rates.property(propertyId),
    { method: "GET", cache: "no-store" },
  );
  return body.data;
}

export async function patchRatesProperty(
  propertyId: string,
  patch: UpdatePropertyBody,
) {
  const body = await fetchApi<RatesPropertyCommercialData>(
    apiRoutes.rates.property(propertyId),
    jsonInit("PATCH", patch),
  );
  return body.data;
}

export async function patchRatesContract(
  contractId: string,
  patch: UpdateContractBody,
) {
  const body = await fetchApi<PropertyContract>(
    apiRoutes.rates.contract(contractId),
    jsonInit("PATCH", patch),
  );
  return body.data;
}

export async function patchRatesContractedRate(
  rateId: string,
  patch: UpdateContractedRateBody,
) {
  const body = await fetchApi<PropertyContractedRate>(
    apiRoutes.rates.contractedRate(rateId),
    jsonInit("PATCH", patch),
  );
  return body.data;
}

export async function putRatesSupplierCode(
  propertyId: string,
  payload: UpsertSupplierCodeBody,
) {
  const body = await fetchApi<PropertySupplierCode>(
    apiRoutes.rates.supplierCodes(propertyId),
    jsonInit("PUT", payload),
  );
  return body.data;
}
