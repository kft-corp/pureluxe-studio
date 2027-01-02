/**
 * Live rate shop windows (industry: cache content, not bookable prices).
 * - Draft: advisor working session — snapshot Q&A + add-to-quote while the shop is open.
 * - Send: client-facing commit — re-shop if older before quote send / book.
 * Change the HOURS constants only — MS helpers and advisor copy stay in sync.
 */
export const RATE_SHOP_DRAFT_HOURS = 6;
export const RATE_SHOP_DRAFT_MS = RATE_SHOP_DRAFT_HOURS * 60 * 60 * 1000;

/** Max age of the latest shop before quote send is blocked (revalidate). */
export const RATE_SHOP_SEND_FRESH_HOURS = 2;
export const RATE_SHOP_SEND_FRESH_MS = RATE_SHOP_SEND_FRESH_HOURS * 60 * 60 * 1000;

/**
 * @deprecated Prefer RATE_SHOP_DRAFT_* — alias kept for older imports.
 * Open-shop / draft window (not send freshness).
 */
export const RATE_SHOP_FRESH_HOURS = RATE_SHOP_DRAFT_HOURS;
/** @deprecated Prefer RATE_SHOP_DRAFT_MS */
export const RATE_SHOP_FRESH_MS = RATE_SHOP_DRAFT_MS;

/** How far back quote_add can scan earlier shops for hotel+room lookup (not attach). */
export const RATE_SHOP_MATCH_WITHIN_HOURS = 12;

/** Age of a shop from its searched_at timestamp, or null when unparseable. */
export function rateShopAgeMs(searchedAt: string | Date): number | null {
  const ms =
    searchedAt instanceof Date ? searchedAt.getTime() : Date.parse(searchedAt);
  if (!Number.isFinite(ms)) return null;
  return Date.now() - ms;
}

/** True while the advisor draft working session is still open. */
export function isRateShopOpenForDraft(searchedAt: string | Date): boolean {
  const age = rateShopAgeMs(searchedAt);
  return age != null && age <= RATE_SHOP_DRAFT_MS;
}

/** True when the shop is fresh enough to send the quote to the client. */
export function isRateShopFreshForSend(searchedAt: string | Date): boolean {
  const age = rateShopAgeMs(searchedAt);
  return age != null && age <= RATE_SHOP_SEND_FRESH_MS;
}

