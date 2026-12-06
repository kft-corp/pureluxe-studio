/** MCP tool contracts. Host models get the full JSON and restyle the advisor reply. */
export const TEAM_MCP_TOOL_DESCRIPTIONS: Record<string, string> = {
  client_search:
    "Find Studio clients by name, email, or phone. Returns every matching client with id, name, email, phone, tier, review status, and household_id. Present every match. If more than one person matches, ask which one. An empty list means no match. Do not invent a client.",
  client_get:
    "Load one client profile: contact, tier, language, residence, company, owner, preferences, family, dietary and mobility notes, document type/status/expiry, guest notes, and counts. Pass client_id from client_search, or omit it when a trip is open to use the lead client. Use this before hotel_find when planning. Passport numbers, medication, and emergency contacts are never returned.",
  client_list:
    "Count and list clients with optional filters: tier, review status, date added, mine or unassigned, missing contact, household, sort, and limit. Returns total plus the matching rows. Use this for counts and directories, not to find one person by name.",
  history_search_trips:
    "List trips for a client or the advisor: status, dates, cities, traveller count, client price, margin, and quote freshness. Returns trip_id for later trip tools. Present every matching trip. When a stage finds nothing, other_trips may list the same search across all stages.",
  history_search_bookings:
    "List bookings with hotel, city, dates, status, confirmation ref, and free-cancel deadline. Returns booking_id for history_get_booking. Present every matching booking.",
  history_get_booking:
    "Load one booking in full: dates, room, board, guests, supplier, confirmation ref, team cost, client price, margin, commission, cancellation policy and deadline, and travellers. Pass booking_id from history_search_bookings.",
  hotel_find:
    "Find hotels by name, destination, tier, similar_to, or price_band_like. Pass trip_id when a trip is open so the lead client's preferences, diet, mobility, and VIP/VVIP default tier curate the shortlist. Returns every hotel row: name, city, country, tier, style, source, contracted, provenance, area, partner, why, choose_if, client_fit, experiences with client_fit, sabre_hotel_code when present, did_you_mean, client_selected, client_name, client_tier, and client_note. If no client is on the trip, client_selected is false and the list is general. Default limit is 10. On a suggest, find, or which-hotels ask, call this tool only. Show a markdown table with columns Hotel, Area, Why it fits, Who it suits for the first 5 hotels. If more came back, name the rest in one line. Say which hotels can be priced now versus paste quote. Name fit and mismatch when a client is selected. Then one Pick. Call rates_search after this tool only when the same message also asked for rates, prices, cheapest, compare costs, or suggest and get rates. Pass coverage_check true only to test preferred coverage for a stay city; do not list names from that check. Do not invent hotels. Do not show scores. Do not paste field names.",
  hotel_get:
    "Load stored hotel facts by name: times, stay rules, cancellation, payment, transfers, market limits, benefits, required charges, extras, offers, and blackout dates. Pass check_in and check_out when known. Returns every matching hotel with structured facts and the full brief. Empty list means no hotel with that name.",
  place_get_notes:
    "Load Atlas notes for a country, city, or hotel: visa, seasons, vibe, length of stay, where to go, itinerary shapes, things to do, restaurants, and listed hotels. Pass the advisor question in query, and trip_id when a trip is open. When a client is selected, ranking uses that client's party, diet, mobility, and preferences. Returns matched, title, the full notes brief, hotels, structured experiences with kind, name, city, guide_type, who_it_suits, lead_time, veg_jain, why, client_fit, and recommended_for_client, plus client_selected, client_name, and client_note. Keep every labelled line from notes. List every experiences row. recommended_for_client is a hint; do not drop unmatched activities or restaurants. If no client is selected, say the notes are general. matched false means Atlas has nothing for that name.",
  trip_create:
    "Create a trip with client, household, dates, and stays when stated. Returns status created with trip_id and the saved trip, or status existing with upcoming_trips. If existing, list those trips and ask whether to open one or create anyway. Keep trip_id for later tools. Do not invent rooms or dates.",
  trip_open:
    "Open an existing trip by trip_id from history_search_trips or trip_create. Returns the saved trip with client, party, dates, stays, and quote rooms. Keep that trip_id on later trip, rate, and quote tools.",
  trip_get:
    "Load the saved trip as the main payload: client, travellers, dates, stays, rooms, rates, quote, stage, next_step, readiness, and open rate offers. Answer from trip, not from memory.",
  trip_propose_split:
    "Propose a multi-city stay split. Does not change the trip until trip_set_stays applies the same stays. Returns the proposed stays, dates, and summary. Show the proposed cities and nights, then apply only after they agree.",
  trip_set_client:
    "Set the trip lead client. By default their household travels too. Returns the change summary and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately. Restate the new trip shape from trip.",
  trip_set_travellers:
    "Add or remove travellers, or change adult/child/infant. Pass stated ages when known. Returns the change summary and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately. Restate the new party from trip.",
  trip_set_dates:
    "Set trip start and end. MM-DD is allowed when the year was not given; the result has the exact dates. Returns the change summary and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately. Restate the dates from trip.",
  trip_set_stays:
    "Replace the stay list in order, with optional hotel and rooms. Pass the full list. hotel null clears a hotel. Returns the change summary and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately. Restate every stay from trip.",
  trip_shift_dates:
    "Move the trip and every stay by the same number of days. Returns the change summary and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately. Restate the new dates from trip.",
  trip_undo:
    "Undo the latest trip change, once, within 24 hours. Returns what was undone and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately.",
  trip_remove_stay:
    "Remove one stay by city. Returns the change summary and the saved trip. If the options PDF already exists, also returns url, expires_in, and quote_review. Give that PDF url immediately. Restate the remaining stays from trip.",
  rates_search:
    "Search live or contracted rates for up to 5 hotels. Call this when they asked for rates, prices, cheapest, compare costs, or suggest and get rates. A suggest or find hotels ask stays on hotel_find. Requires destination, hotels, check-in, check-out, rooms, and adults. Returns every hotel status, note, alternatives, nearby dates, hotel_facts, compare_planning, every distinct room option, and rooms grouped by room type, bed, view, and amenities. Each option includes rate_source_label, programme when present, meal, Cost, taxes, fees, extras, refundable, cancel deadline, payment, guarantee, inclusions, occupancy, nightly rates, commission, upgrade_from, upgrade_delta, rate_ref, client_fit, and recommended_for_client. Say Cost is net and Sell comes after markup. Show a markdown table per hotel with columns Room, Rate, Meal, Cost, Cancel, Pay, plus Source when that hotel has more than one source. Regular rate first, then Free cancel, Programme, Package, or Prepaid. Meal stays in Meal. One line under the table for transfers, breakfast, and taxes. One Heads-up when cancel, occupancy, market, child ages, taxes, or dates mismatch matters. Keep every room and every distinct rate. recommended_for_client is a hint; do not drop unmatched rooms. If a client is selected, name fit and mismatch per room. Cost is advisor-only. Never return a rate access code. Never paste Sabre plan wording. A search is a current shop, not a hold. Never invent a meal add-on that was not returned. Close with the room and rate you would quote, then ask markup or sell.",
  rates_get_snapshot:
    "Read the last rate search on this trip. Returns status found, expired, or none, plus every stored room in rooms_detail, rooms grouped by room_label with meal upgrades, hotel_facts, and compare_planning. Each room includes rate_source_label, programme when present, meal, Cost, refundable, cancel, payment, inclusions, extras, availability, rate_ref, client_fit, and recommended_for_client. If they ask about one room, answer that room only. Otherwise the same rate table as a rate shop. If a client is selected, name fit and mismatch per room. If expired, say the rates are no longer current and offer a new search.",
  rates_price_check:
    "Recheck today's hotel cost for a chosen room. Pass hotel and room, or omit both to recheck selected rooms. Returns status, rate source, cost on file, today's cost, whether the price moved, the difference, confirmed meal, cancel, guarantee, inclusions, and the note. Show a 2-row table: Cost on file, Today's cost. Then moved or not, the difference, meal, cancel, payment. Never return a booking or rate key. Never paste supplier plan wording.",
  rates_use_pasted_quote:
    "Add a room from a pasted supplier quote when live or contracted rates are missing. Pass hotel, paste_text, and city on multi-city trips. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately.",
  quote_add_options:
    "Add or update quote rooms with markup_percent or client_price. Pass rate_ref from the last shop. Returns add_status, summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. If need_markup, ask for percent or sell. If not_found, retry once with rate_ref. If stale_needs_refresh, say the shop needs a fresh search. On ok, list quote rooms with Cost and Sell, give the PDF url immediately, and review quote_review.",
  quote_set_client_price:
    "Set the absolute client price on rooms already on the quote. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately and restate each room's new client price from trip.",
  quote_set_wording:
    "Set the options quote title and/or client note. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately and restate the title and note from trip.",
  quote_list_lines:
    "List printable options-quote lines with id, label, and text. Use this before rewriting a line.",
  quote_edit_lines:
    "Rewrite or delete specific quote lines by id, or find-and-replace wording. Call quote_list_lines first. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately.",
  quote_add_lines:
    "Add bullets to inclusions, extras, arrival, transfers, or shared. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately.",
  quote_rewrite_section:
    "Rewrite a quote section into clear client English from stored facts. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately.",
  quote_remove_option:
    "Remove quote rooms, or clear_all. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately and restate the rooms that remain on the quote.",
  quote_clear_section:
    "Clear one quote section. Returns the change summary, the saved trip, and when the PDF rebuilt: url, expires_in, and quote_review. Give the PDF url immediately.",
  quote_preview:
    "Build or open the options quote PDF. Pass force true to rebuild. Returns the PDF url, expiry in seconds, summary, and quote_review: title, notes, document_status, lines, rooms, and review_flags. Give the advisor that url immediately so they can open the PDF. Present every quote_review line and every review_flags item as a suggested improvement. If the link expired, call this tool again.",
  quote_send:
    "Mark the quote sent after the PDF is ready and the advisor says they sent it. If they only ask to send it, do not call this tool: give the PDF url, show phone, email, or WhatsApp from trip, and wait until they say they sent it. Returns the change summary, the saved trip, and the PDF url when the file is ready. Accept, room select, booking, and payment stay in Studio.",
};

export function teamMcpToolDescription(name: string, fallback: string): string {
  return TEAM_MCP_TOOL_DESCRIPTIONS[name] ?? fallback;
}
