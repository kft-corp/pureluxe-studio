/**
 * Atlas workbook orchestrator —
 * Hotels → Cities → Airports → (preferred airports) → Country_Facts → Season_Windows →
 * Visa_Rules → Destination_Facts → Audience_Notes → Rooms → Contacts → Media →
 * Stay_Info → Consortia → Partner_Perks → Amenities → Nearby_POIs → Property_Reports →
 * Feedback → Itineraries → Experiences (skip empty).
 */
import {
  AppError,
  messages,
  type AtlasImportPlanSummary,
  type AtlasImportTabName,
  type AtlasImportTabSummary,
  type ImportPlanCounts,
  type ImportRowAction,
  type ImportRowIssue,
} from "@pureluxe/shared";

import {
  applyAirportsImport,
  planAirportsImport,
  type AirportsImportPlan,
} from "./airports";
import {
  applyAmenitiesImport,
  planAmenitiesImport,
  type AmenitiesImportPlan,
} from "./amenities";
import {
  applyConsortiaImport,
  planConsortiaImport,
  type ConsortiaImportPlan,
} from "./consortia";
import {
  applyFeedbackImport,
  planFeedbackImport,
  type FeedbackImportPlan,
} from "./feedback";
import {
  applyNearbyPoisImport,
  planNearbyPoisImport,
  type NearbyPoisImportPlan,
} from "./nearby-pois";
import {
  applyPartnerPerksImport,
  planPartnerPerksImport,
  type PartnerPerksImportPlan,
} from "./partner-perks";
import {
  applyPropertyReportsImport,
  planPropertyReportsImport,
  type PropertyReportsImportPlan,
} from "./property-reports";
import {
  applyAudienceNotesImport,
  planAudienceNotesImport,
  type AudienceNotesImportPlan,
} from "./audience-notes";
import {
  applyAtlasItinerariesImport,
  planAtlasItinerariesImport,
  type AtlasItinerariesImportPlan,
} from "./atlas-itineraries";
import { createImportBatch, finishImportBatch } from "./batches";
import {
  applyCitiesImport,
  linkCitiesPreferredAirports,
  planCitiesImport,
  type CitiesImportPlan,
} from "./cities";
import { applyContactsImport, planContactsImport } from "./contacts";
import {
  applyCountryFactsImport,
  planCountryFactsImport,
  type CountryFactsImportPlan,
} from "./country-facts";
import {
  applyDestinationFactsImport,
  planDestinationFactsImport,
  type DestinationFactsImportPlan,
} from "./destination-facts";
import {
  applyExperiencesImport,
  planExperiencesImport,
  type ExperiencesImportPlan,
} from "./experiences";
import {
  applyHotelsImport,
  emptyHotelsImportPlan,
  planHotelsImport,
  type HotelsImportPlan,
} from "./hotels";
import { applyMediaImport, planMediaImport } from "./media";
import {
  findWorkbookSheet,
  parseWorkbookBuffer,
  type ParsedWorkbook,
} from "./parse-workbook";
import {
  pendingCityKeysFromPlan,
  pendingHotelKeysFromPlan,
  pendingRoomKeysFromPlan,
} from "./pending-parents";
import { applyRoomsImport, planRoomsImport } from "./rooms";
import {
  applySeasonWindowsImport,
  planSeasonWindowsImport,
  type SeasonWindowsImportPlan,
} from "./season-windows";
import { applyStayInfoImport, planStayInfoImport } from "./stay-info";
import {
  applyVisaRulesImport,
  planVisaRulesImport,
  type VisaRulesImportPlan,
} from "./visa-rules";

