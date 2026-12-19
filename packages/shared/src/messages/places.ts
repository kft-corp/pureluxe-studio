/** Advisor-facing place-notes copy. Domain and MCP return these lines; hosts do not invent them. */
export const placeMessages = {
  note: {
    notMatched: "Stored place notes are not on file for that name yet.",
    destinationRequired: "Pass destination as the city or country this ask is about.",
    hotelNameRequired: "Pass hotel_name when the topic is a hotel brief.",
    visaMissing: (country: string, passport: string) =>
      `Visa notes for a ${passport} passport are not on file for ${country} yet.`,
    whenMissing: (place: string) => `A best-time note is not on file for ${place} yet.`,
    whereMissing: (place: string) => `Where-to-stay notes are not on file for ${place} yet.`,
    experiencesMissing: (place: string) =>
      `Curated experiences or restaurants are not on file for ${place} yet.`,
    hotelMissing: (name: string) => `Place notes for ${name} are not on file yet.`,
    staySeasonHeadsUp: (place: string, when: string, watch: string) =>
      `Stay dates fall in ${place} ${when} — ${watch}`,
    stayLengthHeadsUp: (nights: number, ideal: string) =>
      `This stay is ${nights} night${nights === 1 ? "" : "s"}. Stored stay length is ${ideal}.`,
    airportArrival: (name: string, code: string) => `${name} (${code})`,
    chooseIfFamily: "Families on this stay.",
    chooseIfShopping: "Stays built around shopping.",
    chooseIfNightlife: "Food and evening plans.",
    chooseIfValue: "Value-minded stays.",
    chooseIfQuiet: "Quieter stays.",
    chooseIfFirstVisit: "A first stay in this city.",
    visaLeadTimeHeadsUp: (days: number, processing: string) =>
      `Travel starts in about ${days} day${days === 1 ? "" : "s"} — visa processing is typically ${processing}.`,
    generalBrief: "These notes are a general destination brief.",
    clientBrief: (name: string) => `Planning for ${name}.`,
    askShortlist: "Shortlisted for the stay needs in this ask.",
    visaPassportMissing: (country: string) =>
      `Visa notes for ${country} need a passport nationality. Select the client, or store a default passport on the knowledge base.`,
  },
} as const;
