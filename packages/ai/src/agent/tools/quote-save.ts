import {
  recordQuoteBookingSchema,
  restoreQuoteSchema,
  savedQuoteInputSchema,
  savedQuoteReadSchema,
} from "@pureluxe/shared";

import type { TeamQuoteHandlers } from "../types";

import { defineConnectorTool } from "./define-tool";
import { MCP_AUDIENCE } from "./tool-policy";

/** Claude writes the whole quote. Studio stores it. Not on the Trip Builder chat. */
export const quoteSaveTool = defineConnectorTool({
  name: "quote_save",
  description: "Save the whole quote as data.",
  schema: savedQuoteInputSchema,
  risk: "undo",
  // The same quote can be saved again after another version. Studio skips an exact repeat.
  repeatable: true,
  audienceAllowlist: MCP_AUDIENCE,
  mode: "write",
  progress: () => "Saving the quote…",
  run: (input, handlers) => handlers.saveQuote(input),
});

export const quoteGetTool = defineConnectorTool({
  name: "quote_get",
  description: "Read the saved quote on this trip.",
  schema: savedQuoteReadSchema,
  risk: "read",
  audienceAllowlist: MCP_AUDIENCE,
  mode: "read",
  progress: () => "Reading the saved quote…",
  run: (input, handlers) => handlers.getQuote(input),
});

export const quoteRestoreTool = defineConnectorTool({
  name: "quote_restore",
  description: "Go back to an earlier saved version of the quote.",
  schema: restoreQuoteSchema,
  risk: "undo",
  repeatable: true,
  audienceAllowlist: MCP_AUDIENCE,
  mode: "write",
  progress: () => "Going back to the earlier quote…",
  run: (input, handlers) => handlers.restoreQuote(input),
});

export const bookingRecordTool = defineConnectorTool({
  name: "booking_record",
  description: "Record a room the advisor has already booked from the saved quote.",
  schema: recordQuoteBookingSchema,
  risk: "undo",
  // A booking deleted in Studio can be recorded again. Studio skips an exact repeat.
  repeatable: true,
  audienceAllowlist: MCP_AUDIENCE,
  mode: "write",
  progress: () => "Recording the booking…",
  run: (input, handlers) => handlers.recordBooking(input),
});