export type AtlasImportPlan = {
  workbook_kind: "atlas_kb";
  hotels: HotelsImportPlan;
  cities: CitiesImportPlan;
  airports: AirportsImportPlan;
  country_facts: CountryFactsImportPlan;
  season_windows: SeasonWindowsImportPlan;
  visa_rules: VisaRulesImportPlan;
  destination_facts: DestinationFactsImportPlan;
  audience_notes: AudienceNotesImportPlan;
  rooms: Awaited<ReturnType<typeof planRoomsImport>>;
  contacts: Awaited<ReturnType<typeof planContactsImport>>;
  media: Awaited<ReturnType<typeof planMediaImport>>;
  stay_info: Awaited<ReturnType<typeof planStayInfoImport>>;
  consortia: ConsortiaImportPlan;
  partner_perks: PartnerPerksImportPlan;
  amenities: AmenitiesImportPlan;
  nearby_pois: NearbyPoisImportPlan;
  property_reports: PropertyReportsImportPlan;
  feedback: FeedbackImportPlan;
  itineraries: AtlasItinerariesImportPlan;
  experiences: ExperiencesImportPlan;
};

type SummaryRow = {
  sheet_row: number;
  action: ImportRowAction;
  external_key: string | null;
  entity_id?: string | null;
  message?: string | null;
};

type SummaryPlan<R extends SummaryRow> = {
  counts: ImportPlanCounts;
  rows: R[];
  soft_limit_exceeded: boolean;
  hard_warn_exceeded: boolean;
  skipped: boolean;
};

function emptyCounts(): ImportPlanCounts {
  return { total: 0, create: 0, update: 0, skip: 0, fail: 0 };
}

function addCounts(a: ImportPlanCounts, b: ImportPlanCounts): ImportPlanCounts {
  return {
    total: a.total + b.total,
    create: a.create + b.create,
    update: a.update + b.update,
    skip: a.skip + b.skip,
    fail: a.fail + b.fail,
  };
}

function tabHasWork(counts: ImportPlanCounts): number {
  return counts.create + counts.update + counts.fail;
}

function tabSummary<R extends SummaryRow>(
  tab_name: AtlasImportTabName,
  plan: SummaryPlan<R>,
  label: (row: R) => string | null | undefined,
): AtlasImportTabSummary {
  return {
    tab_name,
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      sheet_row: r.sheet_row,
      action: r.action,
      external_key: r.external_key,
      label: label(r) ?? null,
      entity_id: r.entity_id,
      message: r.message,
    })),
    soft_limit_exceeded: plan.soft_limit_exceeded,
    hard_warn_exceeded: plan.hard_warn_exceeded,
    skipped: plan.skipped,
  };
}

function hotelsTabSummary(
  plan: HotelsImportPlan,
  skipped: boolean,
): AtlasImportTabSummary {
  return {
    tab_name: "Hotels",
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      sheet_row: r.sheet_row,
      action: r.action,
      external_key: r.external_key,
      label: r.hotel_name,
      entity_id: r.entity_id,
      message: r.message,
    })),
    soft_limit_exceeded: plan.soft_limit_exceeded,
    hard_warn_exceeded: plan.hard_warn_exceeded,
    skipped,
  };
}

