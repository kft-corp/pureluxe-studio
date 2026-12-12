import { tripMessages } from "@pureluxe/shared";
import { z } from "zod";

import type { TripFacts } from "../../types";

import { defineAgentTool } from "./define-tool";
import { STUDIO_AUDIENCE, TEAM_AUDIENCE } from "./tool-policy";

const hotelName = z.string().trim().min(2).max(120);
const roomName = z.string().trim().min(1).max(120);

/** Open the rebuilt options PDF when a change result includes a signed URL. */
function quotePreviewFromChange(result: unknown): { url: string } | null {
  if (!result || typeof result !== "object") return null;
  const row = result as { url?: unknown };
  return typeof row.url === "string" && row.url ? { url: row.url } : null;
}

const quoteOption = z
  .object({
    hotel: hotelName,
    room: roomName,
    markup_percent: z.number().min(0).max(100).optional(),
    client_price: z.number().min(0).optional(),
    currency: z.string().trim().length(3).optional(),
    rank: z.number().int().min(1).max(20).optional(),
    /**
     * From rates_search room.rate_ref. Required when two rooms share a name
     * (e.g. Twin non-refund + Twin free cancel) so each maps to a distinct offer.
     */
    rate_ref: z.string().uuid().optional(),
    /**
     * Stay this room belongs to. Pass from trip facts when two stays share a city
     * (Tokyo 9–12 and Tokyo 15–19).
     */
    leg_id: z.string().uuid().optional(),
    /** 1-based stay order. Use when leg_id is not known. */
    stay_index: z.number().int().min(1).max(20).optional(),
  })
  .strict()
  .refine(
    (row) => row.markup_percent != null || row.client_price != null,
    "Each option needs a markup_percent or client_price.",
  );

export const quoteAddOptionsTool = defineAgentTool({
  name: "quote_add_options",
  description: [
    "Add or update any number of rooms from any number of hotels on the options quote in one call, each with a markup percent or a client price.",
    "Use when the advisor names rooms and prices or markups together, e.g. \"Beach Villa at 30% and Water Villa at 25%, for all 3 hotels\", \"add the first two suggested rooms\", or \"make the Kihavah water villa 10% instead\".",
    "Pass absolute client prices exactly as stated — never multiply by the trip's room count or by nights, and never treat a figure as per-room unless the advisor said so. Pass percentage markups as markup_percent (0 is valid — sell equals cost). Every option needs markup_percent or client_price — ask if neither is given.",
    "When adding two rooms with the same name (e.g. Twin non-refundable and Twin free cancel), or when adding many / all rooms from a search, pass each room's rate_ref from the rates_search table so each maps to the right offer; without rate_ref, include cancel wording in room (\"Twin non-refundable\" / \"Twin free cancel\").",
    "Call once with every room in this message; do not call again for the same ask. Prefer rate_ref from trip facts Open rate offers / rates table whenever adding from the last shop.",
    "On a multi-stay trip, pass each option's leg_id from trip facts (or stay_index). Two stays in the same city need the stay id so rooms do not attach to the other stay. Keep using that stay id after a stay is renamed or re-dated.",
    "Read add_status on the tool result: ok / refreshed_and_added → done (Studio may have silently refreshed stale rates — tell the advisor briefly in plain language, never mention hours). need_markup → ask for % or sell. not_found → pass rate_ref from Open rate offers once (never blind-retry the same hotel+room name). stale_needs_refresh → relay soft prompt; on yes, rates_search once then quote_add_options once with the same markup from Pending. Never call this tool 2–3 times with the same failing payload.",
    "Markup or sell-only changes: use this tool (or quote_set_client_price) alone — never rates_search; the rate table must not reappear.",
    "Does NOT set the stay hotel — the hotel stays blank / options pending until the client accepts a room (quote_accept_and_select).",
    "Pass title and/or notes on this same call when the advisor set the quote title or client note with the rooms. quote_set_wording is only for wording with no room change.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Do not use to send the quote (quote_send) or to change only other PDF lines (quote_edit_lines).",
    "Returns a summary; the advisor gets Undo. Undo restores the previous quote rooms.",
  ].join(" "),
  schema: z
    .object({
      options: z.array(quoteOption).min(1).max(20),
      title: z.string().trim().min(1).max(200).optional(),
      notes: z.string().trim().min(1).max(4000).optional(),
    })
    .strict(),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Adding rooms to the quote…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.addQuoteOptions(
      {
        options: input.options.map((row) => ({
          hotel: row.hotel,
          room: row.room,
          markupPercent: row.markup_percent,
          clientPrice: row.client_price,
          currency: row.currency,
          rank: row.rank,
          rateRef: row.rate_ref,
          legId: row.leg_id,
          stayIndex: row.stay_index,
        })),
        title: input.title,
        notes: input.notes,
      },
      call,
    ),
});

