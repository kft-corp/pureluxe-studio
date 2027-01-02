/** Page titles and descriptions shared by each route and its loading skeleton. */
export const pageCopy = {
  home: {
    title: "Home",
    description: "Your starting point for trips, check-ins, and deadlines.",
  },
  clients: {
    title: "Clients",
    description: "Your guests — open a profile to plan their next stay.",
  },
  clientsImport: {
    title: "Import clients",
    description:
      "Upload PureLuxe_Clients.xlsx — preview Families and Clients, then apply.",
  },
  client: {
    title: "Client profile",
    description:
      "Preferences, household, and trips — ready for the next destination.",
  },
  bookings: {
    title: "Bookings",
    description: "Confirmed inventory — refs, deadlines, and follow-ups.",
  },
  trips: {
    title: "Trips",
    description:
      "Who is travelling, when, and whether the trip is still being planned.",
  },
  trip: {
    title: "Trip",
    description: "The journey in travel order, from the saved trip record.",
  },
  tripBuilder: {
    title: "Trip Builder",
    description: "Chat desk for hotel quotes — client, stay, rates, sell, quote.",
  },
  team: {
    title: "Team & Roles",
    description:
      "Invite teammates, manage access, and set what each role can do.",
  },
  account: {
    title: "Account",
    description:
      "View and update your profile, role, and team account details.",
  },
  imports: {
    title: "Data sync",
    description:
      "Sync Atlas hotels, rates, and clients from Excel. Preview, then apply.",
  },
  importBatch: {
    title: "Sync batch",
    description: "Counts and issues for one upload.",
  },
  hotels: {
    title: "Hotels & suppliers",
    description: "Atlas inventory — search, filter, and open a hotel.",
  },
  hotel: {
    title: "Hotel",
    description: "Overview, desk controls, rooms, contacts, and stay rules.",
  },
  rates: {
    title: "Rates & contracts",
    description: "Contracted properties — search, filter, and open commercial detail.",
  },
  rate: {
    title: "Property rates",
    description: "Overview, contracts, rate grid, and supplier codes.",
  },
} as const;

/** Sidebar chrome — travel desk actions and cues. */
export const sidebarCopy = {
  newTrip: "New trip",
  deskTag: "Travel desk",
} as const;

