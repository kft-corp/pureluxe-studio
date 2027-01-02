/** MCP connector copy — safe to show advisors or return in tool results. */
export const mcpMessages = {
  success: {
    pingReady: "Connector, Studio database, and Sabre GDS are working.",
    pingDegraded: "Studio database is working, but Sabre GDS is currently unavailable.",
    pingDatabaseError: "Studio database check failed.",
    pingDatabaseReady: "Studio database is working.",
    pingDatabaseUnreachable: "Studio database is unreachable.",
    pingSabreReady: "Sabre live connection is working.",
    pingSabreNotConfigured: "Sabre is not configured.",
    pingSabreTimeout: "Sabre authentication timed out.",
    pingSabreFailed: "Sabre authentication failed.",
    pingSabreBlocked: "Sabre live connection is blocked right now.",
    signedIn: "You are signed in to the PureLuxe connector.",
    metricsReady:
      "Baseline connector numbers for this window. First-week figures can be noisy.",
    metricsCapped:
      "Results were capped at 10,000 rows. Narrow the date window for a complete count.",
  },
  error: {
    unauthorized: "Sign in to the PureLuxe connector and try again.",
    forbidden: "This login cannot use the team connector.",
    unknownTool: "That connector action is not available.",
    rateLimited: "Too many connector requests. Wait a moment and try again.",
    configInvalid: "The PureLuxe connector is not configured. Contact an admin.",
    oauthInvalid: "Connector sign-in didn't work. Please try again.",
    invalidRequest: "That connector request was not valid. Try again.",
    personalKeysDisabled:
      "Per-person connector keys are turned off. Sign in with OAuth.",
    tripIdRequired:
      "Pass trip_id from trip_create, trip_open, trip_get, or history_search_trips.",
    clientIdRequired:
      "Pass client_id from client_search.",
    clientTripMismatch:
      "That client_id does not match the lead client on this trip. Pass the trip lead, or omit client_id.",
    travellerNotInHousehold:
      "That traveller is not on this client's household. Pass traveller_ids from client_get, or set the trip travellers.",
    childAgesRequired:
      "Ask for each child's age before searching family rates. Do not invent ages.",
    datesInvalid:
      "Stay dates are incomplete or out of order. Ask for the real check-in and check-out.",
    metricsWindowInvalid:
      "Use dates as YYYY-MM-DD, with from on or before to, and a window of 90 days or fewer.",
    startRequired:
      "Call ping with check_services true, then list_my_access, before any other connector tool.",
    tripCreateConfirmRequired:
      "Confirm with the advisor before creating this trip.",
    tripOpenConfirmRequired:
      "Confirm with the advisor before opening this trip.",
    researchRateRef:
      "That rate is from a research shop. Create or open the trip, shop again, then add from the trip shop.",
  },
  note: {
    noClient: "No client is selected. Hotel and room results are destination-general.",
    curatedFor: (name: string) => `Curated for ${name}.`,
    noFitNotes: (name: string) =>
      `${name} has no preferences, diet, or mobility notes on file. Ranked for party and destination.`,
    planningForHousehold: (name: string) => `Planning for the household of ${name}.`,
    planningForTravellers: (names: string) => `Planning for ${names}.`,
    travellingPartyUnconfirmed: (name: string, householdSize: number, partySize: number) =>
      `This party is ${partySize} and the household is ${householdSize}. Fit uses ${name} until the travelling names are confirmed. Pass traveller_ids from client_get, or set the trip travellers.`,
  },
  quoteReview: {
    missingTitle: "The quote has no title yet.",
    missingNote: "The quote has no client note yet.",
    stalePdf: "The options quote PDF is out of date.",
    missingSell: "A quote room has no client price yet.",
    missingCancel: "A quote room has no cancellation line yet.",
    pendingStay: "A stay still has pricing to follow.",
    dietNotOnQuote: "Client diet notes cleared to share with hotels are not mentioned on the quote.",
    mobilityNotOnQuote: "Client mobility notes cleared to share with hotels are not mentioned on the quote.",
    offerNeedsHotelCheck:
      "A quoted offer may need a hotel check before send.",
    dietMayAppearOnPdf:
      "Client diet notes may appear on the quote as a request the traveller already owns. Do not print hotel-share status, passport, visa, or other Before booking lines on the client PDF.",
    reviewPdf: "Review the options quote PDF",
  },
  nextStep: {
    stalePdf: "The stored quote PDF is out of date. Search rates again, then review the quote.",
    reshopStale: "Search rates again. The last shop is no longer current.",
    reshopMissing: "Search rates for the stays that still need rooms.",
  },
  quotePdf: {
    defaultTitle: "Hotel options",
    greeting: (name: string) => `Dear ${name},`,
    greetingGeneric: "Hello,",
    intro: (dates: string) => `Here is your hotel proposal for ${dates}.`,
    introGeneric: "Here is your hotel proposal.",
    stayLine: (city: string, hotel: string, room: string) =>
      city ? `${city}: ${hotel}, ${room}` : `${hotel}, ${room}`,
    hotelLine: (hotels: string) => `The options below are for ${hotels}`,
    pendingLine: (cities: string) => `Pricing for ${cities} will follow`,
    mealLine: (meal: string) => `Meal plan: ${meal}`,
    cancelLine: (cancel: string) => `Cancellation: ${cancel}`,
    dietLine: (diets: string) => `We have noted this dietary request: ${diets}`,
    mobilityLine: (note: string) => `We have noted this mobility request: ${note}`,
    close: "Prices are subject to availability until the stay is booked.",
  },
  negative: {
    needInput: "Ask the advisor for the missing fact. Do not invent it.",
    notFound: "Say what was missing, then search again or ask the advisor to name it.",
    ambiguous: "List the matches and ask which one.",
    whichStay:
      "Ask which stay this is for, giving each stay's dates. Then retry with that stay. Do not pick one.",
    stale: "Say the rates are no longer current and offer a fresh rate search.",
    locked: "Say Studio must reopen the quote before this change.",
    conflict: "Say what blocked the change and the next planning step from the error.",
    unavailable: "Say the lookup or change could not finish, then follow next_step.",
    tripId: "Open or create the trip first, then retry with that trip_id.",
    clientId: "Search the client first, then pass client_id from that result.",
    datesInvalid: "Ask for the real start and end dates. Do not invent dates.",
    datesReversed:
      "Say the stay dates are invalid or reversed. Ask for a check-out after check-in. Do not invent dates.",
    stayLimit:
      "Say the real shop limit from the error. Do not call it sold out. Ask for nearer dates, a shorter stay, or a pasted quote.",
    roomsLimit:
      "Say the real room limit from the error. Do not call it sold out. Ask to split the rooms, or paste a supplier quote.",
    stayDates: "Ask for that stay's check-in and check-out. Do not invent dates.",
    rooms: "Ask how many rooms this stay needs. Do not invent a room count.",
    researchRooms:
      "Ask how many rooms this stay needs. Do not invent a room count. After they answer, pass rooms on rates_search. Do not call trip_set_stays.",
    stayRooms:
      "Ask how many rooms this stay needs. Do not invent a room count. After they answer, pass rooms on rates_search and trip_set_stays.",
    childAges: "Ask for each child's age. Do not invent ages.",
    unknownClient:
      "Say that id is not an active Studio client. Search the client again. Do not reuse this id. Do not fall back to a general list.",
    clientTripMismatch:
      "Say that client does not match the trip lead. Pass the trip lead, or omit client_id.",
    travellerNotInHousehold:
      "Pass traveller_ids from that client's household on client_get, or set the trip travellers.",
    hotelLookup: "Ask for the hotel name, or the hotel id from the last shortlist.",
    placeDestination: "Ask which city or country this ask is about.",
    hotelName: "Ask for the hotel name. A hotel brief needs that name.",
    budgetCurrency: "Ask for the budget currency, for example JPY or USD. Do not convert.",
    budgetStayDates: "Ask for check-in and check-out so the stay budget can be used.",
    budgetAmount: "Ask for a budget amount greater than zero.",
    rateSearchInput:
      "Ask once for the missing destination, dates, party, rooms, or room split. Do not invent them. If no trip is open, pass rooms on rates_search. Do not call trip_set_stays.",
    tripRateSearchInput:
      "Ask once for the missing stay city, dates, party, rooms, or room split. Do not invent them. After rooms are known, pass rooms on rates_search and trip_set_stays.",
    roomSplit: "Ask who sleeps in each room. Do not invent a split.",
    markup: "Ask once for markup percent or sell. Do not add rooms yet.",
    quoteRoom: "Name the quote room, or pass option_id or rate_ref from the current trip.",
    wording: "Ask for the quote title, the client note, or both.",
    quoteLines: "Call quote_list_lines, then retry with an id from that list.",
    preview: "Save the quote with quote_save first.",
    sendStale: "Search rates again before marking the quote sent.",
    quoteVersion: "Call quote_get and pick a version from versions.",
    quoteConflict: "Call quote_get, check what changed, then save the whole quote again.",
    undoNone: "Say there is nothing left to undo on this trip.",
    shiftDays: "Ask how many days to move the trip, earlier or later.",
    metricsWindow: "Ask for dates as YYYY-MM-DD, with from on or before to, and a window of 90 days or fewer.",
    priceCheck: "Name the hotel, room, and rate plan from the last rates_search. If that JSON is gone, search rates again.",
    unknownPriceCheckRef:
      "Say that rate is not on the current shop. Search rates again, then price-check with the new rate_ref. Do not invent a price.",
    unknownRateRef:
      "Search rates again, then save the quote with the new rate_ref from that shop. Do not reuse a missing rate_ref.",
    quotePlan: "Name the hotel, room, and rate plan from the last rates_search. If that plan is gone, search rates again.",
    childAgesShop: "Ask for each child's age. Do not invent ages. Then search rates again.",
    priceCheckStay: "Ask for stay dates, rooms, and adults. On a trip, set those stay facts first. Do not invent them.",
    paste: "Ask for the stay city and dates, or a clearer pasted supplier quote.",
    hostInvalid: "Name the missing or invalid field and ask for the value from the last tool result.",
    legOutside:
      "Say those stays would sit outside the new dates. Set the stays together with the dates using trip_set_stays. Do not invent dates.",
    leadRequired: "Set the lead client first with trip_set_client, then retry.",
    leadStays:
      "The lead stays on the trip. Change the lead with trip_set_client, or leave this person on the trip.",
    travellersEmpty: "Ask which person to add or remove. Do not invent a traveller.",
    removeTarget: "Ask which quote room to remove, using option_id or rate_ref when two rooms share a name.",
    startRequired:
      "Call ping with check_services true, then list_my_access, then retry this tool.",
    tripCreateConfirm:
      "Ask the advisor to confirm creating this trip. After they confirm, call trip_create again with confirmed true.",
    tripOpenConfirm:
      "Ask the advisor to confirm opening this trip. After they confirm, call trip_open again with confirmed true.",
    researchRateRef:
      "Create or open the trip, shop rates again on that trip, then add rooms from the new trip shop. Do not attach a research rate_ref.",
  },
} as const;

