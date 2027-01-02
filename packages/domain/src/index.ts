/**
 * @pureluxe/domain — shared brain actions for every door.
 *
 * Doors (Studio, MCP) import this package.
 * This package must never import apps/* or @pureluxe/ai.
 */

export * from "./access/connector-access";
export * from "./access/team-desk";
export * from "./access/hotel-get-detail";
export * from "./access/client-fit";
export * from "./access/planning-pack";
export * from "./access/resolve-planning-client";
export * from "./access/travelling-party";
export * from "./access/require-assigned-trip";
export * from "./access/trip-status";
export * from "./clients/require-active-client";
export * from "./trip";
export * from "./stays/atlas-stay";
export * from "./stays/place-notes";
export * from "./stays/add-trip-leg";
export * from "./stays/remove-trip-leg";
export * from "./stays/revise-trip-leg";
export * from "./stays/set-trip-stay";
export * from "./stays/stay-side-effects";
export * from "./stays/hotel-contract-facts";
export * from "./stays/persist-stay-party";
export * from "./stays/pick-stay";
export * from "./party/trip-party";
export * from "./party/child-ages-for-facts";
export * from "./party/resolve-child-age";
export * from "./party/save-stated-ages";
export * from "./rates/attach-rate-option";
export * from "./rates/paste-line-item";
export * from "./rates/review-line-item";
export * from "./rates/search-rates";
export * from "./rates/search-rates-for-hotels";
export * from "./rates/mcp-rate-payload";
export * from "./rates/confirm-shown-rates";
export * from "./rates/rate-benefit-lines";
export * from "./rates/select-accommodation-rate";
export * from "./rates/recheck-chosen-rate";
export * from "./rates/price-check-live-plan";
export * from "./rates/rate-price-check-tickets";
export * from "./rates/stage5-store-filter";
export * from "./rates/save-selected-quote-rate";
export * from "./rates/quote-rate-by-ref";
export * from "./rates/shop-reads";
export * from "./rates/build-rate-compare";
export * from "./rates/recover-quote-add";
export * from "./rates/probe-nearby-dates";
export * from "./rates/combo-occupancy-segments";
export * from "./rates/rate-search-fingerprint";
export * from "./rates/party-pricing-context";
export * from "./pricing/quote";
export * from "./pricing/sync-trip-booking";
export * from "./pricing/sync-trip-commercials";
export * from "./pricing/sync-trip-totals";
export * from "./options-quote/options-quote";
export * from "./options-quote/options-quote-edit";
export * from "./options-quote/options-quote-document";
export * from "./options-quote/options-quote-lines";
export * from "./options-quote/client-wording";
export * from "./options-quote/option-chips";
export * from "./options-quote/gds-quote-facts";
export * from "./options-quote/build-options-quote-pdf";
export * from "./options-quote/quote-review";
export * from "./options-quote/quote-pdf-defaults";
export * from "./actions/trip-changes";
export * from "./actions/quote-changes";
export * from "./actions/create-trip-from-chat";
export * from "./actions/apply-trip-shape";
export * from "./actions/plan-trip";
export * from "./actions/place-names";
export * from "./actions/trip-shape";
export * from "./actions/quote-undo";
export * from "./actions/with-trip-change";
export * from "./quotes/cost-wording";
export { loadQuoteTripFacts, loadStaysWithParty } from "./trip/trip-detail";
export * from "./quotes/quote-out-of-date";
export * from "./quotes/saved-quote";
export * from "./quotes/book-from-quote";
export * from "./intents";
export * from "./rate-helpers/match-property";
export * from "./rate-helpers/property-shoppable";
export * from "./rate-helpers/rate-search-store";
export * from "./rate-helpers/rate-search-pack";
export * from "./rate-helpers/room-match";
export * from "./rate-helpers/price-math";
export * from "./rate-helpers/resolve-open-hotel-for-rates";
export * from "./rate-helpers/open-gds-fill";
export {
  hotelPlaceKey,
  hotelPlaceMatches,
  normalizeHotelPlace,
  shopCityFromStay,
} from "@pureluxe/db";
export * from "./rate-helpers/find-hotels";
export * from "./rate-helpers/hotel-find-dedupe";
export * from "./rate-helpers/find-named-open-hotel";
export * from "./rate-helpers/map-shortlist-sabre";
export * from "./rate-helpers/known-sabre-hotel";
export * from "./rates/partner-programme-for-hotel";
export * from "./rate-helpers/find-hotels-types";
export * from "./rate-helpers/hotel-stay-match";
export * from "./bookings/booking-dates";
export * from "./bookings/booking-board-basis";
export * from "./types/brain";
