/** MCP connector copy — safe to show advisors or return in tool results. */
export const mcpMessages = {
  success: {
    pong: "PureLuxe connector is ready.",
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
      "Pass trip_id from trip_create, trip_open, or history_search_trips.",
    clientIdRequired:
      "Pass client_id from client_search.",
    metricsWindowInvalid:
      "Use dates as YYYY-MM-DD, with from on or before to, and a window of 90 days or fewer.",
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
  quotePdf: {
    defaultTitle: "Hotel options",
    greeting: (name: string) => `Dear ${name},`,
    greetingGeneric: "Hello,",
    intro: (dates: string) => `Here is your hotel proposal for ${dates}.`,
    introGeneric: "Here is your hotel proposal.",
    stayLine: (city: string, hotel: string, room: string) =>
      city ? `${city}: ${hotel}, ${room}` : `${hotel}, ${room}`,
    mealLine: (meal: string) => `Meal plan: ${meal}`,
    cancelLine: (cancel: string) => `Cancellation: ${cancel}`,
    dietLine: (diets: string) => `We have noted this dietary request: ${diets}`,
    mobilityLine: (note: string) => `We have noted this mobility request: ${note}`,
    close: "Prices are subject to availability until the stay is booked.",
  },
} as const;
