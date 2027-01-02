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
    description: "The journey in travel order. Change the plan in Trip Builder.",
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
  quoteEmpty: "No saved quote yet. Save one from Claude.",
  savedQuote: {
    title: "Saved quote",
    description: "What the client reads. Cost and markup stay on the team side.",
    clientEyebrow: "Client quote",
    saved: "Saved",
    sent: "Sent",
    notSent: "Not marked as sent",
    booked: "Booked",
    extras: "Extras",
    notes: "Notes",
    quoteTotal: "Quote total",
    teamTitle: "Team only: cost and markup",
    teamHint: "Our cost, markup, and last price check.",
    teamRoom: "Room",
    teamCost: "Cost",
    teamMarkup: "Markup",
    teamSell: "Client price",
    teamPlan: "Rate plan",
    teamCheck: "Price check",
    earlierTitle: "Earlier versions",
    earlierHint: "Open a version to read it. Restoring saves a copy as the newest.",
    version: "Version",
    outOfDate: "Out of date: trip has changed",
    outOfDateHint:
      "The dates, cities, guests, child ages, hotel, or stays changed after this quote was saved. Ask Claude for new prices and a new version, then mark it as sent.",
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