function toAtlasSummary(plan: AtlasImportPlan): AtlasImportPlanSummary {
  const hotelsSkipped =
    plan.hotels.rows.length === 0 && plan.hotels.issues.length === 0;

  const tabs: AtlasImportTabSummary[] = [
    hotelsTabSummary(plan.hotels, hotelsSkipped),
    tabSummary("Cities", plan.cities, (r) => r.city_name),
    tabSummary("Airports", plan.airports, (r) => r.name),
    tabSummary(
      "Country_Facts",
      plan.country_facts,
      (r) => r.country_code ?? r.external_key,
    ),
    tabSummary("Season_Windows", plan.season_windows, (r) => r.label),
    tabSummary(
      "Visa_Rules",
      plan.visa_rules,
      (r) => r.label ?? r.parsed?.summary,
    ),
    tabSummary("Destination_Facts", plan.destination_facts, (r) => r.city_name),
    tabSummary("Audience_Notes", plan.audience_notes, (r) =>
      r.city_name && r.parsed?.trip_style
        ? `${r.city_name} · ${r.parsed.trip_style}`
        : r.city_name,
    ),
    tabSummary("Rooms", plan.rooms, (r) => r.room_name),
    tabSummary("Contacts", plan.contacts, (r) => r.contact_label),
    tabSummary("Media", plan.media, (r) => r.label),
    tabSummary("Stay_Info", plan.stay_info, (r) => r.label),
    tabSummary("Consortia", plan.consortia, (r) => r.label),
    tabSummary("Partner_Perks", plan.partner_perks, (r) => r.label),
    tabSummary("Amenities", plan.amenities, (r) => r.label),
    tabSummary("Nearby_POIs", plan.nearby_pois, (r) => r.label),
    tabSummary("Property_Reports", plan.property_reports, (r) => r.label),
    tabSummary("Feedback", plan.feedback, (r) => r.label),
    tabSummary("Itineraries", plan.itineraries, (r) => r.title),
    tabSummary("Experiences", plan.experiences, (r) => r.name),
  ];

  const counts = tabs.reduce(
    (acc, tab) => (tab.skipped ? acc : addCounts(acc, tab.counts)),
    emptyCounts(),
  );

  const issues: ImportRowIssue[] = [
    ...plan.hotels.issues,
    ...plan.cities.issues,
    ...plan.airports.issues,
    ...plan.country_facts.issues,
    ...plan.season_windows.issues,
    ...plan.visa_rules.issues,
    ...plan.destination_facts.issues,
    ...plan.audience_notes.issues,
    ...plan.rooms.issues,
    ...plan.contacts.issues,
    ...plan.media.issues,
    ...plan.stay_info.issues,
    ...plan.consortia.issues,
    ...plan.partner_perks.issues,
    ...plan.amenities.issues,
    ...plan.nearby_pois.issues,
    ...plan.property_reports.issues,
    ...plan.feedback.issues,
    ...plan.itineraries.issues,
    ...plan.experiences.issues,
  ];

  return {
    workbook_kind: "atlas_kb",
    tabs,
    counts,
    issues,
    soft_limit_exceeded: tabs.some((t) => t.soft_limit_exceeded),
    hard_warn_exceeded: tabs.some((t) => t.hard_warn_exceeded),
  };
}

function tabsMeta(summary: AtlasImportPlanSummary) {
  return summary.tabs.map((t) => ({
    tab_name: t.tab_name,
    counts: t.counts,
    skipped: t.skipped,
  }));
}

function activeTabNames(summary: AtlasImportPlanSummary): string {
  return summary.tabs
    .filter((t) => !t.skipped)
    .map((t) => t.tab_name)
    .join(", ");
}

