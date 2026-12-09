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
