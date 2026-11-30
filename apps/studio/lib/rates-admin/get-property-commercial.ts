import {
  loadPropertyCommercialBundle,
  type PropertyCommercialBundle,
} from "@pureluxe/db";
import { AppError, ratesAdminMessages } from "@pureluxe/shared";

export type PropertyCommercial = PropertyCommercialBundle;

/** Load property commercial bundle or 404. */
export async function getPropertyCommercial(
  propertyId: string,
): Promise<PropertyCommercial> {
  const bundle = await loadPropertyCommercialBundle(propertyId);
  if (!bundle) {
    throw new AppError({
      userMessage: ratesAdminMessages.error.notFound,
      code: "rates_admin.property_not_found",
      status: 404,
    });
  }
  return bundle;
}