/** Trip detail section headings. */
export const tripDetailCopy = {
  tabsAria: "Trip sections",
  tabs: {
    path: "Advisor path",
    quote: "Saved quote",
    itinerary: "Itinerary",
    travellers: "Travellers",
    price: "Price",
    payment: "Payment",
  },
  pathEmpty: "The advisor path starts once this trip has a quote.",
  pathEmptyCancelled: "This trip is cancelled. There is no advisor path to follow.",
  itinerary: {
    title: "Itinerary",
    description: "Flights, hotels, and transfers in the order the guest travels.",
    empty: "No stays saved on this trip yet.",
    hotelUnset: "Hotel not booked yet",
    booking: "Booking",
  },
  travellers: {
    title: "Travellers",
    description: "People saved on this trip, with ages used for stays and quotes.",
    empty: "No travellers saved on this trip yet.",
    unnamed: "Unnamed traveller",
    ageMissing: "Age not set",
    age: (years: number) => (years === 1 ? "Age 1" : `Age ${years}`),
    lead: "Lead",
    adult: "Adult",
    child: "Child",
    infant: "Infant",
    confirmed: "Party confirmed",
    unconfirmed: "Party not confirmed",
    stayMismatch: (stay: string, named: string) =>
      `Stay guests: ${stay}. Named travellers: ${named}.`,
    adults: (count: number) => (count === 1 ? "1 adult" : `${count} adults`),
    children: (count: number) => (count === 1 ? "1 child" : `${count} children`),
    infants: (count: number) => (count === 1 ? "1 infant" : `${count} infants`),
  },
  path: {
    quoteOutOfDate:
      "The trip has changed. Check today's hotel prices, then save a new version of the quote.",
    quotePriceCheck:
      "Check today's hotel prices, then save the quote again. Mark Quote sent after that.",
    quoteSentSaved: "Mark Quote sent on this page after the client has it.",
    quoteSentPdf: "Mark Quote sent on this page after you deliver the PDF.",
    quoteResend:
      "The client has an earlier quote. Send this version, then mark Quote sent.",
    quoteStale:
      "The trip has changed. Save a current quote, then mark Quote sent.",
    clientYesSaved: "When they agree, mark Client said yes here, then book their hotel.",
    clientYesPdf: "When they agree, mark Client said yes here — then record their room.",
    clientWaitingSaved:
      "Follow up with the client, then mark Client said yes here, then book their hotel.",
    clientWaitingPdf:
      "Follow up with the client, then mark Client said yes here — then record their room.",
    amendBooked:
      "If a stay is already booked and needs a change, amend or cancel it in Bookings.",
    bookLive:
      "Check today's price, then book with the hotel or in Sabre. Enter the confirmation number under Saved quote.",
    bookContracted:
      "Book with the hotel, then enter the confirmation number under Saved quote. These rooms skip live recheck.",
    bookUnknown:
      "If any room is a live rate, check today's price first. Then book with the hotel or in Sabre and enter the confirmation number under Saved quote.",
    travelPrep: (count: number) =>
      `Clear travel prep first (${count} item${count === 1 ? "" : "s"}).`,
    updateQuote: "Update the saved quote",
    checkPrices: "Check live prices before sending",
    regenerateQuote: "Regenerate the options quote",
    sendThisVersion: "Send this version",
    followUp: "Follow up, then Client said yes",
  },
  quoteEmpty: "No saved quote yet. Save a quote for this trip.",
  documentsEmpty: "No quote file on this trip yet.",
  datesUnset: "Dates not set",
  documentsTitle: "Documents",
  documentsDescription: "Quote files saved on this trip.",
  documentStale: "Out of date · save a current quote",
  priceCheckNeeded: "Price not checked live. Check today's hotel prices, then save the quote again.",
  price: {
    title: "Team price",
    description: "Guests never see supplier cost or margin.",
    clientPrice: "Trip client price",
    quoteTotal: "Quote total",
    supplierCost: "Supplier cost",
    tripMargin: "Trip margin",
    tax: "Tax",
    currency: "Currency",
    pricing: "Pricing",
    pricingLocked: "Pricing locked",
    pricingOpen: "Pricing not locked",
    notSet: "Not set",
    costMixed: "Supplier cost is blank because stays use more than one currency.",
    costMissing: "Supplier cost is not set.",
    marginMixed: "Trip margin needs one currency for client price and supplier cost.",
    marginNoSell: "Trip margin needs the trip client price.",
    marginNoCost: "Trip margin needs supplier cost.",
    marginBeforeTax: "Tax is not stored on every stay, so trip margin may be before tax.",
    quoteGap: "Trip client price and quote total are different.",
    fromQuote: "This is the saved quote total. The trip client price is not set.",
    fromQuoteHint: "From saved quote",
  },
  payment: {
    title: "Client payment",
    description: "Record money taken offline. Studio does not collect payment.",
    clientPrice: "Trip client price",
    received: "Amount received from client",
    due: "Amount still due",
    currency: "Currency",
    status: "Payment status",
    quoteTerms: "Quote payment terms",
    notSet: "Not set",
    notRecorded: "Not recorded",
    currencyUnset: "Currency not set",
    pendingNeedsPrice: "Amount still due needs a trip client price.",
    amountInvalid: "Enter a number for the amount received from the client.",
    amountBlankKeeps: "Leave the amount blank to keep the recorded amount.",
    overpaid: (amount: string) => `Amount received is more than trip client price by ${amount}.`,
    paidMismatch: "Payment status is Paid, but money is still due or no amount is recorded.",
    partialMismatch: "Payment status is Partial, but no amount is recorded.",
    notStartedMismatch: "Payment status is Not started, but an amount is recorded.",
    edit: "Edit",
    cancel: "Cancel",
    save: "Save",
    saving: "Saving…",
    notStarted: "Not started",
    partial: "Partial",
    paid: "Paid",
    overdue: "Overdue",
  },
  recordMarksYes: "Saving this booking also marks that the client said yes.",
  restoreReopens: "If the client already has a quote, the trip goes back to Building until you send this version.",
  savedQuote: {
    title: "Saved quote",
    description: "What the client reads. Cost and markup stay on the team side.",
    saved: "Saved",
    sent: "Sent",
    notSent: "Not marked as sent",
    booked: "Booked",
    notBooked: "Not booked",
    extras: "Extras",
    notes: "Notes",
    quoteTotal: "Quote total",
    mixedCurrency: "Rooms use more than one currency, so there is no single total.",
    recordNeedsSent: "Mark Quote sent first, then record the booking.",
    recordOwnerOnly: "Only the trip owner can record a booking from this quote.",
    teamTitle: "Team only: cost and markup",
    teamHint: "Our cost, markup, source, last price check, and booking.",
    teamRoom: "Room",
    teamSource: "Source",
    teamCost: "Cost",
    teamMarkup: "Markup",
    teamSell: "Client price",
    teamPlan: "Rate plan",
    teamCheck: "Price check",
    teamBooked: "Booking",
    checkedToday: "Last check found",
    earlierTitle: "Earlier versions",
    earlierHint: "Open a version to read it. Restoring saves a copy as the newest.",
    version: "Version",
    outOfDate: "Out of date: trip has changed",
    outOfDateHint:
      "The dates, cities, guests, child ages, hotel, or stays changed after this quote was saved. Check today's prices, save a new version, then mark it as sent.",
  },
} as const;

/** Directory list section headings (unfiltered state). */
export const listSectionCopy = {
  clients: {
    title: "Traveller book",
    description: "Who you advise — open a guest to shape their next journey.",
  },
  bookings: {
    title: "Booking list",
    description:
      "Confirmed stays and flights — check refs, deadlines, and what needs follow-up.",
  },
  trips: {
    title: "Trip list",
    description:
      "Who is travelling, when, and whether the trip is still being planned.",
  },
  hotels: {
    title: "Hotel book",
    description: "Synced Atlas hotels — open one for overview and desk controls.",
  },
  rates: {
    title: "Property book",
    description: "Synced rates properties — open one for contracts and rates.",
  },
} as const;
