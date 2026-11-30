import {
  findPropertyByExternalKey,
  findPropertyById,
  insertProperty,
  updateKbEntity,
  updateProperty,
} from "@pureluxe/db";
import {
  AppError,
  hotelMessages,
  type LinkHotelPropertyBody,
} from "@pureluxe/shared";

import { getHotelProfile, type HotelProfile } from "./get-hotel";
import { requireHotel } from "./require-hotel";

export type LinkHotelPropertyResult = {
  profile: HotelProfile;
  created: boolean;
};

/** Create (or reuse by external_key) or link a Rates property for an Atlas hotel. */
export async function linkHotelProperty(
  hotelId: string,
  body: LinkHotelPropertyBody,
): Promise<LinkHotelPropertyResult> {
  const hotel = await requireHotel(hotelId);

  if (hotel.property_id) {
    throw new AppError({
      userMessage: hotelMessages.error.alreadyLinked,
      code: "hotel.already_linked",
      status: 409,
    });
  }

  const externalKey = hotel.external_key?.trim().toLowerCase() ?? "";
  if (!externalKey) {
    throw new AppError({
      userMessage: hotelMessages.error.missingExternalKey,
      code: "hotel.missing_external_key",
      status: 400,
    });
  }

  let propertyId: string;
  let created = false;

  if (body.action === "link") {
    const property = await findPropertyById(body.property_id);
    if (!property) {
      throw new AppError({
        userMessage: hotelMessages.error.propertyNotFound,
        code: "hotel.property_not_found",
        status: 404,
      });
    }
    if (!property.external_key) {
      await updateProperty({ id: property.id, external_key: externalKey });
    }
    propertyId = property.id;
  } else {
    const existing = await findPropertyByExternalKey(externalKey);
    if (existing) {
      propertyId = existing.id;
    } else {
      const property = await insertProperty({
        name: hotel.name,
        external_key: externalKey,
        brand: hotel.brand,
        city: hotel.city_name,
        country: hotel.country_name,
        preferred_partner: false,
        active: hotel.active,
      });
      propertyId = property.id;
      created = true;
    }
  }

  await updateKbEntity({ id: hotelId, property_id: propertyId });

  return { profile: await getHotelProfile(hotelId), created };
}
