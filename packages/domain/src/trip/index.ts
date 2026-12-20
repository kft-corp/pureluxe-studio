/**
 * Trip brain actions: list, open, create, update, dates, status, titles.
 * Keep Studio UI, chat streaming, and MCP protocol out of this folder.
 */
export {
  requireAssignedTrip,
  requireEditableTrip,
  requireOpenQuoteTrip,
} from "../access/require-assigned-trip";
export { isQuoteAccepted, isQuoteWithClient, isTripClosed } from "../access/trip-status";
export { requireActiveClient } from "../clients/require-active-client";
export { createTrip } from "./create-trip";
export { getTripDetail } from "./get-trip-detail";
export { refreshTripAutoTitle } from "./refresh-trip-title";
export {
  getTripPlanningStatus,
  type TripPlanningStatus,
  type TripStayShopStatus,
} from "./trip-planning-status";
export { listTripBuilderTrips, type TripListItem, type TripListResult } from "./list-trips";
export { updateTrip } from "./update-trip";
export { shiftTripDates } from "./shift-trip-dates";
export { defaultRoomCount, resolveTripDates } from "./resolve-dates";
export { setJourneyStatus } from "./set-journey-status";
export { getTripReadiness } from "./trip-readiness";
export {
  buildTripDetail,
  loadTripStay,
  loadTripStays,
  parseLineEdits,
  parseQuoteNarrative,
  toQuoteSnapshot,
  type QuoteNarrative,
  type TripClientSnapshot,
  type TripDetail,
  type TripFamilySuggestion,
  type TripOptionsQuoteSnapshot,
  type TripQuoteDocumentSnapshot,
  type TripQuoteSnapshot,
  type TripRateSnapshot,
  type TripRatesSnapshot,
  type TripStaySnapshot,
  type TripTravellerSnapshot,
} from "./trip-detail";
export {
  NEW_TRIP_TITLE,
  buildTripAutoTitle,
  displayTripSubtitle,
  displayTripTitle,
  nextTripTitle,
  tripTitleInitial,
  type TripTitleParts,
} from "./trip-title";
export {
  assertStayInsideTrip,
  stayInsideWindow,
  staysOverlap,
  tripWindow,
  type TripWindow,
} from "./trip-window";