export const quoteSetClientPriceTool = defineAgentTool({
  name: "quote_set_client_price",
  description: [
    "Set the absolute client price on one or more rooms already on the options quote, in one call.",
    "Use when the advisor gives a money amount for a room already on the quote. Do not use for a markup percent only (quote_add_options with markup_percent) or to add a new room (quote_add_options).",
    "Do not call rates_search with this — sell changes do not need a new rate search or rate table.",
    "Pass option_id or rate_ref from trip facts when two rooms share a name. If names match more than one room, ask which room — do not update both.",
    "Pass title and/or notes on this same call when the advisor also set the quote title or client note.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      prices: z
        .array(
          z
            .object({
              hotel: hotelName,
              room: roomName,
              client_price: z.number().min(0),
              currency: z.string().trim().length(3).optional(),
              option_id: z.string().uuid().optional(),
              rate_ref: z.string().uuid().optional(),
            })
            .strict(),
        )
        .min(1)
        .max(20),
      title: z.string().trim().min(1).max(200).optional(),
      notes: z.string().trim().min(1).max(4000).optional(),
    })
    .strict(),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Updating client prices…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.setQuoteClientPrices(
      {
        prices: input.prices.map((row) => ({
          hotel: row.hotel,
          room: row.room,
          clientPrice: row.client_price,
          currency: row.currency,
          optionId: row.option_id,
          rateRef: row.rate_ref,
        })),
        title: input.title,
        notes: input.notes,
      },
      call,
    ),
});

const quoteRemoveTarget = z
  .object({
    hotel: hotelName.optional(),
    room: roomName.optional(),
    option_id: z.string().uuid().optional(),
    rate_ref: z.string().uuid().optional(),
    option_rank: z.number().int().min(1).max(20).optional(),
  })
  .strict()
  .refine(
    (row) =>
      Boolean(row.option_id || row.rate_ref || (row.hotel && row.room)),
    "Pass option_id, rate_ref, or hotel+room.",
  );

function toRemoveTarget(row: z.infer<typeof quoteRemoveTarget>) {
  return {
    hotel: row.hotel,
    room: row.room,
    optionId: row.option_id,
    rateRef: row.rate_ref,
    optionRank: row.option_rank,
  };
}

