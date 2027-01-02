/**
 * What each connector tool does, takes, and returns. Input fields carry their own
 * descriptions. How to plan and how to reply to the advisor is in the advisor skill.
 */
export const TEAM_MCP_TOOL_DESCRIPTIONS: Record<string, string> = {
  client_search:
    "Find Studio clients by any detail the advisor remembers: name, email, phone, WhatsApp, company, city, client code, or household name. Filters: tier, owner mine, city, company, nationality, household. Do not pass a limit. Returns up to 10 matches with contact, tier, client code, and household_id, plus total, shown, and truncated. Exact name, phone, email, or client code come first. If one matches, call client_get. If several match and truncated is false, show them and ask which one first. If truncated is true, show the short list, say the real total, and ask for first name, phone, email, or client code.",
  client_get:
    "Load one client's planning pack: contact, ages, tier, nationality, must-haves, avoids, diet, mobility, medication, important dates, household travellers, notes, and heads_up. Pass client_id from client_search, or omit it when a trip is open. Pass check_in and check_out when known, so ages and birthdays or anniversaries during the stay are right. With a trip open, on_trip marks who is travelling. Keep the lead client_id and each travellers[].client_id for later tools. internal_notes are for the advisor only.",
  client_list:
    "Count and list clients by tier, review status, date added, owner, missing contact, or household. total is the count, and 0 is a real answer. To find one person by name, use client_search.",
  history_search_trips:
    "List trips for a client or the advisor: status, dates, cities, travellers, client price, margin, and trip_id. This is a short list: call trip_get to read one in full. When that stage is empty, other_trips lists their other trips.",
  history_search_bookings:
    "List bookings with hotel, city, dates, status, confirmation number, and free-cancellation deadline. Returns booking_id for history_get_booking.",
  history_get_booking:
    "Load one booking in full: dates, room, board, guests, supplier, confirmation number, cancellation policy and deadline, travellers, and our cost, client price, margin, and commission. Cost, margin, and commission are for the advisor only. Pass booking_id from history_search_bookings.",
  hotel_find:
    "Suggest or find hotels by name, destination, tier, similar_to, price_band_like, needs, or budget. Creates no trip and returns no rooms. With a trip open, a one-city trip fills destination; for several cities pass that stay's shop_city. With no trip, pass the selected client_id. Pass needs they named, such as family, spa, quiet, vegetarian, or wheelchair access, in ask. A budget needs budget_currency and max_nightly or max_stay; max_stay also needs dates. Without dates or a party, from-prices use a 2-night stay for 2 adults in 1 room. Default 5 hotels. " +
    "Returns for each hotel: area; why (how it fits this client or these needs, or the stored note); choose_if (who it usually suits); client_fit and stay_match when there are needs to match; shoppable (can be priced now); sabre_status; property_id and sabre_hotel_code to pass to rates_search; and starting_price_note, an optional from-price that is contracted or live and is not a room quote. contracted true is internal: do not say it from this tool. also_matched hotels fit but cannot be priced live, so they need a pasted quote. from_price_unconfirmed hotels have no price in the budget's currency. did_you_mean means ask which hotel. A hotel not in our records can come back as a live suggestion. coverage_check is a test only.",
  hotel_get:
    "Load one hotel's details: address, phone, times, stay rules, facilities, dining, cancellation, payment, transfers, market limits, benefits, required charges, offers, and blackout dates. No rooms and no live prices. Pass property_id from hotel_find when known, else entity_id, else the name with its destination. Pass dates when known. contracted true means the terms are from our contract and must not be mixed with live ones. note says when the hotel is not in that city, is a live suggestion, or has no stay rules or live pricing on file. did_you_mean means ask which hotel and city. An unknown id finds nothing: do not brief a similar name.",
  place_get_notes:
    "Load our stored notes for a country, city, or named hotel. Pass destination and topic: when, where, when_and_where, overview, visa, itinerary, restaurants, activities, experiences, neighbourhood, length, money, etiquette, getting, or hotel (needs hotel_name). Do not pass query. With no client, pass needs they named in ask. Pass dates and the party when known. Pass full true only for full notes, more places, or all visa documents. " +
    "Returns stay, when, where, visa, itineraries, logistics, hotel, and experiences. where to stay is neighbourhoods or cities, never hotels: hotels come from hotel_find. In where, why is why the area was chosen and choose_if is who should stay there. shortlist_basis says whether the order follows the client, their ask, the dates, or a default. matched false means we hold no notes for that place. Visa notes need a passport nationality.",
  trip_create:
    "Create a trip with client, household, dates, and stays, when the advisor wants to plan, save, or quote. Ask first: it is created only with confirmed true, after they say yes. Not needed for research. Pass the selected client_id. Never invent rooms or dates. Returns created with trip_id and the trip, or existing with upcoming_trips: ask whether to open one, or call again with create_anyway true. Rates found before the trip existed can go on its quote.",
  trip_open:
    "Start working on an existing trip. Ask first: it opens only with confirmed true, after they say yes. To look without opening, use trip_get. Returns the same trip as trip_get.",
  trip_get:
    "Read one saved trip in full, without opening it. Returns title, client, travellers with ages, dates, party, readiness, next_action, flags, saved_quote (the newest quote; out_of_date true means the trip dates, cities, guests, child ages, hotel, or stays changed after it was saved), and stays. Each stay has leg_id, city, shop_city (the city to search), dates, nights, guests, hotel, rooms with cost, sell, cancellation, and payment, and whether the hotel and room are chosen. booked lists what is booked on that stay, with its confirmation number. shop_status none is normal after rates_search. Cost is for the advisor only. flags about a PDF are for Trip Builder only.",
  trip_propose_split:
    "Propose how to split a multi-city trip into stays. Changes nothing: show it, and apply it with trip_set_stays only after they agree.",
  trip_set_client:
    "Set the trip's lead client. Their household travels too, unless with_household is false. Returns the saved trip and planning_pack. Does not change the saved quote.",
  trip_set_travellers:
    "Add or remove travellers, or change adult, child, or infant. Pass household client_ids from client_get, never names, and ages when stated. The lead cannot be removed; set one first with trip_set_client if there is none. Returns the saved trip. Does not change the saved quote.",
  trip_set_dates:
    "Set the trip's start and end. MM-DD is allowed when no year was given. A single stay that covered the trip moves with it; other stays keep their dates. If a stay would fall outside, nothing changes: set stays and dates together with trip_set_stays. Returns the saved trip. Does not change the saved quote.",
  trip_set_stays:
    "Replace the full list of stays, in order, with optional hotel and rooms. Pass each stay's leg_id from the trip, so rooms stay on the right stay. hotel null clears a hotel. Pass start and end when the trip dates change too. Returns the saved trip. Does not change the saved quote.",
  trip_shift_dates:
    "Move the trip and every stay by the same number of days. Returns the saved trip.",
  trip_undo:
    "Undo the latest trip change, once, within 24 hours. If that change was a saved quote, the version before it is saved again as the newest. A first saved version has nothing before it, so do not call this for one: it would undo an older trip change. An undo cannot itself be undone. Returns what was undone and the saved trip.",
  trip_remove_stay:
    "Remove one stay, by city. Returns the saved trip. Does not change the saved quote.",
  rates_search:
    "Search live or contracted rates for up to 5 hotels in one call. Call it when they ask for rates, prices, or a cost comparison. Needs hotels, check_in, check_out, rooms, adults, and child_ages when children travel: never assume rooms or ages. destination comes from a one-city trip; for several cities pass that stay's shop_city. No trip is needed, and none should be created to check a price. With no trip, pass the selected client_id, and traveller_ids when only some of the household travel. Pass property_ids and hotel_codes from hotel_find. compare_gds adds live rates beside a contract: only when they ask. Omit compact and refundable_only. Limits: 6 rooms, 365 days ahead. " +
    "Returns every room and every plan, on hotels[].rooms[].rates[]. A fact that repeats is written once: read a rate as every_rate, then its room, then plans[rate_plan_name], then its own row, and the row wins. A fact in none of them is missing. stay_total is net, for all the rooms on that rate. When rooms have different guests, same-plan rates may be one stay total with room_rates: one row per room with that room's guests, plan, price, tax, meal, and cancellation. Each occupancy_room rate is one guest layout, with stay_total for those rooms only and occupancy_guests naming who sleeps there. Brief each room's rates on the first reply; do not show only the same plan on every room. Keep each rate_ref for rates_price_check and quote_save, and do not show it. Live rates are not confirmed until rates_price_check. Also returns hotel_facts, note, empty_reason, nearby_dates, alternatives, min_markup_percent, and contract_miss, which says why our contract does not cover the stay. Nothing is held and no quote is changed.",
  rates_get_snapshot:
    "Read an older rate search saved on a trip, if there is one. rates_search does not save here, so none is normal. Do not use it for a follow-up on a search in this chat.",
  rates_shop_status:
    "Say whether an older rate search saved on a trip is open, stale, expired, or none. rates_search does not save here, so none is normal and does not mean rates expired.",
  rates_explain_ref:
    "Read one room saved on a trip's quote by its rate_ref: hotel, room, meal, cancellation, tax, and benefits. For a rate from rates_search, use that result or rates_price_check.",
  rates_price_check:
    "Check one rate with Sabre just before you show or quote it. Pass its rate_ref. If the rate_ref is gone, pass hotel, room, rate_plan_name, destination, dates, rooms, and adults. No trip is needed. Returns whether the price moved, and confirmed: price, meal_plan, cancellation_policy, cancellation_deadline, guarantee_rule (payment), nightly_rates, commission, and the plan and room text, which hold the benefits. Missing fields were not sent. room_checks has each room when guests differ on a combined stay rate: use each room's own plan, price, tax, meal, and cancellation, and do not copy the first room onto the others. An occupancy_room rate is checked as that room only. " +
    "For a contracted rate it checks availability only: use availability_status and note, and keep every price and term from the contract. Pasted rates are skipped. If the rate_ref is unknown or expired, search again.",
  quote_save:
    "Save the whole quote you built, as data: title, intro, hotels, rooms, meals, inclusions, cancellation, payment, extras, and notes. The client reads all of it, so never include our cost, markup, commission, rate codes, or health and passport notes. A supplier deposit or cancellation fee is at our cost: write it as a percentage, a number of nights, or an amount of the client price. Studio refuses the save, and says where, when the text shows our cost or markup. " +
    "Each room carries the rate_ref of the chosen rate and either markup_percent or client_price, which is for the whole stay and every room on that rate. Studio copies cost, dates, rooms, and guests from the saved rate. When rooms have different guests and different plans, quote each room with that occupancy_room rate_ref. When every room takes the same plan, one combined rate_ref is enough. For a rate the advisor pasted, pass supplier_quote with the message, our cost, currency, dates, and party instead of rate_ref. Put flights and transfers in extras. Each save is a new version and replaces the whole quote, so start from quote_get. If rate_hotel or rate_room in advisor_only is not the one you quoted, fix the rate_ref and save again. If price_check_needed is true, run rates_price_check and save again before the quote goes out.",
  quote_get:
    "Read the newest saved quote on a trip: version, saved_at, sent_at, quote (for the client), and advisor_only (each room's cost, markup, client price, and last price check). versions lists every version; pass version to read an earlier one. out_of_date true means the trip's dates, cities, guests, child ages, hotel, or stays changed after that version was saved. Call it before changing a quote or making the client's document. saved false means there is none yet.",
  quote_restore:
    "Go back to an earlier saved version. Take the number from quote_get versions. It is saved again as the newest version with the prices and terms it had, and no version is deleted. If price_check_needed is true, check that rate and save again before it goes out. If the client already has that version, do not send it again: call quote_send once the advisor confirms. A quote cannot change after the client said yes.",
  booking_record:
    "Record a room the advisor has already booked with the hotel or in Sabre. This books nothing and contacts no one. Call it only when the advisor gives you the real confirmation number, never because the client said yes. Pass rate_ref from the saved quote, one room at a time. Pass cost or cancellation_deadline only when the hotel's confirmation differs. If a price check found another cost, ask which one was booked. Returns the booking and stays_not_booked. To correct or cancel it, the advisor uses Bookings in Studio.",
  quote_send:
    "Mark the newest saved quote as sent, after the advisor says they sent it. Studio sends nothing itself. Refused when the quote is out of date: price the new plan and save a new version first.",
};

export function teamMcpToolDescription(name: string, fallback: string): string {
  return TEAM_MCP_TOOL_DESCRIPTIONS[name] ?? fallback;
}
