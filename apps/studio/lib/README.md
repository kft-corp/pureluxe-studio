# Studio `lib/`

This folder is Studio door glue: route helpers, UI data shaping, and chat wiring.

Shared trip, quote, and propose logic belongs in `@pureluxe/domain`. Do not add a second brain here for MCP or chat.

| Put here | Move / keep out |
|---|---|
| Thin API adapters | Trip open / draft / quote actions (→ `@pureluxe/domain`) |
| Chat streaming and React-facing helpers | Tool schemas (→ `@pureluxe/ai`) |
| Page and form glue | DB queries (→ `@pureluxe/db`) |

Trip, stay, party, rate, quote, and agent-change brain lives in `@pureluxe/domain`. Studio imports that package directly.

Chat streaming stays here. Claude quote-edit stays in `lib/trip-builder/options-quote/options-quote-edit.ts`.

Client screens import types from `@pureluxe/domain` and runtime helpers from client-safe paths such as `@pureluxe/domain/intents`, `/price-math`, `/rate-search-pack`, `/trip-status`, `/trip-title`, `/booking-dates`, and `/booking-board-basis`. Client screens also import Studio helpers from leaf files such as `@/lib/bookings/booking-format`, not from mixed barrels that also export server writes.

`lib/trip-builder/index.ts` exports Studio chat and Claude quote-edit only.