export const quoteRemoveOptionTool = defineAgentTool({
  name: "quote_remove_option",
  description: [
    "Remove rooms from the options quote: one room, several, or every room (clear_all).",
    "Use when the advisor drops rooms, clears the quote options, or wants hotels cleared after rooms are gone.",
    "Always pass option_id from trip facts, or rate_ref from the rates table. Hotel and room are labels only.",
    "When two rooms share a name, remove by option_id so both are not deleted together. If names match more than one room, ask which room — do not remove both.",
    "Works on rooms that were the client's choice while the quote is still editable (not pricing-locked).",
    "To clear hotels on stays after rooms are gone, use trip_set_stays with hotel null — that also drops any rooms still labelled with that hotel.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Returns a summary; the advisor gets Undo. Undo restores the removed quote rooms.",
  ].join(" "),
  schema: z
    .object({
      hotel: hotelName.optional(),
      room: roomName.optional(),
      option_id: z.string().uuid().optional(),
      rate_ref: z.string().uuid().optional(),
      option_rank: z.number().int().min(1).max(20).optional(),
      options: z.array(quoteRemoveTarget).min(1).max(20).optional(),
      clear_all: z.boolean().optional().describe("true to remove every room on the options quote."),
    })
    .strict()
    .refine(
      (row) =>
        row.clear_all === true ||
        (row.options != null && row.options.length > 0) ||
        Boolean(row.option_id || row.rate_ref || (row.hotel && row.room)),
      "Pass clear_all, options, option_id, rate_ref, or hotel+room.",
    ),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "delete",
  progress: (input) =>
    input.clear_all ? "Clearing rooms from the quote…" : "Removing rooms from the quote…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.removeQuoteOption(
      {
        hotel: input.hotel,
        room: input.room,
        optionId: input.option_id,
        rateRef: input.rate_ref,
        optionRank: input.option_rank,
        options: input.options?.map(toRemoveTarget),
        clearAll: input.clear_all,
      },
      call,
    ),
});

export const quoteSetWordingTool = defineAgentTool({
  name: "quote_set_wording",
  description: [
    "Set the options quote title and/or closing note for the client PDF.",
    "Use when the advisor sets only the quote title or note. If rooms are also being added or re-priced, pass title and notes on quote_add_options or quote_set_client_price instead.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      title: z.string().trim().min(1).max(200).optional(),
      notes: z.string().trim().min(1).max(4000).optional(),
    })
    .strict()
    .refine((row) => row.title != null || row.notes != null, "Pass title and/or notes."),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Updating the quote wording…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.setQuoteWording({ title: input.title, notes: input.notes }, call),
});

export const quoteListLinesTool = defineAgentTool({
  name: "quote_list_lines",
  description: [
    "List the printable lines on the options quote PDF (title, rooms, inclusions, arrival, transfers, terms, note).",
    "Use before rewriting a specific line when you need its id. Header and footer are not listed and cannot change.",
    "Do not use to change lines (quote_edit_lines) or to open the PDF (quote_preview).",
  ].join(" "),
  schema: z.object({}).strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: () => "Reading the options quote…",
  run: (_input, handlers) => handlers.listQuoteLines(),
});

export const quoteEditLinesTool = defineAgentTool({
  name: "quote_edit_lines",
  description: [
    "Rewrite or delete specific client wording on the options quote PDF: board, inclusions, arrival, transfers, cancel/payment, notice, or other printable lines.",
    "Do not use on a bare \"update it\" when trip status / mark-as-sent is also plausible — ask which they mean first (founder #9).",
    "Call quote_list_lines first when you need ids. Pass lines with id and the full new text to rewrite; pass delete_ids (or lines with empty text) to remove a deletable line.",
    "Cannot delete titles, hotel/room names, prices, or letterhead — use quote_clear_section to wipe a whole section, quote_add_lines to append bullets.",
    "Use find+replace for the same words everywhere (e.g. \"10% SC\" → the long client sentence).",
    "For \"make What's included clear\" / plain English on a whole section, prefer quote_rewrite_section.",
    "Client-facing only: never put team cost, markup, booking codes or bank details on the PDF. Letterhead stays fixed.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Do not use for title/note only (quote_set_wording) or prices (quote_set_client_price). Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      lines: z
        .array(
          z
            .object({
              id: z.string().trim().min(1).max(120),
              text: z.string().max(2000),
            })
            .strict(),
        )
        .min(1)
        .max(40)
        .optional(),
      delete_ids: z.array(z.string().trim().min(1).max(120)).min(1).max(40).optional(),
      find: z.string().trim().min(2).max(200).optional(),
      replace: z.string().trim().min(1).max(500).optional(),
    })
    .strict()
    .refine(
      (row) =>
        (row.lines != null && row.lines.length > 0) ||
        (row.delete_ids != null && row.delete_ids.length > 0) ||
        (row.find != null && row.replace != null),
      "Pass lines with id and text, delete_ids, or find and replace.",
    ),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Updating the options quote wording…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.editQuoteLines(
      {
        lines: input.lines,
        delete_ids: input.delete_ids,
        find: input.find,
        replace: input.replace,
      },
      call,
    ),
});