/** Plan Atlas workbook tabs (skip empty). */
export async function planAtlasImport(
  workbook: ParsedWorkbook,
): Promise<AtlasImportPlan> {
  const hotelsSheet = findWorkbookSheet(workbook, "Hotels");
  const hotels = hotelsSheet
    ? await planHotelsImport(workbook)
    : emptyHotelsImportPlan();

  const cities = await planCitiesImport(workbook);
  const pendingCityKeys = pendingCityKeysFromPlan(cities);
  const airports = await planAirportsImport(workbook, { pendingCityKeys });
  const cityParentOpts = { pendingCityKeys };
  const country_facts = await planCountryFactsImport(workbook);
  const season_windows = await planSeasonWindowsImport(workbook);
  const visa_rules = await planVisaRulesImport(workbook);
  const destination_facts = await planDestinationFactsImport(
    workbook,
    cityParentOpts,
  );
  const audience_notes = await planAudienceNotesImport(
    workbook,
    cityParentOpts,
  );
  const pendingHotelKeys = pendingHotelKeysFromPlan(hotels);
  const hotelParentOpts = { pendingHotelKeys };
  const rooms = await planRoomsImport(workbook, hotelParentOpts);
  const pendingRoomKeys = pendingRoomKeysFromPlan(rooms);
  const mediaParentOpts = { pendingHotelKeys, pendingRoomKeys };
  const contacts = await planContactsImport(workbook, hotelParentOpts);
  const media = await planMediaImport(workbook, mediaParentOpts);
  const stay_info = await planStayInfoImport(workbook, hotelParentOpts);
  const consortia = await planConsortiaImport(workbook, hotelParentOpts);
  const partner_perks = await planPartnerPerksImport(workbook, hotelParentOpts);
  const amenities = await planAmenitiesImport(workbook, hotelParentOpts);
  const nearby_pois = await planNearbyPoisImport(workbook, hotelParentOpts);
  const property_reports = await planPropertyReportsImport(
    workbook,
    hotelParentOpts,
  );
  const feedback = await planFeedbackImport(workbook, hotelParentOpts);
  const itineraries = await planAtlasItinerariesImport(workbook);
  const experiences = await planExperiencesImport(workbook, cityParentOpts);

  const hasWork =
    tabHasWork(hotels.counts) +
      tabHasWork(cities.counts) +
      tabHasWork(airports.counts) +
      tabHasWork(country_facts.counts) +
      tabHasWork(season_windows.counts) +
      tabHasWork(visa_rules.counts) +
      tabHasWork(destination_facts.counts) +
      tabHasWork(audience_notes.counts) +
      tabHasWork(rooms.counts) +
      tabHasWork(contacts.counts) +
      tabHasWork(media.counts) +
      tabHasWork(stay_info.counts) +
      tabHasWork(consortia.counts) +
      tabHasWork(partner_perks.counts) +
      tabHasWork(amenities.counts) +
      tabHasWork(nearby_pois.counts) +
      tabHasWork(property_reports.counts) +
      tabHasWork(feedback.counts) +
      tabHasWork(itineraries.counts) +
      tabHasWork(experiences.counts) >
    0;

  if (!hasWork) {
    throw new AppError({
      userMessage: messages.error.atlasWorkbookEmpty,
      code: "import.atlas_workbook_empty",
      status: 400,
    });
  }

  return {
    workbook_kind: "atlas_kb",
    hotels,
    cities,
    airports,
    country_facts,
    season_windows,
    visa_rules,
    destination_facts,
    audience_notes,
    rooms,
    contacts,
    media,
    stay_info,
    consortia,
    partner_perks,
    amenities,
    nearby_pois,
    property_reports,
    feedback,
    itineraries,
    experiences,
  };
}

export async function planAtlasImportFromBuffer(
  buffer: ArrayBuffer | Buffer | Uint8Array,
): Promise<AtlasImportPlan> {
  const workbook = await parseWorkbookBuffer(buffer);
  return planAtlasImport(workbook);
}

export function atlasImportPlanToSummary(
  plan: AtlasImportPlan,
): AtlasImportPlanSummary {
  return toAtlasSummary(plan);
}

export type DryRunAtlasImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

