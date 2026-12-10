/**
 * Atlas KB DB queries.
 *
 * Naming:
 *   find*   — one row or null
 *   list*   — many rows
 *   load*   — bundled parallel read for resolve / detail APIs
 *   search* — keyword / typeahead
 *   insert* / update* / upsert* / verify* / replace* / apply* — writes
 *
 * Files:
 *   places.ts         — regions, countries, cities, facts, visa
 *   entities.ts       — kb_entities (resolve + typeahead + identity)
 *   entity-details.ts — hotel/restaurant/activity/vendor children
 *   hotel-extras.ts   — perks / amenities / consortia / POIs / feedback / reports (import)
 *   entity-bundle.ts  — GET entity parallel load (studio vs client staff)
 *   facts.ts          — approved facts + R1 search
 *   itineraries.ts    — templates (not live trips)
 *   sources.ts        — Sources Tracker
 *   staff.ts          — internal notes + customer feedback (studio only)
 *   scrape.ts         — scrape jobs / runs
 *   trip-selection.ts — kb_selection_status + draft candidate replace
 *
 * Product rules (cap, studio vs guest, invent-nothing) live in @pureluxe/kb.
 */
export {
  countActiveKbEntitiesByTypeForCity,
  findActiveKbAirportById,
  findActiveKbCitiesByName,
  findActiveKbCityByCountryAndName,
  findActiveKbCityById,
  findActiveKbCountryByCode,
  findActiveKbCountryById,
  findActiveKbDestinationAudienceNote,
  findActiveKbRegionById,
  findActiveKbRegionByName,
  findActiveKbVisaRule,
  findCurrencyForDestination,
  findKbCountryFacts,
  findKbCountrySeasonWindow,
  findKbDestinationFacts,
  findKbAirportByIata,
  insertKbCity,
  insertKbCountry,
  insertKbRegion,
  listActiveKbCitiesForCountry,
  listActiveKbCountries,
  listActiveKbCountrySeasonWindows,
  listActiveKbRegions,
  loadKbCityPlaceBundle,
  loadKbCountryPlaceBundle,
  updateKbCityGeo,
  upsertKbAirportByIata,
  upsertKbCityByCountryAndName,
  upsertKbCountryByCode,
  upsertKbCountryFacts,
  upsertKbCountrySeasonWindow,
  upsertKbDestinationAudienceNote,
  upsertKbDestinationFacts,
  upsertKbRegionByName,
  upsertKbVisaRule,
  type FindKbCountrySeasonWindowInput,
  type KbCityPlaceBundle,
  type KbCountryPlaceBundle,
  type UpdateKbCityGeoInput,
  type UpsertKbAirportInput,
  type UpsertKbCountryFactsInput,
  type UpsertKbCountrySeasonWindowInput,
  type UpsertKbDestinationAudienceNoteInput,
  type UpsertKbDestinationFactsInput,
  type UpsertKbVisaRuleInput,
} from "./places";
export {
  compareKbEntitiesForResolve,
  deactivateKbEntities,
  findActiveKbEntityByExternalId,
  findActiveKbEntityById,
  findActiveKbEntityByIdentity,
  findActiveKbEntityByPropertyId,
  findKbEntityByExternalKey,
  findKbEntityById,
  insertKbEntity,
  listActiveKbEntities,
  listExpiredLlmGeneralKbEntities,
  listKbHotelCandidatesForCity,
  updateKbEntity,
  verifyKbEntity,
  type InsertKbEntityInput,
  type ListKbEntitiesInput,
  type UpdateKbEntityInput,
} from "./entities";
export {
  findHotelDirectoryById,
  listHotelsDirectory,
  type HotelDirectoryRow,
  type ListHotelsDirectoryResult,
} from "./hotels-directory";
export {
  findKbHotelRoomCategoryByExternalKey,
  findKbHotelRoomCategoryByName,
  insertKbHotelRoomCategory,
  listKbHotelRoomCategories,
  updateKbHotelRoomCategory,
  type InsertKbHotelRoomCategoryInput,
  type UpdateKbHotelRoomCategoryInput,
} from "./rooms";
export {
  deactivateKbEntityContactsExcept,
  deactivateKbEntityContactsForEntity,
  insertKbEntityContact,
  listKbEntityContacts,
  type InsertKbEntityContactInput,
} from "./contacts";
export {
  findKbEntityMediaByUrl,
  insertKbEntityMedia,
  listKbEntityMedia,
  updateKbEntityMedia,
  type InsertKbEntityMediaInput,
  type UpdateKbEntityMediaInput,
} from "./media";
export {
  findKbHotelStayInfo,
  upsertKbHotelStayInfo,
  type UpsertKbHotelStayInfoInput,
} from "./stay-info";
export {
  deleteKbHotelConsortia,
  findKbAmenityCatalog,
  findKbEntityAmenityLink,
  findKbHotelConsortiaByClubKey,
  findNearbyPoiMatch,
  findPartnerPerkMatch,
  hasNearbyPoiOtherName,
  hasPartnerPerkOtherLabel,
  findPropertyReportByEntityAndTitle,
  upsertKbAmenityCatalog,
  upsertKbCustomerFeedbackImport,
  upsertKbEntityAmenity,
  upsertKbHotelConsortia,
  upsertKbHotelPartnerPerk,
  upsertKbNearbyPoi,
  upsertKbPropertyReport,
  type UpsertKbAmenityCatalogInput,
  type UpsertKbCustomerFeedbackImportInput,
  type UpsertKbHotelConsortiaInput,
  type UpsertKbHotelPartnerPerkInput,
  type UpsertKbNearbyPoiInput,
  type UpsertKbPropertyReportInput,
} from "./hotel-extras";
export {
  findKbActivityDetails,
  findKbHotelDetails,
  findKbRestaurantDetails,
  findKbVendorDetails,
  listActiveKbHotelRoomCategories,
  listKbHotelConsortia,
  loadKbHotelDetailBundle,
  upsertKbActivityDetails,
  upsertKbHotelDetails,
  upsertKbRestaurantDetails,
  type KbHotelDetailBundle,
  type UpsertKbActivityDetailsInput,
  type UpsertKbHotelDetailsInput,
  type UpsertKbRestaurantDetailsInput,
} from "./entity-details";
export {
  compareKbHotelSuggestHits,
  guideQualityScore,
  listKbHotelSuggestByPropertyIds,
  listKbHotelsForPlaceSuggest,
  matrixFitScore,
  searchKbHotelsByName,
  softChooseIfForParty,
  type HotelSuggestParty,
  type HotelSuggestRankContext,
  type KbHotelSuggestHit,
} from "./hotel-suggest";
export {
  listKbExperiencesForPlaceSuggest,
  type KbExperienceKind,
  type KbExperienceSuggestHit,
} from "./experience-suggest";
export {
  loadKbEntityDetailBundle,
  type KbEntityDetailBundle,
} from "./entity-bundle";
export {
  listApprovedKbFactsForEntity,
  listKbFactChunksForFact,
  searchApprovedKbFacts,
  searchKbContent,
  type SearchKbContentInput,
  type SearchKbContentResult,
  type SearchKbFactsInput,
} from "./facts";
export {
  findKbItineraryByCountryAndTitle,
  findKbItineraryById,
  findPreferredKbItineraryForCountry,
  listKbItineraries,
  listKbItineraryItems,
  loadKbItineraryBundle,
  upsertKbItinerary,
  type KbItineraryBundle,
  type ListKbItinerariesInput,
  type UpsertKbItineraryInput,
} from "./itineraries";
export {
  findKbSourceById,
  findKbSourceByName,
  insertKbSource,
  listKbSources,
  resolveOrCreateKbSourceByName,
  updateKbSource,
  type InsertKbSourceInput,
  type UpdateKbSourceInput,
} from "./sources";
export {
  insertKbCustomerFeedback,
  insertKbInternalNote,
  listKbCustomerFeedbackForEntity,
  listKbInternalNotesForEntity,
  markKbFeedbackUsedInAdvisorTake,
  type InsertKbCustomerFeedbackInput,
  type InsertKbInternalNoteInput,
} from "./staff";
export {
  findKbScrapeJobById,
  findKbScrapeJobBySourceId,
  finishKbScrapeRun,
  insertKbScrapeRun,
  listKbScrapeJobs,
  listKbScrapeRunsForJob,
  updateKbScrapeJobAfterRun,
  upsertKbScrapeJob,
  type InsertKbScrapeRunInput,
  type UpsertKbScrapeJobInput,
} from "./scrape";
export {
  applyKbResolveCandidatesForLeg,
  deleteTripLineItemsByIds,
  insertKbDraftCandidatesForLeg,
  listReplaceableKbDraftLineItems,
  replaceKbDraftCandidatesForLeg,
  updateTripLegKbSelectionStatus,
  type InsertKbDraftCandidateInput,
} from "./trip-selection";