const quoteListSection = z.enum([
  "inclusions",
  "extras",
  "arrival",
  "transfers",
  "shared",
]);

export const quoteAddLinesTool = defineAgentTool({
  name: "quote_add_lines",
  description: [
    "Add one or more bullets to a list section on the options quote PDF: inclusions, extras (This room), arrival, transfers, or shared (For every room).",
    "Use when the advisor wants a new line in What's included or similar. Pass hotel (and room for inclusions/extras) when more than one is on the quote.",
    "Cannot change letterhead, header, footer, or brand. Do not use to rewrite an existing line (quote_edit_lines) or clear a section (quote_clear_section).",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      lines: z
        .array(
          z
            .object({
              section: quoteListSection,
              text: z.string().trim().min(1).max(2000),
              hotel: hotelName.optional(),
              room: roomName.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(20),
    })
    .strict(),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Adding lines to the options quote…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.addQuoteLines(
      {
        lines: input.lines.map((row) => ({
          section: row.section,
          text: row.text,
          hotel: row.hotel,
          room: row.room,
        })),
      },
      call,
    ),
});

export const quoteClearSectionTool = defineAgentTool({
  name: "quote_clear_section",
  description: [
    "Remove every line in one options quote PDF section: inclusions, extras, arrival, transfers, shared, notice, notes, board, or terms.",
    "Use when the advisor wants a whole section gone (e.g. clear What's included, drop all transfers). Optional hotel or room narrows the scope.",
    "Letterhead, header, footer, and brand stay fixed. To delete one line only, use quote_edit_lines with delete_ids. To add lines, use quote_add_lines.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      section: z.enum([
        "inclusions",
        "extras",
        "arrival",
        "transfers",
        "shared",
        "notice",
        "notes",
        "board",
        "terms",
      ]),
      hotel: hotelName.optional(),
      room: roomName.optional(),
    })
    .strict(),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "delete",
  progress: () => "Clearing that section on the options quote…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.clearQuoteSection(
      {
        section: input.section,
        hotel: input.hotel,
        room: input.room,
      },
      call,
    ),
});

export const quoteRewriteSectionTool = defineAgentTool({
  name: "quote_rewrite_section",
  description: [
    "Expand known supplier codes on the options quote into clear client English (SC, GST, HB, green tax, seaplane). Hotel-specific lines keep their facts — do not invent prices or inclusions.",
    "Use when the advisor asks to make What's included, board, transfers, or the quote wording client-friendly — without naming each line.",
    "Do not use on a bare \"update it\" / \"fix it\" / \"do that\" when trip status or mark-as-sent is also plausible — ask which they mean first (founder #9).",
    "section inclusions = What's included; client_wording = inclusions + board + transfers + arrival + shared + terms + notice.",
    "Optional hotel or room narrows the scope. Letterhead stays fixed.",
    "PDF is rebuilt silently; call quote_preview only when the advisor asks to open it.",
    "Do not use for a single custom sentence the advisor dictated (quote_edit_lines) or title/note only (quote_set_wording).",
    "Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      section: z.enum([
        "inclusions",
        "board",
        "transfers",
        "arrival",
        "shared",
        "terms",
        "notice",
        "client_wording",
      ]),
      hotel: hotelName.optional(),
      room: roomName.optional(),
    })
    .strict(),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Rewriting quote wording for the client…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.rewriteQuoteSection(
      {
        section: input.section,
        hotel: input.hotel,
        room: input.room,
      },
      call,
    ),
});

