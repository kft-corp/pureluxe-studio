/** Data sync / workbook import copy (Atlas + Rates). */
export const importMessages = {
  success: {
    uploaded: "Uploaded.",
    dryRunReady: "Preview ready.",
    applyComplete: "Applied.",
    batchLoaded: "Batch loaded.",
    batchesListed: "Batches loaded.",
  },
  ui: {
    downloadAtlas: "Download Atlas hotels.xlsx",
    downloadRates: "Download Rates.xlsx",
    downloadClients: "Download Clients.xlsx",
    templatesHelp:
      "Use our Excel templates if you don’t already have a workbook.",
    tabFamilies: "Families",
    tabClients: "Clients",
    chooseFile: "Choose file",
    runDryRun: "Preview",
    applyImport: "Apply",
    applyHelp:
      "Writes these changes to the database. You can re-import later to update.",
    applyBlockedHelp: "Fix every Fail row in the sheet, then Preview again.",
    openBatch: "Open",
    backToImports: "Data sync",
    uploadTitle: "Sync",
    dryRunTitle: "Preview",
    dryRunSummaryTitle: "What will change",
    appliedSummaryTitle: "What changed",
    dryRunByTabTitle: "By tab",
    colActions: "Issues",
    viewTabErrors: "View errors",
    hideTabErrors: "Hide errors",
    viewTabWarnings: "View warnings",
    hideTabWarnings: "Hide warnings",
    viewTabIssues: "View issues",
    hideTabIssues: "Hide issues",
    tabIssuesEmpty: "No issue details for this tab.",
    dryRunIssuesHint:
      "Open View errors on a tab to see what to fix, then Preview again.",
    appliedIssuesHint: "Open a tab’s issues for details (CSV has the full sample).",
    dryRunIssuesTruncated: "Showing a sample — download the CSV for the full list.",
    otherIssuesTitle: "Other issues",
    verdictReady: "Ready to apply",
    verdictReadyDetail:
      "No blocking errors. Review the counts below, then Apply when you’re sure.",
    verdictReadyWithWarnings: "Ready to apply — with warnings",
    verdictReadyWithWarningsDetail:
      "Some rows have warnings. You can still Apply; use View warnings on a tab to review.",
    replaceWarningTitle: "Important: some data will be replaced",
    replaceWarningIntro:
      "These are not soft notes — Apply will overwrite existing child data for the hotels/contracts listed. Review before you continue:",
    verdictBlocked: "Fix errors before applying",
    verdictBlockedDetail:
      "Failed rows will not be written. Use View errors on each tab, fix the sheet, then Preview again.",
    verdictEmpty: "Nothing to apply",
    verdictEmptyDetail:
      "No creates or updates were found. Check that tabs have data rows.",
    verdictApplied: "Applied",
    verdictAppliedDetail:
      "These counts were written to the database.",
    verdictAppliedWithWarnings: "Applied — with warnings",
    verdictAppliedWithWarningsDetail:
      "Sync finished. Use View warnings on a tab for rows that need a closer look.",
    verdictAppliedWithFails: "Applied with failures",
    verdictAppliedWithFailsDetail:
      "Some rows failed and were skipped. Use View errors on each tab.",
    verdictAppliedEmpty: "Nothing was written",
    verdictAppliedEmptyDetail:
      "This sync had no creates or updates.",
    historyTitle: "Recent",
    historyEmpty: "No syncs yet.",
    batchDetailTitle: "Batch",
    countsCreate: "Create",
    countsUpdate: "Update",
    countsSkip: "Skip",
    countsFail: "Fail",
    countsCreateHelp: "New rows",
    countsUpdateHelp: "Existing rows that will change",
    countsUpdateHelpApplied: "Existing rows that changed",
    countsSkipHelp: "Unchanged or left blank",
    countsFailHelp: "Need a fix in the sheet",
    countsFailHelpApplied: "Skipped due to errors",
    issuesTitle: "Issues",
    noIssues: "No issues.",
    issueLevelWarn: "Warning",
    issueLevelError: "Error",
    issueLevelNote: "Note",
    issueRowPrefix: "Row",
    issueKeyPrefix: "Key",
    issueColumnPrefix: "Column",
    viewTabNotes: "View notes",
    hideTabNotes: "Hide notes",
    downloadIssuesCsv: "Download issues CSV",
    noIssuesToDownload: "No issues to download.",
    noFileSelected: "No file selected",
    applying: "Applying changes — inserting data, please wait…",
    applyingHint:
      "Still applying. Large workbooks can take a minute — leave this page open.",
    dryRunning: "Building preview — please wait…",
    dryRunningHint:
      "Still previewing. Checking every tab against the database — leave this page open.",
    uploading: "Uploading workbook…",
    uploadingHint: "Upload in progress…",
    statusPending: "Pending",
    statusDryRun: "Preview",
    statusApplied: "Applied",
    colFile: "File",
    colStatus: "Status",
    colCounts: "Counts",
    colWhen: "When",
    metaTab: "Tab",
    metaStarted: "Started",
    metaFinished: "Finished",
    tabHotels: "Hotels",
    tabRooms: "Rooms",
    tabContacts: "Contacts",
    tabMedia: "Media",
    tabStayInfo: "Stay info",
    tabConsortia: "Consortia",
    tabPartnerPerks: "Partner perks",
    tabAmenities: "Amenities",
    tabNearbyPois: "Nearby POIs",
    tabPropertyReports: "Property reports",
    tabFeedback: "Feedback",
    tabCities: "Cities",
    tabAirports: "Airports",
    tabCountryFacts: "Country facts",
    tabSeasonWindows: "Season windows",
    tabVisaRules: "Visa rules",
    tabDestinationFacts: "Destination facts",
    tabAudienceNotes: "Audience notes",
    tabItineraries: "Itineraries",
    tabExperiences: "Experiences",
    tabContracts: "Contracts",
    tabRates: "Rates",
    tabExtras: "Extras & terms",
    tabRatePerks: "Rate perks",
    tabSupplierCodes: "Supplier codes",
    tabSkipped: "Skipped (empty)",
  },
  warn: {
    softLimitExceeded:
      "This file has more rows than usual. Double-check the Preview counts before Apply.",
    hardWarnExceeded:
      "This file is very large. Prefer splitting into smaller workbooks if Preview is slow.",
    regionUnknown: "region is blank — we will store it as Unknown. Fill region if you can.",
    destinationProfileUnmatched:
      "Optional note only: no destination profile matched this city_name yet. The city still imports normally — you can ignore this.",
    luxuryBandLegacy:
      "Old luxury_band value remapped to Tier 1 / Tier 2 / Tier 3. Prefer those values next time.",
    contactRowSparse:
      "This contact row was skipped. Fill at least one of: contact_name, email, phone, or mobile.",
    contactsReplaceByHotel:
      "Replace warning: Apply will remove existing contacts for this hotel and keep only the Contacts rows in this sheet. Include every contact you still want.",
    mediaRoomUnmatched:
      "room_name does not match a Rooms row for this hotel. Fix room_name to link the photo, or leave blank.",
    ratesRoomUnmatched:
      "Optional note only: room_category does not match Rooms.room_name exactly. Rate still imports without a room link — fix spelling to link.",
    ratesThinPropertyCreated:
      "Optional note only: no property exists yet for this property_external_key. Apply will create a thin property shell.",
    citiesAirportUnresolved:
      "preferred_airport_iata did not match Airports.iata_code. Fix the code, or add the airport first.",
    airportsCityUnmatched:
      "city_name did not match a Cities row for this country. Airport still imports without a city link.",
    seasonKeySlugified:
      "season_key was blank — we built one from label. Prefer setting season_key yourself next time.",
    advisorTakeSkipped:
      "Optional note only: advisor_take was skipped because no signed-in author was available. All other columns on this row still import.",
    propertyReportAuthorUnresolved:
      "Optional note only: author was not a valid internal team member id. On Apply we will use the signed-in admin instead.",
    propertyReportTravelDateIgnored:
      "Optional note only: travel_date is not stored on Property_Reports (use Feedback for visit dates). The report still imports.",
    propertyReportVisibilityBlankPreserved:
      "Optional note only: visibility was blank — existing report status was kept (blank does not downgrade published to draft).",
    propertyReportVisibilityCollapsed:
      "Optional note only: studio and client_safe both map to published on Property_Reports.",
    ratesPerkRoomUnmatched:
      "Optional note only: room_category did not match a rate on this contract. Perk still imports — fix the name, or leave blank for all rooms.",
    partnerPerkClubUnmatched:
      "club_key did not match Consortia for this hotel. Perk still imports hotel-wide — fix club_key if needed.",
    extrasTermsReplace:
      "Replace warning: Apply merges Extras rule rows by category (only categories in this sheet are replaced; other policy categories stay). Benefit types listed in the sheet replace matching types; other benefit types stay. Addon and offer rows upsert normally.",
    benefitIncludedBlank:
      "included is blank, so this benefit is stored as not included with the room. Set included to true only when the extra comes with the stay.",
    rateAddonRenameOrphan:
      "Optional note only: same addon_type already exists with a different name. This creates a new addon and leaves the old one. To update, keep the same name; to retire the old row, set its active=false (or archive in Studio).",
    rateOfferRenameOrphan:
      "Optional note only: same offer_type already exists with a different name. This creates a new offer and leaves the old one. To update, keep the same name; to retire the old row, set its active=false (or archive in Studio).",
    ratePerkLabelOrphan:
      "Optional note only: same perk_key already exists with a different label. This creates a new perk and leaves the old label. To update, keep the same label; to retire the old row, set its active=false (or archive in Studio).",
    roomRenameOrphan:
      "Optional note only: this room_name is new for the hotel — other room names stay. To update a room, keep the exact same room_name. True rename: add the new name, then set the old Rooms row active=false (or archive in Studio).",
    partnerPerkLabelOrphan:
      "Optional note only: same perk_key already exists with a different label. This creates a new perk and leaves the old label. To update, keep the same label; to retire the old row, set its active=false (or archive in Studio).",
    nearbyPoiRenameOrphan:
      "Optional note only: another POI of this type already exists under a different name. This creates a second POI. To update, keep the same name; to retire the old row, set its active=false (or archive in Studio).",
    amenityCatalogOverwriteSkipped:
      "Optional note only: amenity_key already exists in the shared catalog. Excel label/category were not applied so one hotel cannot rewrite the master list.",
    consortiaActiveFalseDeletes:
      "Optional note only: active=false removes this Consortia link on Apply (hard delete). Preview still shows update for an existing club_key.",
    kbVerifiedGated:
      "Optional note only: Excel cannot set kb_verified. Import uses kb_scraped on create and leaves the existing tier unchanged on update.",
    clientReadyGated:
      "Optional note only: Excel cannot set client_ready=true. Import keeps false on create and leaves the existing flag unchanged on update.",
    mediaRoomBlankPreserved:
      "Optional note only: blank room_name keeps the existing room link (blanks do not clear). Fill room_name only when linking or changing the room.",
    presentOnlyBlanks:
      "Optional note only: blank Excel cells do not clear values already in the database. To change a field, fill it; to keep it, leave blank.",
    ratesForbiddenJoinIgnored:
      "Optional note only: join columns like atlas_external_key, property_name, contract_valid_from, or room_external_key are ignored. Use property_external_key, contract_external_key, and room_category only.",
  },
  error: {
    workbookInvalid: "That workbook could not be read. Upload a valid .xlsx file.",
    hotelsTabMissing: "The Hotels tab is missing or has no header row.",
    hotelsHeadersMissing:
      "Hotels is missing required columns: external_key, country_code, city_name, hotel_name.",
    roomsHeadersMissing:
      "Rooms is missing required columns: external_key, room_name.",
    contactsHeadersMissing:
      "Contacts is missing required columns: external_key.",
    mediaHeadersMissing:
      "Media is missing required columns: external_key, kind, url.",
    stayInfoHeadersMissing:
      "Stay_Info is missing required column: external_key.",
    partnerPerksHeadersMissing:
      "Partner_Perks is missing required columns: external_key, perk_key, label.",
    amenitiesHeadersMissing:
      "Amenities is missing required columns: external_key, amenity_key.",
    consortiaHeadersMissing:
      "Consortia is missing required columns: external_key, club_key, club_name.",
    nearbyPoisHeadersMissing:
      "Nearby_POIs is missing required columns: external_key, name, poi_type.",
    feedbackHeadersMissing:
      "Feedback is missing required columns: external_key, rating.",
    propertyReportsHeadersMissing:
      "Property_Reports is missing required columns: external_key, body.",
    partnerPerksRowRequiredMissing:
      "Missing required cells. Fill external_key, perk_key, and label on this row.",
    amenitiesRowRequiredMissing:
      "Missing required cells. Fill external_key and amenity_key on this row.",
    consortiaRowRequiredMissing:
      "Missing required cells. Fill external_key, club_key, and club_name on this row.",
    nearbyPoisRowRequiredMissing:
      "Missing required cells. Fill external_key, name, and poi_type on this row.",
    feedbackRowRequiredMissing:
      "Missing required cells. Fill external_key and rating (1–5) on this row.",
    propertyReportsRowRequiredMissing:
      "Missing required cells. Fill external_key and body on this row.",
    duplicatePartnerPerk:
      "Duplicate perk for this hotel. Remove or change perk_key / label so each pair is unique.",
    duplicateAmenity:
      "Duplicate amenity_key for this hotel. Keep only one row per amenity_key.",
    duplicateConsortia:
      "Duplicate club_key for this hotel. Keep only one Consortia row per club_key.",
    duplicateNearbyPoi:
      "Duplicate POI for this hotel. Change name or poi_type so each pair is unique.",
    duplicatePropertyReport:
      "Duplicate title for this hotel. Change title or remove the earlier row.",
    invalidPoiType:
      "Invalid poi_type. Use one of: airport, beach, landmark, restaurant, other.",
    invalidVisibility:
      "Invalid visibility. Use one of: staff, studio, client_safe.",
    invalidAmenityKey:
      "Invalid amenity_key. Use lowercase letters/digits/underscores, starting with a letter (e.g. private_pool).",
    invalidRating: "Invalid rating. Enter a whole number from 1 to 5.",
    invalidScore: "Invalid score_* value. Enter a number from 1 to 5 (or leave blank).",
    atlasWorkbookEmpty:
      "No Atlas rows to sync. Fill at least one data tab in PureLuxe_Atlas_KB.xlsx.",
    ratesWorkbookEmpty:
      "No Rates rows to sync. Fill Contracts, Rates, Extras_And_Terms, Rate_Perks, or Supplier_Codes.",
    citiesHeadersMissing:
      "Cities is missing required columns: country_code, city_name.",
    airportsHeadersMissing:
      "Airports is missing required columns: iata_code, name.",
    countryFactsHeadersMissing:
      "Country_Facts is missing required column: country_code.",
    seasonWindowsHeadersMissing:
      "Season_Windows is missing required columns: country_code, label.",
    visaRulesHeadersMissing:
      "Visa_Rules is missing required columns: country_code, passport_country_code, summary.",
    destinationFactsHeadersMissing:
      "Destination_Facts is missing required columns: country_code, city_name.",
    audienceNotesHeadersMissing:
      "Audience_Notes is missing required columns: country_code, city_name, trip_style, note.",
    itinerariesHeadersMissing:
      "Itineraries is missing required columns: country_code, title.",
    experiencesHeadersMissing:
      "Experiences is missing required columns: country_code, city_name, name, entity_type.",
    citiesRowRequiredMissing:
      "Missing required cells. Fill country_code and city_name on this row.",
    airportsRowRequiredMissing:
      "Missing required cells. Fill iata_code and name on this row.",
    countryFactsRowRequiredMissing:
      "Missing required cell. Fill country_code on this row.",
    seasonWindowsRowRequiredMissing:
      "Missing required cells. Fill country_code and label on this row.",
    visaRulesRowRequiredMissing:
      "Missing required cells. Fill country_code, passport_country_code, and summary.",
    destinationFactsRowRequiredMissing:
      "Missing required cells. Fill country_code and city_name on this row.",
    audienceNotesRowRequiredMissing:
      "Missing required cells. Fill country_code, city_name, trip_style, and note.",
    itinerariesRowRequiredMissing:
      "Missing required cells. Fill country_code and title on this row.",
    experiencesRowRequiredMissing:
      "Missing required cells. Fill country_code, city_name, name, and entity_type.",
    parentCityMissing:
      "No Cities row matches this country_code + city_name. Import Cities first, or fix the spelling/code.",
    parentCountryMissing:
      "No country matches this country_code. Fix the ISO-2 code, or import Hotels/Cities first.",
    invalidIataCode: "Invalid iata_code. Use exactly 3 letters (e.g. DXB, BKK).",
    invalidSearchUom: "Invalid default_search_uom. Use MI or KM.",
    invalidTripStyle:
      "Invalid trip_style. Use one of: honeymoon, family, business, solo, group.",
    invalidEntityType:
      "Invalid entity_type. Use activity or restaurant.",
    invalidDemandLevel:
      "Invalid demand_level. Use one of: peak, shoulder, value, avoid.",
    invalidVisaEntryType:
      "Invalid entry_type. Use one of: visa_free, e_visa, visa_on_arrival, embassy.",
    invalidMonthRange:
      "Invalid month_from / month_to. Use whole numbers from 1 to 12.",
    invalidDayRange:
      "Invalid day_from / day_to. Use whole numbers from 1 to 31.",
    latLngPairRequired:
      "latitude and longitude must both be filled, or both left blank.",
    duplicateIataCode:
      "Duplicate iata_code in this sheet. Keep only one row per airport code.",
    duplicateCityRow:
      "Duplicate city in this sheet. Keep only one row per country_code + city_name.",
    duplicateCountryFacts:
      "Duplicate country_code in this sheet. Keep only one Country_Facts row per country.",
    duplicateDestinationFacts:
      "Duplicate destination in this sheet. Keep only one row per country_code + city_name.",
    duplicateSeasonWindow:
      "Duplicate season for this country in the sheet. Change season_key/label or remove the earlier row.",
    duplicateVisaRule:
      "Duplicate visa rule for this passport + destination. Keep one row per pair.",
    duplicateAudienceNote:
      "Duplicate trip_style for this city. Keep one Audience_Notes row per trip_style.",
    duplicateItineraryTitle:
      "Duplicate title for this country. Change title or remove the earlier row.",
    duplicateExperience:
      "Duplicate experience for this city. Change name or entity_type so each pair is unique.",
    experienceRenameAmbiguous:
      "Ambiguous experience rename. Keep the same name to update, or use a unique name to create.",
    contractsHeadersMissing:
      "Contracts is missing required columns: property_external_key, contract_external_key, contract_name, valid_from, valid_to.",
    ratesHeadersMissing:
      "Rates is missing required columns: property_external_key, contract_external_key, room_category, season_code, valid_from, valid_to, cost_amount.",
    extrasHeadersMissing:
      "Extras_And_Terms is missing required columns: property_external_key, contract_external_key, row_kind.",
    ratePerksHeadersMissing:
      "Rate_Perks is missing required columns: property_external_key, perk_key, label.",
    supplierCodesHeadersMissing:
      "Supplier_Codes is missing required columns: property_external_key, supplier_key, supplier_property_code.",
    contractsRowRequiredMissing:
      "Missing required cells. Fill property_external_key, contract_external_key, contract_name, valid_from, and valid_to.",
    ratesRowRequiredMissing:
      "Missing required cells. Fill property_external_key, contract_external_key, room_category, season_code, valid_from, valid_to, and cost_amount.",
    extrasRowRequiredMissing:
      "Missing required cells. Fill property_external_key, contract_external_key, and row_kind.",
    ratePerksRowRequiredMissing:
      "Missing required cells. Fill property_external_key, perk_key, and label.",
    supplierCodesRowRequiredMissing:
      "Missing required cells. Fill property_external_key, supplier_key, and supplier_property_code.",
    rowRequiredMissing:
      "Missing required cells. Fill external_key, country_code, city_name, and hotel_name.",
    roomsRowRequiredMissing:
      "Missing required cells. Fill external_key and room_name on this row.",
    mediaRowRequiredMissing:
      "Missing required cells. Fill external_key, kind, and url on this row.",
    stayInfoRowRequiredMissing:
      "Missing required cell. Fill external_key on this Stay_Info row.",
    parentHotelMissing:
      "No hotel matches this external_key in the database or Hotels tab. Add the hotel to Hotels (same key), or fix the key.",
    parentPropertyMissing:
      "No property matches this property_external_key. Import Contracts (or Atlas Hotels) first, or fix the key.",
    parentContractMissing:
      "No contract matches this contract_external_key. Import Contracts first, or fix the key.",
    duplicateRoomName:
      "Duplicate room_name for this hotel. Keep one Rooms row per room_name.",
    duplicateMediaUrl:
      "Duplicate media url for this hotel. Remove the duplicate or change the url.",
    duplicateStayInfoHotel:
      "This hotel already has a Stay_Info row earlier in the sheet. Keep only one.",
    duplicateRateRow:
      "Duplicate rate in this sheet for the same contract, room, season, dates, and rate_basis. Keep one row (price updates in place).",
    duplicateExtrasAddon:
      "Duplicate addon in this sheet for the same contract, name, type, and valid_from. Keep one row.",
    duplicateExtrasOffer:
      "Duplicate offer in this sheet for the same contract, name, type, and valid_from. Keep one row.",
    duplicateRatePerk:
      "Duplicate Rate_Perks row for this property, perk_key, and label. Keep one row.",
    duplicateContractExternalKey:
      "Duplicate contract_external_key in this sheet. Each contract key must be unique.",
    duplicateSupplierCode:
      "Duplicate supplier_key for this property. Keep one Supplier_Codes row per supplier.",
    invalidMediaKind:
      "Invalid kind. Use one of: hero, gallery, room, dining, spa.",
    invalidRowKind:
      "Invalid row_kind. Use one of: addon, offer, rule, benefit.",
    invalidSeasonCode:
      "Invalid season_code. Use one of: peak, high, low, shoulder, other.",
    invalidContractType:
      "Invalid contract_type. Use one of: wholesale, package, tactical.",
    invalidSupplierKey:
      "Invalid supplier_key. Use sabre or hotelbeds.",
    invalidPerkKey:
      "Invalid perk_key. Use one of: breakfast, upgrade, resort_credit, early_check_in, late_checkout, other.",
    invalidRateBasis:
      "Invalid rate_basis. Use nightly or package.",
    invalidCostUnit:
      "Invalid cost_unit. Use one of: per_night, per_stay, per_person, package.",
    packageNightsRequired:
      "package_nights is required when rate_basis is package. Enter the number of nights.",
    invalidRuleCategory:
      "Invalid category. Use one of: stay, payment, cancellation, transfer, legal.",
    invalidAddonUnit:
      "Invalid unit. Use one of: per_person, per_person_per_night, per_night, per_villa_per_night, per_event, per_stay.",
    extrasKindFieldsMissing:
      "Missing columns for this row_kind. Addon needs addon_type, name, amount; offer needs offer_type, name; rule needs category, text; benefit needs benefit_text.",
    invalidAddonType:
      "Invalid addon_type. Use one of: transfer, green_tax, meal, beverage, festive, extra_adult, extra_child, other.",
    invalidOfferType:
      "Invalid offer_type. Use one of: percent_off_villa, free_board_upgrade, transfer_discount, family, bundle, other.",
    invalidDate:
      "Invalid date. Use YYYY-MM-DD (e.g. 2026-01-15).",
    invalidDateRange:
      "valid_from must be on or before valid_to.",
    roomRenameAmbiguous:
      "Ambiguous room rename. Keep the same room_name to update, or use a unique name carefully.",
    invalidCountryCode:
      "Invalid country_code. Use a 2-letter ISO code (e.g. JP, TH, ID).",
    invalidExternalKey:
      "Invalid external_key. Use a non-blank kebab-case id (e.g. pldemo-amara-uluwatu).",
    duplicateExternalKey:
      "Duplicate external_key in this sheet. Each hotel key must appear only once.",
    externalKeyNotHotel:
      "This external_key already exists on a non-hotel entity. Use a different hotel key.",
    duplicateContactEmail:
      "Duplicate email for this hotel in the Contacts sheet. Each email can appear once per hotel.",
    invalidWebsiteUrl:
      "Invalid website_url. It must start with http:// or https://.",
    invalidKbTier:
      "Invalid kb_tier. Use kb_verified or kb_scraped (do not use llm_general in Excel).",
    invalidContractStatus:
      "Invalid contract_status. Use contracted, not_yet_contracted, or unknown.",
    invalidLuxuryBand:
      "Invalid luxury_band. Use Tier 1, Tier 2, or Tier 3.",
    invalidGuideScore:
      "Invalid guide_score. Enter a number from 1 to 5.",
    invalidGuideScoreFactors:
      "Invalid guide_score_factors. Use JSON with factor keys and values 1–5.",
    invalidBoolean:
      "Invalid flag. Use true/false or yes/no.",
    invalidNumber:
      "Invalid number. Enter a numeric value (or leave blank if optional).",
    invalidEmail:
      "Invalid email. Use a normal address like name@example.com.",
    batchNotFound: "We couldn't find that import batch.",
    applyFailed: "Import apply failed. Fix row errors and try again.",
    dryRunFailed: "Dry-run failed. Check the workbook and try again.",
    fileRequired: "Choose an .xlsx workbook to upload.",
    fileTooLarge: "That file is too large. Keep workbooks under 20 MB.",
    fileTypeInvalid: "Upload a valid .xlsx workbook.",
    workbookFileMissing:
      "The workbook file for this batch is missing. Upload again.",
    uploadFailed: "We couldn't store that workbook. Try again.",
    templateNotFound: "That template file could not be found.",
    templateKindInvalid: "Choose the Atlas, Rates, or Clients template.",
    clientsWorkbookEmpty:
      "No Families or Clients rows to import. Add data, then try again.",
    clientsFamiliesSheetMissing:
      "This workbook needs a Families sheet with family_id and family_label.",
    clientsClientsSheetMissing:
      "This workbook needs a Clients sheet with client_id, family_name, and relationship_to_family.",
    clientsFamilyIdRequired: "Enter a family_id (e.g. KFTF000001).",
    clientsFamilyIdInvalid: "family_id must look like KFTF000001.",
    clientsFamilyLabelRequired: "Enter a family_label.",
    clientsFamilyCategoryInvalid:
      "family_category must be Regular, VIP, VVIP, Corporate, or Other.",
    clientsDuplicateFamilyId: "This family_id appears more than once in the sheet.",
    clientsOwnerEmailUnknown:
      "No Studio team member matches this relationship_owner_email.",
    clientsClientIdRequired: "Enter a client_id (e.g. KFTC000001).",
    clientsClientIdInvalid: "client_id must look like KFTC000001.",
    clientsDuplicateClientId: "This client_id appears more than once in the sheet.",
    clientsFamilyNameRequired: "Pick a family_name from the Families dropdown.",
    clientsFamilyNotFound:
      "No matching family. Add the household on Families first (or fix family_name).",
    clientsRelationshipRequired: "Pick relationship_to_family from the list.",
    clientsRelationshipInvalid: "relationship_to_family is not a Lists value.",
    clientsNameRequired: "Enter first_name or last_name (or legal_name).",
    clientsContactRequired:
      "Add email or phone, or use a child relationship (Son/Daughter) for contact_optional.",
    clientsHeadMissing:
      "This household has no Head of Family on the Clients sheet.",
    clientsMultipleHeads:
      "Only one Head of Family is allowed per household.",
  },
} as const;
