import { z } from "zod";

/** Host-selected place brief. Atlas no longer guesses this from a free-text query. */
export const PLACE_NOTE_TOPICS = [
  "when",
  "where",
  "when_and_where",
  "overview",
  "visa",
  "itinerary",
  "restaurants",
  "activities",
  "experiences",
  "neighbourhood",
  "length",
  "money",
  "etiquette",
  "getting",
  "hotel",
] as const;

export type PlaceNoteTopic = (typeof PLACE_NOTE_TOPICS)[number];

export const placeNoteTopicSchema = z.enum(PLACE_NOTE_TOPICS);

export const PLACE_NOTE_SCOPES = ["city", "country"] as const;
export type PlaceNoteScope = (typeof PLACE_NOTE_SCOPES)[number];
export const placeNoteScopeSchema = z.enum(PLACE_NOTE_SCOPES);

export const PLACE_SHORTLIST_BASES = ["client", "ask", "dates", "default"] as const;
export type PlaceShortlistBasis = (typeof PLACE_SHORTLIST_BASES)[number];