export async function dryRunAtlasImport(
  input: DryRunAtlasImportInput,
): Promise<{
  plan: AtlasImportPlanSummary;
  batch_id: string;
  full: AtlasImportPlan;
}> {
  const full = await planAtlasImportFromBuffer(input.buffer);
  const summary = toAtlasSummary(full);
  const tabNames = activeTabNames(summary);

  const batch =
    input.batch_id != null
      ? await finishImportBatch({
          id: input.batch_id,
          dry_run: true,
          counts: summary.counts,
          issues: summary.issues,
          workbook_kind: "atlas_kb",
          tab_name: tabNames || null,
          meta: {
            soft_limit_exceeded: summary.soft_limit_exceeded,
            hard_warn_exceeded: summary.hard_warn_exceeded,
            tabs: tabsMeta(summary),
          },
        })
      : await createImportBatch({
          source_path: input.source_path,
          workbook_kind: "atlas_kb",
          tab_name: tabNames || null,
          dry_run: true,
          started_by_id: input.started_by_id ?? null,
        }).then((created) =>
          finishImportBatch({
            id: created.id,
            dry_run: true,
            counts: summary.counts,
            issues: summary.issues,
            workbook_kind: "atlas_kb",
            tab_name: tabNames || null,
            meta: {
              soft_limit_exceeded: summary.soft_limit_exceeded,
              hard_warn_exceeded: summary.hard_warn_exceeded,
              tabs: tabsMeta(summary),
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

export type ApplyAtlasImportInput = {
  buffer: ArrayBuffer | Buffer | Uint8Array;
  source_path: string;
  started_by_id?: string | null;
  batch_id?: string | null;
};

export async function applyAtlasImport(
  input: ApplyAtlasImportInput,
): Promise<{
  plan: AtlasImportPlanSummary;
  batch_id: string;
  applied: ImportPlanCounts;
}> {
  const full = await planAtlasImportFromBuffer(input.buffer);

  const hotelsResult = await applyHotelsImport({
    plan: full.hotels,
    source_path: input.source_path,
    started_by_id: input.started_by_id,
    batch_id: input.batch_id,
    persist_batch: false,
  });

  const workbook = await parseWorkbookBuffer(input.buffer);

  const citiesPlan = await planCitiesImport(workbook);
  const citiesResult = await applyCitiesImport(citiesPlan);

  const airportsPlan = await planAirportsImport(workbook);
  const airportsResult = await applyAirportsImport(airportsPlan);

  const preferredLink = await linkCitiesPreferredAirports({
    rows: citiesResult.rows,
    skipped: citiesPlan.skipped,
  });

  const countryFactsPlan = await planCountryFactsImport(workbook);
  const countryFactsResult = await applyCountryFactsImport(countryFactsPlan, {
    started_by_id: input.started_by_id,
  });

  const seasonWindowsPlan = await planSeasonWindowsImport(workbook);
  const seasonWindowsResult = await applySeasonWindowsImport(seasonWindowsPlan);

  const visaRulesPlan = await planVisaRulesImport(workbook);
  const visaRulesResult = await applyVisaRulesImport(visaRulesPlan);

  const destinationFactsPlan = await planDestinationFactsImport(workbook);
  const destinationFactsResult =
    await applyDestinationFactsImport(destinationFactsPlan);

  const audienceNotesPlan = await planAudienceNotesImport(workbook);
  const audienceNotesResult = await applyAudienceNotesImport(audienceNotesPlan);

  const roomsPlan = await planRoomsImport(workbook);
  const roomsResult = await applyRoomsImport(roomsPlan);

  const contactsPlan = await planContactsImport(workbook);
  const contactsResult = await applyContactsImport(contactsPlan);

  const mediaPlan = await planMediaImport(workbook);
  const mediaResult = await applyMediaImport(mediaPlan);

  const stayPlan = await planStayInfoImport(workbook);
  const stayResult = await applyStayInfoImport(stayPlan);

  const consortiaPlan = await planConsortiaImport(workbook);
  const consortiaResult = await applyConsortiaImport(consortiaPlan);

  const partnerPerksPlan = await planPartnerPerksImport(workbook);
  const partnerPerksResult = await applyPartnerPerksImport(partnerPerksPlan);

  const amenitiesPlan = await planAmenitiesImport(workbook);
  const amenitiesResult = await applyAmenitiesImport(amenitiesPlan);

  const nearbyPoisPlan = await planNearbyPoisImport(workbook);
  const nearbyPoisResult = await applyNearbyPoisImport(nearbyPoisPlan);

  const propertyReportsPlan = await planPropertyReportsImport(workbook);
  const propertyReportsResult = await applyPropertyReportsImport(
    propertyReportsPlan,
    { started_by_id: input.started_by_id },
  );

  const feedbackPlan = await planFeedbackImport(workbook);
  const feedbackResult = await applyFeedbackImport(feedbackPlan);

  const itinerariesPlan = await planAtlasItinerariesImport(workbook);
  const itinerariesResult = await applyAtlasItinerariesImport(itinerariesPlan);

  const experiencesPlan = await planExperiencesImport(workbook);
  const experiencesResult = await applyExperiencesImport(experiencesPlan);

  const hotelsCounts: ImportPlanCounts = {
    total:
      hotelsResult.applied.create +
      hotelsResult.applied.update +
      hotelsResult.applied.skip +
      hotelsResult.applied.fail,
    create: hotelsResult.applied.create,
    update: hotelsResult.applied.update,
    skip: hotelsResult.applied.skip,
    fail: hotelsResult.applied.fail,
  };

  const applied = [
    hotelsCounts,
    citiesResult.counts,
    airportsResult.counts,
    countryFactsResult.counts,
    seasonWindowsResult.counts,
    visaRulesResult.counts,
    destinationFactsResult.counts,
    audienceNotesResult.counts,
    roomsResult.counts,
    contactsResult.counts,
    mediaResult.counts,
    stayResult.counts,
    consortiaResult.counts,
    partnerPerksResult.counts,
    amenitiesResult.counts,
    nearbyPoisResult.counts,
    propertyReportsResult.counts,
    feedbackResult.counts,
    itinerariesResult.counts,
    experiencesResult.counts,
  ].reduce(addCounts, emptyCounts());

  const hotelsIssues = hotelsResult.plan.issues;

  const issues: ImportRowIssue[] = [
    ...hotelsIssues,
    ...citiesResult.issues,
    ...airportsResult.issues,
    ...preferredLink.issues,
    ...countryFactsResult.issues,
    ...seasonWindowsResult.issues,
    ...visaRulesResult.issues,
    ...destinationFactsResult.issues,
    ...audienceNotesResult.issues,
    ...roomsResult.issues,
    ...contactsResult.issues,
    ...mediaResult.issues,
    ...stayResult.issues,
    ...consortiaResult.issues,
    ...partnerPerksResult.issues,
    ...amenitiesResult.issues,
    ...nearbyPoisResult.issues,
    ...propertyReportsResult.issues,
    ...feedbackResult.issues,
    ...itinerariesResult.issues,
    ...experiencesResult.issues,
  ];

  const resultPlan: AtlasImportPlan = {
    workbook_kind: "atlas_kb",
    hotels: {
      ...full.hotels,
      counts: hotelsCounts,
      rows: full.hotels.rows.map((row) => {
        const applied = hotelsResult.plan.rows.find(
          (r) => r.sheet_row === row.sheet_row,
        );
        if (!applied) return row;
        return {
          ...row,
          action: applied.action,
          entity_id: applied.entity_id ?? null,
          property_id: applied.property_id ?? null,
          message: applied.message ?? null,
        };
      }),
      issues: hotelsIssues,
    },
    cities: {
      ...citiesPlan,
      counts: citiesResult.counts,
      rows: citiesResult.rows,
      issues: [...citiesResult.issues, ...preferredLink.issues],
      skipped: citiesPlan.skipped,
    },
    airports: {
      ...airportsPlan,
      counts: airportsResult.counts,
      rows: airportsResult.rows,
      issues: airportsResult.issues,
      skipped: airportsPlan.skipped,
    },
    country_facts: {
      ...countryFactsPlan,
      counts: countryFactsResult.counts,
      rows: countryFactsResult.rows,
      issues: countryFactsResult.issues,
      skipped: countryFactsPlan.skipped,
    },
    season_windows: {
      ...seasonWindowsPlan,
      counts: seasonWindowsResult.counts,
      rows: seasonWindowsResult.rows,
      issues: seasonWindowsResult.issues,
      skipped: seasonWindowsPlan.skipped,
    },
    visa_rules: {
      ...visaRulesPlan,
      counts: visaRulesResult.counts,
      rows: visaRulesResult.rows,
      issues: visaRulesResult.issues,
      skipped: visaRulesPlan.skipped,
    },
    destination_facts: {
      ...destinationFactsPlan,
      counts: destinationFactsResult.counts,
      rows: destinationFactsResult.rows,
      issues: destinationFactsResult.issues,
      skipped: destinationFactsPlan.skipped,
    },
    audience_notes: {
      ...audienceNotesPlan,
      counts: audienceNotesResult.counts,
      rows: audienceNotesResult.rows,
      issues: audienceNotesResult.issues,
      skipped: audienceNotesPlan.skipped,
    },
    rooms: {
      ...roomsPlan,
      counts: roomsResult.counts,
      rows: roomsResult.rows,
      issues: roomsResult.issues,
      skipped: roomsPlan.skipped,
    },
    contacts: {
      ...contactsPlan,
      counts: contactsResult.counts,
      rows: contactsResult.rows,
      issues: contactsResult.issues,
      skipped: contactsPlan.skipped,
    },
    media: {
      ...mediaPlan,
      counts: mediaResult.counts,
      rows: mediaResult.rows,
      issues: mediaResult.issues,
      skipped: mediaPlan.skipped,
    },
    stay_info: {
      ...stayPlan,
      counts: stayResult.counts,
      rows: stayResult.rows,
      issues: stayResult.issues,
      skipped: stayPlan.skipped,
    },
    consortia: {
      ...consortiaPlan,
      counts: consortiaResult.counts,
      rows: consortiaResult.rows,
      issues: consortiaResult.issues,
      skipped: consortiaPlan.skipped,
    },
    partner_perks: {
      ...partnerPerksPlan,
      counts: partnerPerksResult.counts,
      rows: partnerPerksResult.rows,
      issues: partnerPerksResult.issues,
      skipped: partnerPerksPlan.skipped,
    },
    amenities: {
      ...amenitiesPlan,
      counts: amenitiesResult.counts,
      rows: amenitiesResult.rows,
      issues: amenitiesResult.issues,
      skipped: amenitiesPlan.skipped,
    },
    nearby_pois: {
      ...nearbyPoisPlan,
      counts: nearbyPoisResult.counts,
      rows: nearbyPoisResult.rows,
      issues: nearbyPoisResult.issues,
      skipped: nearbyPoisPlan.skipped,
    },
    property_reports: {
      ...propertyReportsPlan,
      counts: propertyReportsResult.counts,
      rows: propertyReportsResult.rows,
      issues: propertyReportsResult.issues,
      skipped: propertyReportsPlan.skipped,
    },
    feedback: {
      ...feedbackPlan,
      counts: feedbackResult.counts,
      rows: feedbackResult.rows,
      issues: feedbackResult.issues,
      skipped: feedbackPlan.skipped,
    },
    itineraries: {
      ...itinerariesPlan,
      counts: itinerariesResult.counts,
      rows: itinerariesResult.rows,
      issues: itinerariesResult.issues,
      skipped: itinerariesPlan.skipped,
    },
    experiences: {
      ...experiencesPlan,
      counts: experiencesResult.counts,
      rows: experiencesResult.rows,
      issues: experiencesResult.issues,
      skipped: experiencesPlan.skipped,
    },
  };

  const summary = toAtlasSummary(resultPlan);
  summary.issues = issues;
  summary.counts = applied;

  const tabNames = activeTabNames(summary);

  const batch =
    input.batch_id != null
      ? await finishImportBatch({
          id: input.batch_id,
          dry_run: false,
          counts: applied,
          issues,
          workbook_kind: "atlas_kb",
          tab_name: tabNames || null,
          meta: {
            soft_limit_exceeded: summary.soft_limit_exceeded,
            hard_warn_exceeded: summary.hard_warn_exceeded,
            preferred_airports_linked: preferredLink.linked,
            tabs: tabsMeta(summary),
          },
        })
      : await createImportBatch({
          source_path: input.source_path,
          workbook_kind: "atlas_kb",
          tab_name: tabNames || null,
          dry_run: false,
          started_by_id: input.started_by_id ?? null,
        }).then((created) =>
          finishImportBatch({
            id: created.id,
            dry_run: false,
            counts: applied,
            issues,
            workbook_kind: "atlas_kb",
            tab_name: tabNames || null,
            meta: {
              soft_limit_exceeded: summary.soft_limit_exceeded,
              hard_warn_exceeded: summary.hard_warn_exceeded,
              preferred_airports_linked: preferredLink.linked,
              tabs: tabsMeta(summary),
            },
          }),
        );

  if (!batch) {
    throw new AppError({
      userMessage: messages.error.applyFailed,
      code: "import.apply_batch_missing",
      status: 500,
    });
  }

  return { plan: summary, batch_id: batch.id, applied };
}
