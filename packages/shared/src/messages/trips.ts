/** Trip Builder trip shell + stay copy. */
export const tripMessages = {
  success: {
    listed: "Trips loaded.",
    created: "Trip created.",
    updated: "Trip saved.",
    staySaved: "Stay saved.",
    legAdded: "Stay added.",
    legUpdated: "Stay updated.",
    legRemoved: "Stay removed.",
    datesShifted: "Trip dates and stays moved.",
    quoteLoaded: "Quote loaded.",
    quoteSaved: "Quote draft saved.",
    quoteGenerated: "Quote PDF generated.",
    quoteSent: "Quote marked as sent.",
    waitingOnClient: "Trip marked waiting for a reply.",
    quoteReopened: "Quote reopened. The price is unlocked and the trip is back to building.",
    quoteAccepted:
      "Client said yes. The price is locked — book the hotel, then record it.",
    quoteAcceptedFromSavedQuote:
      "Client said yes. The price is locked — book the hotel, then record it under Saved quote.",
    tripConfirmed: "Trip ready for travel.",
    tripCancelled: "Trip cancelled.",
    paymentUpdated: "Client payment recorded.",
    chatListed: "Chat loaded.",
    chatSent: "Message sent.",
  },
  error: {
    savedQuoteMissing: "No quote is saved on this trip yet. Save the quote first.",
    roomNotOnQuote: "That room is not on the saved quote. Use a rate_ref from the saved quote.",
    bookNeedsSentQuote:
      "Mark the quote as sent first, so Studio knows which version the client accepted.",
    savedQuoteOutOfDate:
      "This quote is out of date, because the trip's dates, cities, guests, child ages, hotel, or stays changed after it was saved. Check prices for the new plan, save a new version, then mark it as sent.",
    quoteUnknownRate: (hotel: string, room: string) =>
      `${room} at ${hotel}: that rate is not saved on this trip. Search rates again, then save with the new rate_ref.`,
    quoteCostShown: (notes: string) =>
      `Not saved, because the client would see our cost. ${notes}. Write deposits and fees as a percentage, a number of nights, or an amount of the client price, then save again.`,
    quoteSaveConflict:
      "Another save of this quote finished first. Read the saved quote, then save again.",
    quoteVersionMissing: (version: number) =>
      `This trip has no saved quote version ${version}.`,
    quoteStayNeeded: (checkIn: string, checkOut: string) =>
      `Say which stay this room is for. ${checkIn} to ${checkOut} does not match exactly one stay on the trip.`,
    quoteBookedCostNeeded: (
      quoteCurrency: string,
      quoteCost: number,
      checkedCurrency: string,
      checkedCost: number,
    ) =>
      `The quote has our cost as ${quoteCurrency} ${quoteCost}, but the last price check found ${checkedCurrency} ${checkedCost}. Say which cost was booked, in ${quoteCurrency}.`,
    quoteAlreadyBooked: (room: string, hotel: string, reference: string) =>
      `${room} at ${hotel} is already recorded under ${reference}. Change it in Bookings.`,
    notFound: "We couldn't find that trip.",
    listFailed: "We couldn't load trips. Refresh and try again.",
    forbidden: "You can only open trips assigned to you.",
    pricingLocked:
      "Pricing is locked on this trip. Reopen the quote on the trip page before changing it.",
    clientRequired: "Choose a client before setting the stay.",
    travellersEmpty: "Add or remove at least one person.",
    hotelRequired: "Choose a hotel (or enter a hotel name) for the stay.",
    dateRange: "Check-out must be after check-in.",
    shiftDaysInvalid: "Move the trip by at least one day.",
    quoteWordingRequired: "Pass a quote title, a client note, or both.",
    quoteRemoveTargetRequired:
      "Pass option_id, rate_ref, or hotel and room to remove a quote option.",
    quoteEditTargetRequired:
      "Pass lines with id and text, delete_ids, or find and replace.",
    tripDatesRequired: "Set the full trip dates before adding a stay.",
    shiftConfirmedBooking:
      "A stay on this trip has a confirmed hotel booking. Amend it in Bookings first, then shift the trip.",
    legOutsideTrip:
      "That stay sits outside the trip dates. Keep every stay inside the trip.",
    stayOverlap:
      "Those nights overlap another stay. Confirm if that is intentional.",
    stayUnknown:
      "That stay is not on this trip. Pass a current stay leg_id from trip facts.",
    stayAmbiguous: (city: string) =>
      `Which stay in ${city}? Pass that stay's leg_id from trip facts, or unique stay dates. This trip has more than one matching stay.`,
    legsNotConfirmed:
      "List every stay first. Hotels are planned after the stay list is set.",
    legsAlreadySet: "The stays are already set. Plan the open stay.",
    legsRequired: "Add at least one stay before planning hotels.",
    propertyNotFound: "We couldn't find that hotel property.",
    quoteNotReady:
      "Finish client, stay, and a selected rate before generating the quote PDF.",
    quoteFileMissing: "No quote PDF is ready yet. Generate one first.",
    quoteStale:
      "The quote PDF is out of date. Generate it again before locking pricing.",
    quoteSendBlocked:
      "Generate a current quote PDF before sending it to the client.",
    quoteAcceptBlocked:
      "Send the current quote to the client before marking it accepted.",
    statusNotEnabled:
      "This status isn't set up in the database yet. Ask an admin to apply the latest migration.",
    waitingBlocked:
      "Generate a current quote PDF before marking the trip waiting on the client.",
    tripClosed: "This trip is cancelled.",
    tripClosedEdit: "This trip is cancelled, so it can't be changed.",
    quoteAccepted:
      "The client accepted this quote. Reopen the quote on the trip page before changing it.",
    reopenBlocked: "Only an accepted quote can be reopened.",
    tripConfirmNeedsStays:
      "Confirm every hotel stay in Bookings (with the confirmation / PNR) before marking the trip ready for travel.",
    acceptedRoomOnly:
      "After the client accepts, only the client's chosen room can be re-priced. Reopen the quote on the trip page to change other rooms.",
    quoteGenerateFailed: "We couldn't generate the quote PDF. Try again.",
    optionsNotReady: "Add at least one room to the options quote first.",
    aiNotConfigured:
      "AI is not configured. Add ANTHROPIC_API_KEY to the environment.",
    aiFailed: "We couldn't get an AI reply. Try again.",
    replyInterrupted:
      "That reply was interrupted. Tap Continue to pick up where we left off.",
    replyTimedOut:
      "That reply hit the time limit. Tap Continue to keep going from where it stopped.",
    chatListFailed: "We couldn't load chat. Refresh and try again.",
    chatSendFailed: "We couldn't send that message. Try again.",
    agentBusy:
      "Still working on your last message… Wait a moment, then try again (or tap Continue if the reply stopped).",
    replyContinue: "Continue",
    agentNoApproval: "Nothing is waiting for approval on this trip.",
    agentActionUnavailable: "That action isn't available yet. Type what you need instead.",
    agentMemoryNotConfigured:
      "The new agent needs DATABASE_URL. Add it to the environment.",
  },
  /** Approval-card lines shown before a trip/quote action runs. */
  confirm: {
    quoteSendMissingTitleOrNote: "No title or closing note yet. Mark as sent anyway?",
    /** Partial multi-city quote — some stays still pending pricing. */
    quoteSendPricingPending:
      "Some stays still show pricing to follow. Mark as sent anyway?",
  },
  readiness: {
    partyStayMismatch:
      "Stay party does not match the travellers on this trip. Check adults and children before shopping or quoting.",
  },
} as const;