/** Rate Layer / Trip Builder rates API copy. */
export const rateMessages = {
  success: {
    searched: "Rate search completed.",
    priceChecked: "Today's hotel price checked.",
    pasteCreated: "Paste saved for review.",
    rateAdded: "Rate saved on the trip.",
    /** quote_add_options after a silent re-shop attached rooms. */
    shopRefreshedAndAdded: "Refreshed rates and added to the quote.",
    rateSelected: "Rate selected for this stay.",
    approved: "Line item approved.",
    rejected: "Line item rejected.",
    settingsLoaded: "Rate source settings loaded.",
    settingsSaved: "Rate source settings saved.",
    destinationsLoaded: "Destination routing settings loaded.",
    negotiatedCodesLoaded: "Negotiated rate codes loaded.",
  },
  /** Advisor-facing rate source labels (never name a supplier brand). */
  source: {
    offline_contracted: "Contracted",
    gds_negotiated: "Special GDS",
    gds_public: "Public GDS",
    ota_bedbank: "Bedbank",
    wholesale: "Wholesale",
    offline_manual: "Pasted",
    unknown: "Rate",
  },
  /** Connector Rate-column kinds for a shopped stay. */
  mcpRateKind: {
    regular: "Regular",
    free_cancel: "Free cancel",
    package: "Package",
    prepaid: "Prepaid",
  },
  /**
   * Connector rate source labels. Name the live GDS so the advisor can see
   * contracted vs Sabre public vs Sabre negotiated.
   */
  mcpSource: {
    offline_contracted: "Contracted",
    gds_negotiated: "Sabre Negotiated GDS",
    gds_public: "Sabre Public GDS",
    ota_bedbank: "Bedbank",
    wholesale: "Wholesale",
    offline_manual: "Pasted quote",
    unknown: "Rate",
  },
  /** Contract benefit lines on a contracted shop / hotel brief. */
  benefit: {
    unnamed: "Benefit",
    confirmEligibility: "confirm eligibility with the hotel",
    nightsOrMore: (nights: number) =>
      `${nights} night${nights === 1 ? "" : "s"} or more`,
    offerLine: (type: string, needs: string[], items: string[]) => {
      const head = type.trim() || rateMessages.benefit.unnamed;
      const when = needs.length > 0 ? ` (${needs.join("; ")})` : "";
      const list = items.length > 0 ? `: ${items.join(", ")}` : "";
      return `${head}${when}${list}.`;
    },
  },
  /** Contract commercial offers that did not apply to this stay. */
  offer: {
    notApplied: (name: string, reason: string) =>
      `${name} does not apply to this stay: ${reason}.`,
    blackout: "the stay includes a blackout date",
    bookAhead: (days: number) =>
      `booking must be at least ${days} day${days === 1 ? "" : "s"} before arrival`,
    bookAheadHotel: (days: number) =>
      `book at least ${days} day${days === 1 ? "" : "s"} before arrival`,
    bookBy: (date: string) => `booking must be by ${date}`,
    minNights: (nights: number) =>
      `the stay needs at least ${nights} night${nights === 1 ? "" : "s"}`,
    roomExcluded: "this room is excluded",
    dates: "the stay is not fully inside the offer dates",
  },
  /** Advisor Rate-column copy. Source lives in this cell, so the table needs no Source column. */
  mcpRateTable: {
    public: "Public",
    contracted: "Contracted",
    partnerRate: "Partner rate",
    partner: (programme: string) => `${programme} (partner rate)`,
  },
  error: {
    tripNotFound: "We couldn't find that trip.",
    researchRateRef:
      "That rate is from a research shop. Create or open the trip, shop again, then add the chosen hotel, room, and rate plan.",
    /** quote_add_options when the named rate_ref is missing, foreign, or not on the current stay shop. */
    unknownRateRef:
      "That rate is not saved on this trip. Search rates again, then add with the new rate_ref.",
    /** rates_price_check when rate_ref is missing, foreign, or not a saved shop ticket. */
    unknownPriceCheckRef:
      "That rate is not on the current shop. Search rates again, then price-check with the new rate_ref.",
    /** Named hotel match when more than one hotel fits the typed name. */
    severalHotelsMatch: (hotel: string, names: string[]) =>
      `Several hotels match "${hotel}": ${names.join(", ")}. Say the exact name.`,
    /** rates_explain_ref when rate_ref is missing. */
    rateRefRequired: "Pass rate_ref from a saved client option on this trip.",
    /** rates_shop_status when this trip has no stored shop. */
    shopStatusNone:
      "No saved rate shop is on this trip. Use the last rates_search in this chat, or search rates again.",
    /**
     * rates_price_check when the named plan is gone or missing.
     * plans lists current shop rows. Never includes a rate access code.
     */
    priceCheckPlanMissing: (plans: string | null) =>
      plans
        ? `That rate plan is not on the current shop. Available plans: ${plans}. Search rates again if none of those fit.`
        : "That rate plan is not on the current shop. Search rates again for this hotel.",
    legNotFound: "We couldn't find that trip leg.",
    lineItemNotFound: "We couldn't find that line item.",
    pasteEmpty: "Paste some quote text before saving.",
    pasteDisabled:
      "Offline paste is turned off in Rate sources settings. Ask an admin to enable it.",
    pasteParseFailed:
      "We couldn't read a clear amount from that paste. Check the text and try again.",
    notPendingReview: "Only items pending review can be approved or rejected.",
    notSelectable:
      "Only a priced accommodation rate on this trip can be selected.",
    searchFailed: "Rate search failed. Try again.",
    liveRatesUnavailable:
      "Live rates aren't available right now. Paste a supplier quote, or try a hotel I can price.",
    sabreNoHotelCode:
      "I don't have live rates for this hotel yet. Paste a supplier quote, or try another hotel I can price.",
    /**
     * Guide / Preferred hotel with no contract sheet and no live supplier code.
     * Not sold-out — rates were never loaded for shopping.
     */
    preferredNoRates:
      "I can recommend this hotel, but rates aren't loaded in Studio yet. Paste a supplier quote, or try a hotel I can price.",
    notOnSabre:
      "Not on Sabre — contact the hotel directly or paste a supplier quote.",
    sabreBadHotelCode:
      "I can't pull live rates for this hotel right now. Paste a supplier quote, or try another hotel.",
    /** Live GDS empty with no-inventory / WARN.0001-style signal. Nearby dates only when a later probe verifies them. */
    sabreNoAvailability:
      "No rates for these dates. Try another hotel, or paste a supplier quote.",
    /** Contracted shop when no active rate row covers the stay. */
    contractedStayNotCovered:
      "No contracted rate covers these dates. This is a season or data gap, not sold out.",
    /** Contracted shop when a season row does not cover every night. */
    contractedNightsNotCovered:
      "No contracted rate covers every night of this stay. This is a season or data gap, not sold out.",
    /** Refundable GDS row with no free-cancel deadline. */
    cancelRefundableNoDeadline:
      "Refundable. The free-cancel date was not confirmed.",
    sabreNoAvailabilityCrowded:
      "No rates for this party in one room — many hotels only sleep up to three. Try two rooms (confirm the guest split if there are children), a larger room type, or paste a quote.",
    /** rates_search when check-out is on or before check-in. */
    datesReversed:
      "Those stay dates are invalid or reversed. Check-out must be after check-in.",
    /** rates_search when check-in or check-out is missing or not YYYY-MM-DD. */
    datesInvalid:
      "Those stay dates are invalid. Use real check-in and check-out dates.",
    /** rates_search when check-in is 365 or more days from today. */
    stayTooFarAhead:
      "Live rates can be shopped up to 365 days ahead. Those dates are past that limit. Choose nearer dates, or paste a supplier quote.",
    /** rates_search when the stay is 365 or more nights. */
    stayTooLong:
      "Live rates can be shopped for stays under 365 nights. That stay is past that limit. Split the stay, or paste a supplier quote.",
    /** rates_search when rooms are 7 or more. */
    roomsOverLimit: (rooms: number) =>
      `Live rates can be shopped for up to 6 rooms. ${rooms} rooms is past that limit. Split the request, or paste a supplier quote.`,
    /** Live GDS empty when Sabre signals restricted / closed / not bookable. */
    sabrePropertyRestricted:
      "This hotel isn't offering live rates for that stay (restricted or closed). Try different dates, another hotel, or paste a supplier quote.",
    roomCountRequired:
      "How many rooms for this stay (e.g. 1 or 2)? Set rooms before searching rates — same as dates and party. Do not assume or invent a room count.",
    /** rates_search when destination is missing and no trip city can fill it. */
    rateSearchNeedDestination:
      "Cannot search rates yet — need the destination city. Ask the advisor once in plain text for the city. Do not invent a city. Do not call rates_search again until they answer.",
    /** rates_search on a multi-city trip when destination is omitted. */
    rateSearchNeedStayCity:
      "Cannot search rates yet — this trip has more than one city. Ask which stay city to shop. Pass that stay city on rates_search. Do not invent a city. Do not call rates_search again until they answer.",
    /** rates_search for a city that is on the trip more than once, without one stay's dates. */
    rateSearchWhichStay: (city: string, stays: string[]) =>
      `${city} is on this trip more than once: ${stays.join(" and ")}. Ask which stay to price, then search with that stay's check-in and check-out.`,
    /** rates_search on a trip with no stay city yet. */
    rateSearchNeedTripDestination:
      "Cannot search rates yet — this trip has no stay city. Ask for the destination city, or set the stays first. Do not invent a city.",
    roomCountThenStay:
      "After they answer, pass rooms on rates_search and trip_set_stays with that rooms value so the summary sidebar shows it.",
    roomCountThenSearch:
      "After they answer, pass rooms on rates_search. Do not create a trip or call trip_set_stays just to shop.",
    /** Used when party has kids / 4+ guests — suggest 2 without inventing. */
    roomCountSuggestFamily:
      "Families often need 2 rooms for live rates (many hotels only sleep about 3 in one room).",
    /** Used for odd/crowded adults-only parties. */
    roomCountSuggestCrowded:
      "With this party I'd often suggest 2 rooms — confirm 1 or 2.",
    sabreTimeout:
      "The rate search timed out. Try again, or paste a supplier quote.",
    sabreAuthFailed:
      "Live rates aren't signing in right now. Ask an admin to check credentials, or paste a supplier quote.",
    sabreFirewallBlocked:
      "Live rates are blocked right now. Try again shortly, or paste a supplier quote.",
    sabreUnavailable:
      "Live rates are temporarily unavailable. Try again shortly, or paste a supplier quote.",
    sabreBadRequest:
      "That rate search didn't go through. Check dates and party, or paste a supplier quote.",
    sabreRequestFailed:
      "The rate search failed. Try again, or paste a supplier quote.",
    sabreNoNegotiatedCodes:
      "No negotiated rate codes are set up yet, so special rates aren't available. Public rates may still show.",
    rateProgrammesUnknown: (names: string[]) =>
      names.length === 1
        ? `${names[0]} is not a configured partner programme, so that partner shop was skipped. Public rates may still show.`
        : `These partner programmes are not configured: ${names.join(", ")}. Those partner shops were skipped. Public rates may still show.`,
    sabreNoNegotiatedAvailability:
      "No special negotiated rates for these dates. Public rates may still be available.",
    sabrePriceCheckNoRateKey:
      "I can't recheck today's price for this room automatically. Search rates again for this hotel, or paste a quote.",
    sabrePriceCheckFailed:
      "Today's price check failed. Try again, search rates for this hotel, or paste a quote.",
    sabrePriceCheckRateGone:
      "This rate is no longer available at the price on file. Search rates again for this hotel and pick a room, or paste a quote.",
    rateBenefitsUnconfirmed:
      "Some rooms could not be confirmed for meal and partner benefits. Those GDS rows are marked unconfirmed. Do not treat shop benefit text as checked benefits.",
    noRatesFound:
      "No rates for these dates. Try another hotel, or paste a quote.",
    priceCheckRoomNotFound:
      "No matching hotel room was found on this trip to recheck. Name the hotel and room, add the room to the quote, or choose the client's room first.",
    priceCheckNeedStay:
      "Stay dates, rooms, and adults are needed to check this rate. On a research shop, pass those facts. On a trip, set the stay dates, rooms, and party first.",
    priceCheckGdsFirst:
      "Price-check that live rate before adding it to the quote. A contracted check is availability only. Pasted rates do not need a live check.",
    quotePlanRequired: (hotel: string, room: string, plans: string) =>
      `More than one ${room} rate is live at ${hotel}. Name the rate plan. Available plans: ${plans}.`,
    quotePlanMissing: (hotel: string, room: string, plans: string | null) =>
      plans
        ? `That ${room} plan is not live at ${hotel}. Available plans: ${plans}. Search rates again if none of those fit.`
        : `That ${room} plan is not live at ${hotel}. Search rates again for this hotel.`,
    priceCheckLiveRatesOff:
      "Live rates are switched off for this hotel, so it is priced from contracted or pasted rates only. Availability must be confirmed with the hotel directly.",
    priceCheckContractedResearch:
      "This is a contracted rate. Use the rates_search contract facts. A live price check is not used for contracted meal, cancel, tax, payment, benefits, or stay total.",
    priceCheckContractedAvailability:
      "This is a contracted rate. Cost stays as on file. The availability check does not change contracted meal, cancel, tax, payment, benefits, or stay total.",
    priceCheckAmbiguous:
      "Several rooms match that hotel and room. Include free cancel / non-refundable in the name, or pick the option id.",
    offlineQuoteRequired:
      "An offline quote is required for this destination. Paste the hotel email to continue.",
    /**
     * Multi-city gap: this stay has no live/shoppable path yet.
     * Ask paste early — do not wait until quote send.
     */
    pasteNeededForStay:
      "Rates aren't loaded for this stay yet. Paste a supplier quote now, or pick a hotel I can price, so the trip quote can be completed.",
    /** Options quote PDF / summary when a stay has dates but no priced rooms. */
    pricingPending:
      "Pricing to follow — paste a supplier quote or choose a hotel we can price.",
    /**
     * Named rates_search: live Hotel Search found several hotels for the typed name.
     * Advisor must pick the exact name before we shop.
     */
    openHotelAmbiguous:
      "Several live hotels match that name. Say the exact hotel name to pull rates, or paste a supplier quote.",
    roomOccupancySplitRequired:
      "Two or more rooms with children — confirm who sleeps in each room before searching (adults, children, and ages per room). Matching layouts (same counts in every room) or mixed layouts (e.g. 2 adults + child in one room, 1 adult in the other) both work once confirmed. Do not invent a split — or paste a hotel quote.",
    roomOccupancyUneven:
      "Confirm the guests in each room (adults and children per room). Live rates price mixed layouts as separate rooms and combine the totals. Or paste a hotel quote.",
    roomOccupancyInvalid:
      "That room split doesn't match the party. Each room needs at least one adult, and adults/children across rooms must add up to the trip party.",
    roomAdultsPerRoom:
      "Each room needs at least one adult. Adjust rooms or party, then search rates again.",
    childAgesRequired:
      "Ask for each child's age before searching family rates. Do not invent ages.",
    roomOccupancyNotDivisible:
      "This party doesn't divide evenly across those rooms. Confirm who sleeps in each room (e.g. 2 adults + child in one room and 1 adult in the other), change the room count, or paste a hotel quote — do not invent a split.",
    sabreMultiOccupancyPartial:
      "No live rates for one of the room setups in this split. Try different room types, change who sleeps where, or paste a hotel quote.",
    contractedOccupancyNoFit:
      "No contracted room fits this party for the rooms requested. Try more rooms, a larger room type, different dates, or paste a quote.",
    contractedOccupancyNoFitCrowded:
      "No contracted room fits this party in one room. Try two rooms, a larger category, or paste a quote.",
    /** rates_get_snapshot when the open shop aged out past RATE_SHOP_DRAFT_MS. */
    shopExpired:
      "Those rates are no longer current. Want me to refresh rates for those hotels?",
    /** rates_get_snapshot when the shop was closed early (stay/party/hotel change). */
    shopCleared:
      "Prior rates were cleared after a trip change. Want me to search rates again?",
    /**
     * quote_add_options when stored offers are past the draft window and auto-refresh failed.
     * Prefer server recovery; this is the fallback soft prompt.
     */
    shopStaleForAdd:
      "Those rates look stale — let's refresh before adding to the quote. Call rates_search once for those hotels, then quote_add_options once with the same markup_percent or client_price (0% is fine). Do not invent prices or retry the failed add.",
    /**
     * quote_add_options when the open shop has rooms but hotel+room didn't match.
     * Agent must pass rate_ref — never blind-retry the same name-only add.
     */
    shopAddNotFound:
      "Couldn't match those rooms. Pass hotel, room, and rate_plan_name from the last rates_search, with the same markup. Do not retry the same hotel and room name alone.",
    quoteStayUnknown:
      "That stay is not on this trip. Pass a current stay leg_id from trip facts.",
    quoteStayIndexUnknown:
      "That stay index is not on this trip. Use stay 1 for the first stay, or pass leg_id from trip facts.",
    quoteStayMismatch: (hotel: string) =>
      `${hotel} was shopped for a different stay. Pass that stay's leg_id with the rate_ref.`,
    /** quote_add_options by rate_ref when the stay dates changed after the search. */
    quoteRateOtherDates: (hotel: string, checkIn: string, checkOut: string) =>
      `That ${hotel} rate was searched for ${checkIn} to ${checkOut}, which is not that stay's dates. Search rates again for the stay.`,
    /** quote_add_options by rate_ref when the stay's rooms or guests differ from the search. */
    quoteRateOtherParty: (
      hotel: string,
      party: { rooms: number; adults: number; children: number },
    ) =>
      `That ${hotel} rate was searched for ${party.rooms} room(s), ${party.adults} adult(s) and ${party.children} child(ren), which is not what that stay has saved. Correct the stay's rooms and guests, or search rates again for the stay.`,
    quoteMixedPlanSeparate: (hotel: string) =>
      `${hotel}: these rooms have different plans. Search rates again and save each room with its own rate_ref.`,
    quoteOccupancyRoomsIncomplete: (hotel: string) =>
      `${hotel}: rooms with different guests need each room's own rate, covering every room, adult, and child on the stay. Do not mix those room rates with one combined stay rate.`,
    quoteOccupancyRateTwice: (hotel: string) =>
      `${hotel}: each room needs its own rate_ref. Do not reuse one room's rate for another room.`,
    quoteStayAmbiguous: (hotel: string) =>
      `Which stay is ${hotel} for? Pass leg_id from trip facts, or name the stay dates. This trip has more than one matching stay.`,
    quoteOptionAmbiguous: (hotel: string, room: string) =>
      `More than one quote room matches ${room} at ${hotel}. Pass that room's option_id or rate_ref from trip facts.`,
    quoteOptionIdUnknown:
      "That quote room is not on this trip. Pass option_id or rate_ref from the current trip facts.",
    /** Quote send when latest shop is older than RATE_SHOP_SEND_FRESH_MS. */
    shopTooOldToSend:
      "These rates aren't fresh enough to send. Search rates again before sending the quote.",
  },
  /** Short UI / chat cues after a rates table. */
  hint: {
    askRoomOrFullInfo:
      "Ask about any room — cancellation policy, deposit or guarantee amounts, amenities, meal plan, or other rate detail — if you need more than the table.",
    /** Nudge markup/sell in the same short window after rates appear. */
    askMarkupToAdd:
      "Say a markup % or sell in chat to add a room to the quote while these rates are still open.",
    /** When footer Payment lists only a few labeled rooms. */
    paymentVariesAskRoom:
      "Other rooms vary — ask for that room's payment detail.",
    /** Contracted nightly table: Cost / night is sheet, not stay÷nights. */
    contractedPricingSheet:
      "Cost / night is the contracted sheet for this search (villa × rooms). Stay cost is all-in, including required extras below when listed.",
    /** Studio rates_search when the same shop is reused and the table stays on screen. */
    shopReused:
      "Same dates, party and hotels as the last rate search — reused those rates. Rate table not shown again. For markup or sell only, use quote_add_options / quote_set_client_price; do not say you refreshed rates.",
    /** MCP rates_search when the same trip shop is reused. Host still briefs the shown rows. */
    mcpShopReused:
      "Same dates, party, and hotels as the last rate search. These are the stored confirmed shown rates. Brief the host rates table from these rows. Do not call quote tools or open a server PDF from this rates reply.",
  },
  /** Advisor heads-ups when rates still return (not hard failures). */
  warn: {
    /** quote_add_options when the live check returned a different cost than the search. */
    quotePriceMoved: (rows: string[]) =>
      `Cost changed since the search, and the quote uses the new cost: ${rows.join("; ")}.`,
    sabreChildPricingLimited:
      "Child ages were sent, but child pricing can be limited — confirm the child rate with the hotel before quoting.",
    sabreChildPricingIgnored:
      "Child pricing may not have been applied. Rates shown are likely adult-priced — confirm with the hotel before quoting. Use the returned room price as cost (do not invent a child add-on).",
    sabreMultiOccupancyShopped:
      "Mixed guest setups were priced as separate rooms. Same-plan stays are combined; each room also has its own rates when plans can differ. Booking may be two room reservations on one trip.",
    sabreShopWarning: (text: string) => `Shop note: ${text}`,
    contractedSeasonGap:
      "No contracted rate covers these dates. This is a season or data gap, not sold out. Ask to compare live rates, try other dates, or paste a supplier quote.",
    contractedDatesMissLive:
      "These dates are outside the contracted season. This is a season or data gap, not sold out. Live rates for these dates are below.",
    contractedDatesMissNoLive:
      "These dates are outside the contracted season. This is a season or data gap, not sold out.",
    contractedNightsMissLive: (stayNights: number, minNights: number) =>
      stayNights < minNights
        ? `This stay is ${stayNights} night${stayNights === 1 ? "" : "s"}. The contracted package needs at least ${minNights} nights. Live rates for these dates are below.`
        : `This stay is ${stayNights} night${stayNights === 1 ? "" : "s"}. The contracted package does not cover this stay length. Live rates for these dates are below.`,
    contractedNightsMissNoLive: (stayNights: number, minNights: number) =>
      stayNights < minNights
        ? `This stay is ${stayNights} night${stayNights === 1 ? "" : "s"}. The contracted package needs at least ${minNights} nights.`
        : `This stay is ${stayNights} night${stayNights === 1 ? "" : "s"}. The contracted package does not cover this stay length.`,
    liveRatesOff:
      "Live rates are switched off for this hotel. Availability must be confirmed with the hotel directly.",
    contractAvailabilityAvailable:
      "Live availability check: rooms came back for these dates. This does not guarantee the contracted room class is open. The hotel must still confirm.",
    contractAvailabilityUnavailable:
      "Live availability check: no rooms came back for these dates. This is not proof the hotel is full. Confirm with the hotel.",
    contractAvailabilityNotChecked: "Availability not checked.",
    taxAmountNotInStayCurrency: (taxCurrency: string, stayCurrency: string) =>
      `Tax amount was returned in ${taxCurrency}, not the stay currency ${stayCurrency}. Stay total stays in ${stayCurrency}. A missing tax amount does not mean there is no tax. Do not convert.`,
    feeAmountNotInStayCurrency: (feeCurrency: string, stayCurrency: string) =>
      `Fee amount was returned in ${feeCurrency}, not the stay currency ${stayCurrency}. Stay total stays in ${stayCurrency}. A missing fee amount does not mean there are no fees. Do not convert.`,
    taxFeeSplitUnconfirmed:
      "Stay total is the after-tax amount. Do not add tax on top of it. Tax and fees on this row do not add up to that stay total, so the tax and fee split was not confirmed.",
    freeNightOnRate:
      "This rate includes a free night. Nightly rates show 0.00 for that night when Sabre returned it.",
    contractedOccupancyUnknown:
      "Occupancy limits are not on file for some room categories — confirm max guests with the hotel before quoting.",
  },
  /** hotel_find shortlist notes (Trip Builder) — advisor-facing, no systems jargon. */
  find: {
    openGdsFilled:
      "Preferred hotels first; live options fill when coverage is thin (listed after preferred). Open picks can be priced with rates_search when a hotel code is on the shortlist.",
    openGdsEmpty:
      "Nothing strong enough live for this place — name a hotel or paste a quote.",
    namedOpenLive:
      "Live suggestion. This hotel can be priced now with rates_search.",
    namedOpenNeedCity:
      "Name the city so I can look this hotel up live.",
    /** Silent coverage_check: preferred empty — invite live suggest without saying none exist at all. */
    coverageNoPreferred:
      "No preferred hotels loaded yet for this place. Live options may still be available — ask if they want live suggestions, a hotel name, or a paste quote. Do not list hotel names on this turn.",
    /**
     * Silent coverage_check: guide hotels exist but none are shoppable.
     * Ask paste early for this stay (multi-city incomplete quote).
     */
    coveragePreferredNoRates:
      "Guide hotels are loaded for this place, but rates aren't shoppable yet. Ask for a paste quote now, or a hotel name you can price — do not list hotel names on this turn; do not wait until quote send.",
    atlasOnly:
      "Preferred hotels from the destination guide — none have rates loaded yet. Suggest names now; ask for a paste quote early for this stay (don't wait until send), or pick a hotel I can price.",
    mixed:
      "Shoppable hotels first; guide hotels fill the rest. Only call rates for shoppable picks, or paste a quote for the others.",
    shoppableOnly:
      "These hotels can be priced now with rates_search.",
  },
} as const;

