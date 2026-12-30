import { z } from "zod";

/** A room the advisor already booked, named by its rate on the saved quote. */
export const recordQuoteBookingSchema = z
  .object({
    rate_ref: z.string().uuid().describe("rate_ref of the booked room, from the saved quote."),
    confirmation_number: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .describe("The hotel's or Sabre's confirmation number, as the advisor gave it. Join several with a comma."),
    cost: z
      .number()
      .positive()
      .optional()
      .describe("Our booked cost for the whole stay and all rooms, only when it differs from the quote."),
    cancellation_deadline: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
      .optional()
      .describe("Free-cancellation date on the hotel's confirmation, when it differs from the quote."),
    leg_id: z
      .string()
      .uuid()
      .optional()
      .describe("The trip stay this room is for. Needed only when its dates match no stay or several."),
  })
  .strict();

export type RecordQuoteBookingInput = z.infer<typeof recordQuoteBookingSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const currency = z
  .string()
  .trim()
  .length(3)
  .transform((value) => value.toUpperCase());
const count = (min: number, max: number) => z.number().int().min(min).max(max);

const supplierQuoteSchema = z
  .object({
    text: z.string().trim().min(3).max(8000).describe("The supplier's message, word for word."),
    cost: z.number().positive().describe("Our cost for the whole stay and all rooms."),
    currency,
    check_in: day,
    check_out: day,
    rooms: count(1, 20),
    adults: count(1, 60),
    children: count(0, 40).default(0),
  })
  .strict()
  .refine((row) => row.check_out > row.check_in, "check_out must be after check_in.");

const quoteRoomSchema = z
  .object({
    rate_ref: z
      .string()
      .uuid()
      .optional()
      .describe("rate_ref of the chosen rate from rates_search, or from the saved quote."),
    supplier_quote: supplierQuoteSchema
      .optional()
      .describe("Only for a rate the advisor pasted from a supplier. Use instead of rate_ref."),
    room: text(200).describe("Room name as the client should read it."),
    guests: text(200).optional().describe("Who sleeps here, e.g. 2 adults."),
    meal: text(300).optional(),
    inclusions: z.array(text(500)).max(40).optional(),
    cancellation: text(1000).optional().describe("Cancellation terms for the client."),
    payment: text(1000).optional().describe("Payment terms for the client, without our cost."),
    notes: z.array(text(1000)).max(20).optional(),
    markup_percent: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe("Advisor's markup. Studio adds it to the saved cost."),
    client_price: z
      .number()
      .positive()
      .optional()
      .describe("Advisor's price for the whole stay and all rooms on this rate."),
    currency: currency.optional().describe("Only with client_price, when it is not the rate's currency."),
  })
  .strict()
  .refine((row) => Boolean(row.rate_ref) !== Boolean(row.supplier_quote), {
    message: "Pass rate_ref, or supplier_quote for a pasted rate. Not both.",
    path: ["rate_ref"],
  })
  .refine((row) => (row.markup_percent == null) !== (row.client_price == null), {
    message: "Pass markup_percent or client_price. Ask the advisor if neither was given.",
    path: ["client_price"],
  })
  .refine((row) => row.currency == null || row.client_price != null, {
    message: "currency goes with client_price only.",
    path: ["currency"],
  });

/** The whole quote, as Claude wrote it. Every field except the prices' source is client-facing. */
export const savedQuoteInputSchema = z
  .object({
    title: text(200),
    intro: text(4000).optional().describe("Opening note to the client."),
    hotels: z
      .array(
        z
          .object({
            hotel: text(200),
            city: text(120).optional(),
            about: text(4000).optional(),
            notes: z.array(text(1000)).max(20).optional(),
            rooms: z.array(quoteRoomSchema).min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    extras: z
      .array(
        z
          .object({
            title: text(200),
            details: text(4000).optional(),
            client_price: z.number().positive().optional(),
            currency: currency.optional(),
          })
          .strict()
          .refine((row) => (row.client_price == null) === (row.currency == null), {
            message: "Pass client_price and currency together.",
            path: ["currency"],
          }),
      )
      .max(20)
      .optional()
      .describe("Anything that is not a hotel room, e.g. transfers."),
    notes: z.array(text(2000)).max(20).optional().describe("Closing notes and terms for the client."),
  })
  .strict();

export type SavedQuoteInput = z.infer<typeof savedQuoteInputSchema>;

const quoteVersion = z.number().int().positive();

export const savedQuoteReadSchema = z
  .object({
    version: quoteVersion.optional().describe("An earlier version to read. Omit for the newest."),
  })
  .strict();

export type SavedQuoteReadInput = z.infer<typeof savedQuoteReadSchema>;

export const restoreQuoteSchema = z
  .object({ version: quoteVersion.describe("The earlier version to go back to.") })
  .strict();

export type RestoreQuoteInput = z.infer<typeof restoreQuoteSchema>;