export const quotePreviewTool = defineAgentTool({
  name: "quote_preview",
  description: [
    "Open the options quote PDF for the advisor (builds it when needed).",
    "Use when they ask to show, open, view, preview or regenerate the options quote.",
    "Quote edits rebuild the PDF silently (founder #4) — never ask \"shall I regenerate?\". Call this only when the advisor asks to open or check the PDF.",
    "Pass force true when they ask to regenerate.",
    "Review quote_review review_flags as PDF improvements. client_pdf_notes say which diet notes may appear on the client PDF. Passport and hotel-share status stay in trip readiness.",
    "Do not use to send the quote (quote_send). The browser opens the file; return a short confirmation.",
  ].join(" "),
  schema: z
    .object({
      force: z.boolean().optional().describe("true to rebuild even when the file already matches."),
    })
    .strict(),
  risk: "read",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "read",
  progress: (input) =>
    input.force ? "Rebuilding the options quote…" : "Opening the options quote…",
  quotePreview: quotePreviewFromChange,
  run: (input, handlers) => handlers.previewQuote({ force: input.force }),
});

export const ratesUsePastedQuoteTool = defineAgentTool({
  name: "rates_use_pasted_quote",
  description: [
    "Add a room from a pasted supplier quote when there is no contracted / shoppable rate.",
    "Use when the advisor pastes a supplier total, when rates_search returned preferred_no_rates / no_rates, or when a multi-city stay shows pricing pending.",
    "On multi-city trips pass city (or clear hotel name on that stay) so the paste attaches to the right leg — never guess the first stay.",
    "Returns a summary; the advisor gets Undo.",
  ].join(" "),
  schema: z
    .object({
      hotel: hotelName,
      room: roomName.default("Room"),
      paste_text: z.string().trim().min(3).max(8000),
      client_price: z.number().min(0).optional(),
      currency: z.string().trim().length(3).optional(),
      city: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .optional()
        .describe("Stay city on multi-city trips (e.g. Niseko) so the paste attaches to that leg."),
    })
    .strict(),
  risk: "undo",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Using the pasted quote…",
  quickReply: true,
  run: (input, handlers, call) =>
    handlers.usePastedQuote(
      {
        hotel: input.hotel,
        room: input.room,
        pasteText: input.paste_text,
        clientPrice: input.client_price,
        currency: input.currency,
        city: input.city,
      },
      call,
    ),
});