/**
 * Advisor-facing ask when stay.rooms is unset before rates_search.
 * Suggests a likely count for families/crowded parties — never invents a value.
 */
export function roomCountAskForParty(input: {
  adults: number;
  children?: number;
  destination?: string | null;
}): string {
  const adults = Math.max(0, Math.floor(input.adults || 0));
  const children = Math.max(0, Math.floor(input.children ?? 0));
  const place = input.destination?.trim() || "this stay";
  const guests = adults + children;
  const base = `How many rooms for ${place} — 1 or 2?`;

  if (children > 0 || guests >= 4) {
    return `${base} ${rateMessages.error.roomCountSuggestFamily}`;
  }
  if (adults >= 3 && adults % 2 !== 0) {
    return `${base} ${rateMessages.error.roomCountSuggestCrowded}`;
  }
  return `${base} Set rooms before searching rates — same as dates and party.`;
}

/** Map rate_source_code → advisor-facing label (supplier-agnostic). */
export function rateSourceLabel(
  code: string | null | undefined,
): string {
  switch (code) {
    case "offline_contracted":
      return rateMessages.source.offline_contracted;
    case "gds_negotiated":
      return rateMessages.source.gds_negotiated;
    case "gds_public":
      return rateMessages.source.gds_public;
    case "ota_bedbank":
      return rateMessages.source.ota_bedbank;
    case "wholesale":
      return rateMessages.source.wholesale;
    case "offline_manual":
      return rateMessages.source.offline_manual;
    default:
      return rateMessages.source.unknown;
  }
}

