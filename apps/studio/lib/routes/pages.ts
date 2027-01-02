// Page URLs for links and router.push.
export const pageRoutes = {
  home: "/",
  login: "/login",
  tripBuilder: "/trip-builder",
  /** Open an assigned trip in Trip Builder. */
  tripBuilderTrip: (tripId: string) =>
    pageRouteWithSearch("/trip-builder", { trip: tripId }),
  bookings: "/bookings",
  booking: (bookingId: string) => `/bookings/${bookingId}`,
  bookingNew: "/bookings/new",
  clients: "/clients",
  clientNew: "/clients/new",
  clientsImport: "/clients/import",
  client: (clientId: string) => `/clients/${clientId}`,
  trips: "/trips",
  trip: (tripId: string) => `/trips/${tripId}`,
  /** Trip page section. The default advisor-path tab has no query. */
  tripTab: (tripId: string, tab: string) =>
    !tab || tab === "path"
      ? `/trips/${tripId}`
      : pageRouteWithSearch(`/trips/${tripId}`, { tab }),
  trainer: "/trainer",
  tasks: "/tasks",
  commissions: "/commissions",
  payments: "/payments",
  account: "/account",
  team: "/team",
  settings: "/settings",
  imports: "/imports",
  importBatch: (batchId: string) => `/imports/${batchId}`,
  hotels: "/hotels",
  hotel: (hotelId: string) => `/hotels/${hotelId}`,
  rates: "/rates",
  rate: (propertyId: string) => `/rates/${propertyId}`,
} as const;

// Path with query string, e.g. "/?auth=signed_in".
export function pageRouteWithSearch(
  path: string,
  params: Record<string, string>,
): string {
  const search = new URLSearchParams(params).toString();
  return search ? `${path}?${search}` : path;
}

// ?auth= values on the home page.
export const pageAuthParams = {
  signedIn: "signed_in",
} as const;