export type McpNegativeResult = {
  ok: false;
  status: "need_input" | "not_found" | "ambiguous" | "stale" | "locked" | "conflict" | "unavailable";
  error: string;
  next_step: string;
};

/** Door failures stay MCP errors. Advisor-recoverable misses return tool JSON. */
export function mcpIsHardFailure(status: number): boolean {
  return status === 401 || status === 403 || status === 429 || status >= 500;
}

function mcpNegativeStatus(
  code: string,
  httpStatus: number,
): McpNegativeResult["status"] {
  if (code.includes("ambiguous")) return "ambiguous";
  if (
    code.includes("not_found") ||
    code === "trips.undo_none" ||
    code === "rates.price_check_room_not_found"
  ) {
    return "not_found";
  }
  if (code === "rates.unknown_price_check_ref") return "not_found";
  if (
    code.includes("locked") ||
    code.includes("quote_accepted") ||
    code === "trips.pricing_locked"
  ) {
    return "locked";
  }
  if (code.includes("stale") || code.includes("expired") || code === "trips.rates_stale") {
    return "stale";
  }
  if (httpStatus === 404) return "not_found";
  if (httpStatus === 409) return "conflict";
  if (httpStatus === 400) return "need_input";
  return "unavailable";
}

function mcpNegativeNextStep(code: string, status: McpNegativeResult["status"]): string {
  if (code === "mcp.trip_id_required") return mcpMessages.negative.tripId;
  if (code === "mcp.client_id_required") return mcpMessages.negative.clientId;
  if (code === "mcp.child_ages_required" || code === "rates.child_ages_required") {
    return mcpMessages.negative.childAgesShop;
  }
  if (code === "mcp.start_required") return mcpMessages.negative.startRequired;
  if (code === "mcp.trip_create_confirm_required") return mcpMessages.negative.tripCreateConfirm;
  if (code === "mcp.trip_open_confirm_required") return mcpMessages.negative.tripOpenConfirm;
  if (code === "trips.research_rate_ref") return mcpMessages.negative.researchRateRef;
  if (code === "mcp.metrics_window_invalid" || code === "mcp.invalid_request") {
    return code === "mcp.metrics_window_invalid"
      ? mcpMessages.negative.metricsWindow
      : mcpMessages.negative.hostInvalid;
  }
  if (
    code === "mcp.dates_invalid" ||
    code === "trips.dates_invalid" ||
    code === "trips.dates_required" ||
    code === "rates.dates_invalid"
  ) {
    return mcpMessages.negative.datesInvalid;
  }
  if (code === "rates.stay_ambiguous" || code === "trips.quote_stay_ambiguous") {
    return mcpMessages.negative.whichStay;
  }
  if (code === "rates.dates_reversed") return mcpMessages.negative.datesReversed;
  if (code === "rates.stay_too_far" || code === "rates.stay_too_long") {
    return mcpMessages.negative.stayLimit;
  }
  if (code === "mcp.rooms_over_limit" || code === "rates.rooms_over_limit") {
    return mcpMessages.negative.roomsLimit;
  }
  if (code === "trips.leg_outside") return mcpMessages.negative.legOutside;
  if (code === "trips.client_required") return mcpMessages.negative.leadRequired;
  if (code === "trips.traveller_is_lead") return mcpMessages.negative.leadStays;
  if (code === "trips.travellers_empty") return mcpMessages.negative.travellersEmpty;
  if (code === "mcp.rooms_required") return mcpMessages.negative.researchRooms;
  if (code === "mcp.stay_rooms_required") return mcpMessages.negative.stayRooms;
  if (code === "mcp.rate_search_input") return mcpMessages.negative.rateSearchInput;
  if (code === "mcp.trip_rate_search_input") return mcpMessages.negative.tripRateSearchInput;
  if (code === "mcp.room_split_required") return mcpMessages.negative.roomSplit;
  if (code === "mcp.client_trip_mismatch") return mcpMessages.negative.clientTripMismatch;
  if (code === "mcp.traveller_not_in_household") {
    return mcpMessages.negative.travellerNotInHousehold;
  }
  if (code === "clients.not_found") return mcpMessages.negative.unknownClient;
  if (code === "mcp.hotel_lookup_required" || code === "mcp.hotel_find_lookup_required") {
    return mcpMessages.negative.hotelLookup;
  }
  if (code === "mcp.place_destination_required") return mcpMessages.negative.placeDestination;
  if (code === "mcp.hotel_name_required") return mcpMessages.negative.hotelName;
  if (code === "mcp.budget_currency_required") return mcpMessages.negative.budgetCurrency;
  if (code === "mcp.budget_stay_dates_required") return mcpMessages.negative.budgetStayDates;
  if (code === "mcp.budget_invalid") return mcpMessages.negative.budgetAmount;
  if (code === "trips.shift_days_invalid") return mcpMessages.negative.shiftDays;
  if (code === "trips.quote_wording_required") return mcpMessages.negative.wording;
  if (code === "trips.quote_remove_target_required") return mcpMessages.negative.removeTarget;
  if (code === "trips.quote_edit_target_required") return mcpMessages.negative.quoteLines;
  if (code === "trips.stay_dates_required") return mcpMessages.negative.stayDates;
  if (code === "trips.pricing_locked" || code === "trips.quote_accepted") {
    return mcpMessages.negative.locked;
  }
  if (code === "trips.rates_stale") return mcpMessages.negative.sendStale;
  if (code === "quotes.version_not_found") return mcpMessages.negative.quoteVersion;
  if (code === "quotes.save_conflict") return mcpMessages.negative.quoteConflict;
  if (code === "trips.undo_none") return mcpMessages.negative.undoNone;
  if (code === "trips.options_not_ready" || code === "trips.quote_file_missing") {
    return mcpMessages.negative.preview;
  }
  if (code === "trips.options_line_missing" || code === "trips.options_line_protected") {
    return mcpMessages.negative.quoteLines;
  }
  if (code === "rates.unknown_price_check_ref" || code === "rates.price_check_ticket_expired") {
    return mcpMessages.negative.unknownPriceCheckRef;
  }
  if (code === "trips.unknown_rate_ref") return mcpMessages.negative.unknownRateRef;
  if (
    code === "rates.price_check_room_not_found" ||
    code === "rates.price_check_ambiguous"
  ) {
    return mcpMessages.negative.priceCheck;
  }
  if (code === "rates.price_check_need_stay") return mcpMessages.negative.priceCheckStay;
  if (code === "rates.price_check_plan_missing") return mcpMessages.negative.quotePlan;
  if (code === "trips.quote_plan_required" || code === "trips.quote_plan_missing") {
    return mcpMessages.negative.quotePlan;
  }
  if (code === "rates.several_matches") return mcpMessages.negative.ambiguous;
  if (code.startsWith("trips.quote_")) return mcpMessages.negative.quoteRoom;
  if (status === "need_input") return mcpMessages.negative.needInput;
  if (status === "not_found") return mcpMessages.negative.notFound;
  if (status === "ambiguous") return mcpMessages.negative.ambiguous;
  if (status === "stale") return mcpMessages.negative.stale;
  if (status === "locked") return mcpMessages.negative.locked;
  if (status === "conflict") return mcpMessages.negative.conflict;
  return mcpMessages.negative.unavailable;
}

/** Recoverable connector miss. Claude reads this JSON and follows next_step. */
export function mcpNegativeResult(input: {
  code: string;
  userMessage: string;
  status: number;
}): McpNegativeResult {
  const status = mcpNegativeStatus(input.code, input.status);
  return {
    ok: false,
    status,
    error: input.userMessage.trim() || mcpMessages.error.invalidRequest,
    next_step: mcpNegativeNextStep(input.code, status),
  };
}
