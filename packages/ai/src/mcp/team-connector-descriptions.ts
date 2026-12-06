/** MCP tool contracts. Host models get the full JSON and restyle the advisor reply. */
export const TEAM_MCP_TOOL_DESCRIPTIONS: Record<string, string> = {
  client_search:
    "Find Studio clients by name, email, or phone. Returns every matching client with id, name, email, phone, tier, review status, and household_id. An empty list means no match. Do not invent a client.",
  client_get:
    "Load one client profile: contact, tier, language, residence, company, owner, preferences, family, dietary and mobility notes, document type/status/expiry, guest notes, and counts. Pass client_id from client_search, or omit it when a trip is open to use the lead client. Passport numbers, medication, and emergency contacts are never returned.",
  client_list:
    "Count and list clients with optional filters: tier, review status, date added, mine or unassigned, missing contact, household, sort, and limit. Returns total plus the matching rows. Use this for counts and directories, not to find one person by name.",
  history_search_trips:
    "List trips for a client or the advisor: status, dates, cities, traveller count, client price, margin, and quote freshness. Returns trip_id for later trip tools. When a stage finds nothing, other_trips may list the same search across all stages.",
  history_search_bookings:
    "List bookings with hotel, city, dates, status, confirmation ref, and free-cancel deadline. Returns booking_id for history_get_booking.",
  history_get_booking:
    "Load one booking in full: dates, room, board, guests, supplier, confirmation ref, team cost, client price, margin, commission, cancellation policy and deadline, and travellers. Pass booking_id from history_search_bookings.",
  hotel_find:
    "Find hotels by name, destination, tier, similar_to, or price_band_like. Returns the full hotel rows: name, city, country, tier, style, source, contracted, provenance, area, partner, why, choose_if, experiences, sabre_hotel_code when present, and did_you_mean. Default limit is 10. Pass coverage_check true only to test preferred coverage for a stay city. Do not invent hotels.",
  hotel_get:
    "Load stored hotel facts by name: times, stay rules, cancellation, payment, transfers, market limits, benefits, required charges, extras, offers, and blackout dates. Pass check_in and check_out when known. Returns every matching hotel with structured facts. Empty list means no hotel with that name.",
  place_get_notes:
    "Load Atlas notes for a country, city, or hotel: visa, seasons, vibe, length of stay, where to go, itinerary shapes, things to do, restaurants, and listed hotels. Pass the advisor question in query. Returns the full notes payload. matched false means Atlas has nothing for that name.",
  trip_create:
    "Create a trip with client, household, dates, and stays when stated. Returns status created with trip_id and the saved trip, or status existing with upcoming_trips. Keep trip_id for later tools. Do not invent rooms or dates.",
  trip_open:
    "Open an existing trip by trip_id from history_search_trips or trip_create. Returns the saved trip. Keep that trip_id on later trip, rate, and quote tools.",
  trip_get:
    "Load the saved trip: client, travellers, dates, stays, rooms, rates, quote, and before-booking checks. Returns the full trip payload.",
  trip_propose_split:
    "Propose a multi-city stay split. Does not change the trip until trip_set_stays applies the same stays. Returns the proposed stays, dates, and summary.",
  trip_set_client:
    "Set the trip lead client. By default their household travels too. Returns the change summary and the saved trip.",
  trip_set_travellers:
    "Add or remove travellers, or change adult/child/infant. Pass stated ages when known. Returns the change summary and the saved trip.",
  trip_set_dates:
    "Set trip start and end. MM-DD is allowed when the year was not given; the result has the exact dates. Returns the change summary and the saved trip.",
  trip_set_stays:
    "Replace the stay list in order, with optional hotel and rooms. Pass the full list. hotel null clears a hotel. Returns the change summary and the saved trip.",
  trip_shift_dates:
    "Move the trip and every stay by the same number of days. Returns the change summary and the saved trip.",
  trip_undo:
    "Undo the latest trip change, once, within 24 hours. Returns what was undone and the saved trip.",
  trip_remove_stay:
    "Remove one stay by city. Returns the change summary and the saved trip.",
  rates_search:
    "Search live or contracted rates for up to 5 hotels. Requires destination, hotels, check-in, check-out, rooms, and adults. Returns every hotel status, note, alternatives, nearby dates, full room options, and the compare card: room, meal, cost, cancel, payment, inclusions, and rate_ref. Cost is advisor-only. A search is a current shop, not a hold.",
  rates_get_snapshot:
    "Read the last rate search on this trip. Returns status found, expired, or none, plus every stored room: hotel, room, meal, cost, cancel, payment, inclusions, availability, and rate_ref.",
  rates_price_check:
    "Recheck today's hotel cost for a chosen room. Pass hotel and room, or omit both to recheck selected rooms. Returns status, cost on file, today's cost, and the note.",
  rates_use_pasted_quote:
    "Add a room from a pasted supplier quote when live or contracted rates are missing. Pass hotel, paste_text, and city on multi-city trips. Returns the change summary and the saved trip.",
  quote_add_options:
    "Add or update quote rooms with markup_percent or client_price. Pass rate_ref from the last shop when two rooms share a name. Returns add_status, summary, and the saved trip.",
  quote_set_client_price:
    "Set the absolute client price on rooms already on the quote. Returns the change summary and the saved trip.",
  quote_set_wording:
    "Set the options quote title and/or client note. Returns the change summary and the saved trip.",
  quote_list_lines:
    "List printable options-quote lines with id, label, and text. Use this before rewriting a line.",
  quote_edit_lines:
    "Rewrite or delete specific quote lines by id, or find-and-replace wording. Returns the change summary and the saved trip.",
  quote_add_lines:
    "Add bullets to inclusions, extras, arrival, transfers, or shared. Returns the change summary and the saved trip.",
  quote_rewrite_section:
    "Rewrite a quote section into clear client English from stored facts. Returns the change summary and the saved trip.",
  quote_remove_option:
    "Remove quote rooms, or clear_all. Returns the change summary and the saved trip.",
  quote_clear_section:
    "Clear one quote section. Returns the change summary and the saved trip.",
  quote_preview:
    "Build or open the options quote PDF. Pass force true to rebuild. Returns the short-lived PDF url, expiry, and summary. The PDF link comes only from this tool.",
  quote_send:
    "Mark the quote sent after the PDF is ready. Returns the change summary and the saved trip. Accept, room select, booking, and payment stay in Studio.",
};

export function teamMcpToolDescription(name: string, fallback: string): string {
  return TEAM_MCP_TOOL_DESCRIPTIONS[name] ?? fallback;
}