/**
 * Connector Rate column. A real programme name wins so the advisor sees
 * that programme instead of Regular / Free cancel.
 */
export function mcpRateKindLabel(input: {
  programme?: string | null;
  prepaid?: boolean | null;
  payment_timing?: string | null;
  package_rate?: boolean | null;
  refundable?: boolean | null;
  cancel_deadline?: string | null;
}): string {
  const programme = input.programme?.trim();
  if (programme) return programme;
  if (
    input.prepaid === true ||
    input.payment_timing?.trim().toLowerCase() === "prepaid"
  ) {
    return rateMessages.mcpRateKind.prepaid;
  }
  if (input.package_rate === true) return rateMessages.mcpRateKind.package;
  if (input.refundable === true && Boolean(input.cancel_deadline?.trim())) {
    return rateMessages.mcpRateKind.free_cancel;
  }
  return rateMessages.mcpRateKind.regular;
}

/** Meal scan order: Room only, Breakfast, Half board, Full board, All inclusive. */
export function mcpRateMealOrder(meal: string | null | undefined): number {
  const text = meal?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
  if (!text || text === "ro" || text === "room only") return 0;
  if (text === "breakfast" || /\bbreakfast\b/.test(text)) return 1;
  if (/\bhalf[\s-]?board\b/.test(text)) return 2;
  if (/\bfull[\s-]?board\b/.test(text)) return 3;
  if (/\ball[\s-]?inclus/.test(text)) return 4;
  return 5;
}