function sendConfirm(trip: TripFacts | null): string {
  const name = trip?.client?.display_name?.trim() || "the client";
  const base = `Mark quote as sent to ${name}?`;
  const pendingCities = (trip?.stays ?? [])
    .filter((stay) => stay.pricing_status === "pending")
    .map((stay) => stay.city.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (pendingCities.length > 0) {
    return `${base} Pricing still pending for ${pendingCities.join(", ")}. ${tripMessages.confirm.quoteSendPricingPending}`;
  }
  const title = trip?.quote?.title?.trim() ?? "";
  const notes = trip?.quote?.notes?.trim() ?? "";
  if (!title || !notes) {
    return `${base} ${tripMessages.confirm.quoteSendMissingTitleOrNote}`;
  }
  return base;
}

export const quoteSendTool = defineAgentTool({
  name: "quote_send",
  description: [
    "Mark the options quote as sent after the advisor already delivered it outside Studio (WhatsApp, email, etc.). Studio does not send WhatsApp or email.",
    "Use when they say \"I've sent it\", \"sent on WhatsApp\", \"emailed the quote\", or confirm the mark-sent card. Do not tell them to tap Confirm in chat (founder #19).",
    "Do not use when they only ask how to send or say \"send it\" / \"send the quote\" before delivering — then open the PDF with quote_preview if needed, show phone/email/WhatsApp from trip facts, and tell them to say \"I've sent it\" when done (trip page Update status → Quote sent is the backup).",
    "Partial multi-city quotes are allowed: stays with pricing pending still appear on the PDF as pricing to follow. Before send, if trip facts show pending stays, name those cities once and confirm they want to send a partial quote (or paste/price them first). Do not block send solely for pending stays.",
    "Do not use to add rooms (quote_add_options). Ensures the PDF is ready and sets status to quote_sent. Studio blocks send when rates aren't fresh enough — then rates_search again before retrying. Speak to the advisor in plain language (never mention hours or TTL). Returns a summary.",
  ].join(" "),
  schema: z.object({}).strict(),
  risk: "approval",
  audienceAllowlist: TEAM_AUDIENCE,
  mode: "write",
  progress: () => "Marking the quote as sent…",
  quickReply: true,
  confirm: (_input, trip) => sendConfirm(trip),
  run: (_input, handlers, call) => handlers.sendQuote(call),
});

const quoteSelectRoom = z
  .object({
    hotel: hotelName,
    room: roomName,
    /**
     * Required. From trip facts candidates (option_id).
     * Advisor may name the room in chat; resolve to this id from facts, then select by id only.
     * Works for same-named rooms that differ by cancel, meal, payment, or anything else.
     */
    option_id: z.string().uuid(),
  })
  .strict();

function toSelectFinalInput(input: z.infer<typeof quoteSelectRoom>) {
  return {
    hotel: input.hotel,
    room: input.room,
    optionId: input.option_id,
  };
}

export const quoteSelectFinalTool = defineAgentTool({
  name: "quote_select_final",
  description: [
    "Record the client's final room when the quote is already accepted (Client said yes / pricing locked / booking).",
    "Creates a pending hotel booking; Undo cancels it (or restores the previous room).",
    "Always pass option_id from trip facts for the chosen room. Hotel and room are labels only — selection uses option_id.",
    "When the advisor names a room: match it against trip facts candidates (meal, cancel, payment, rank), pick that candidate's option_id. If two still fit, ask one short clarifying question — never remove another option to force a match.",
    "Use when status is already booking / pricing locked. If not yet accepted, use quote_accept_and_select instead.",
    "Do not use to send the quote (quote_send), add rooms (quote_add_options), or change prices. The room must already be on the quote.",
    "Studio adds a price-recheck line to the summary: live GDS → today's check (may update cost); contracted/pasted → no live recheck needed. Include that outcome.",
    "Runs immediately with Undo — no Confirm card. Returns a summary.",
  ].join(" "),
  schema: quoteSelectRoom,
  risk: "undo",
  audienceAllowlist: STUDIO_AUDIENCE,
  mode: "write",
  progress: () => "Recording the client's room…",
  quickReply: true,
  run: (input, handlers, call) => handlers.selectFinal(toSelectFinalInput(input), call),
});

function acceptAndSelectConfirm(input: { hotel: string; room: string }, trip: TripFacts | null): string {
  const name = trip?.client?.display_name?.trim() || "the client";
  return `Mark ${name} as accepted and book ${input.room} at ${input.hotel}?`;
}

export const quoteAcceptAndSelectTool = defineAgentTool({
  name: "quote_accept_and_select",
  description: [
    "Mark Client said yes (accept) and record their room in one step. Sets the stay hotel to that room's hotel.",
    "Always pass option_id from trip facts for the chosen room. Hotel and room are labels only — selection uses option_id.",
    "When the advisor names a room: match it against trip facts candidates (meal, cancel, payment, rank), pick that candidate's option_id. If two still fit, ask one short clarifying question — never remove another option to force a match.",
    "Use when the advisor says the client wants to book a named room / option — e.g. \"Aarav wants the water villa\", \"they chose option 2\", \"client went with Kihavah\".",
    "Do not send them to the trip page to accept. Prefer this over quote_select_final when not yet accepted.",
    "When already accepted / pricing locked, quote_select_final is enough. Do not use to send the quote (quote_send) or add rooms.",
    "Studio adds a price-recheck line to the summary: live GDS → today's check (may update cost); contracted/pasted → no live recheck needed. Include that outcome.",
    "Shows a Confirm card first. Returns a summary.",
  ].join(" "),
  schema: quoteSelectRoom,
  risk: "approval",
  audienceAllowlist: STUDIO_AUDIENCE,
  mode: "write",
  progress: () => "Accepting and recording the room…",
  quickReply: true,
  confirm: (input, trip) => acceptAndSelectConfirm(input, trip),
  run: (input, handlers, call) =>
    handlers.acceptAndSelect(toSelectFinalInput(input), call),
});