/** Table order: Regular, Free cancel, Programme, Package, Prepaid. */
export function mcpRateKindOrder(kind: string | null | undefined): number {
  const value = kind?.trim() ?? "";
  if (value === rateMessages.mcpRateKind.regular) return 0;
  if (value === rateMessages.mcpRateKind.free_cancel) return 1;
  if (value === rateMessages.mcpRateKind.package) return 3;
  if (value === rateMessages.mcpRateKind.prepaid) return 4;
  return value ? 2 : 0;
}

/**
 * Advisor Rate column. Programme name wins, then public / contracted / other source.
 * Package and prepaid stay on the same cell.
 */
export function mcpRateTableLabel(input: {
  programme?: string | null;
  rate_source_code?: string | null;
  package_rate?: boolean | null;
  prepaid?: boolean | null;
  payment_timing?: string | null;
}): string {
  const programme = input.programme?.trim();
  const prepaid =
    input.prepaid === true ||
    input.payment_timing?.trim().toLowerCase() === "prepaid";
  let base: string;
  if (programme) {
    base = rateMessages.mcpRateTable.partner(programme);
  } else if (input.rate_source_code === "gds_negotiated") {
    base = rateMessages.mcpRateTable.partnerRate;
  } else if (input.rate_source_code === "gds_public") {
    base = rateMessages.mcpRateTable.public;
  } else if (input.rate_source_code === "offline_contracted") {
    base = rateMessages.mcpRateTable.contracted;
  } else {
    base = mcpRateSourceLabel(input.rate_source_code);
  }
  const extras: string[] = [];
  if (input.package_rate === true) extras.push(rateMessages.mcpRateKind.package);
  if (prepaid) extras.push(rateMessages.mcpRateKind.prepaid);
  return extras.length > 0 ? `${base} · ${extras.join(" · ")}` : base;
}

/** Connector label for where a rate came from. Studio labels stay supplier-agnostic. */
export function mcpRateSourceLabel(
  code: string | null | undefined,
): string {
  switch (code) {
    case "offline_contracted":
      return rateMessages.mcpSource.offline_contracted;
    case "gds_negotiated":
      return rateMessages.mcpSource.gds_negotiated;
    case "gds_public":
      return rateMessages.mcpSource.gds_public;
    case "ota_bedbank":
      return rateMessages.mcpSource.ota_bedbank;
    case "wholesale":
      return rateMessages.mcpSource.wholesale;
    case "offline_manual":
      return rateMessages.mcpSource.offline_manual;
    default:
      return rateMessages.mcpSource.unknown;
  }
}
