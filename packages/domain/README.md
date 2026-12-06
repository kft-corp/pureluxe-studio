# @pureluxe/domain

Shared brain actions. Studio and MCP call this package. They do not keep a second copy of trip, quote, rate, or proposal logic.

Studio and MCP import these names directly. Chat streaming stays in Studio.

## Layout

```
src/
├── access/          # assigned trip, quote-open, cancelled, connector ping / list access / metrics, client fit
├── clients/         # active client check
├── trip/            # list, open, create, update, dates, status, readiness
├── stays/           # stay edits, Atlas stay, hotel contract facts
├── party/           # travellers, ages
├── rates/           # search, compare, attach, paste, price check
├── rate-helpers/    # property match, shop store, price math, hotel find
├── pricing/         # quote draft, commercials, hotel booking sync
├── options-quote/   # quote PDF, line edits, signed URL, quote review
├── actions/         # agent trip/quote changes
├── intents/         # pure message parsers (client-safe)
├── bookings/        # nights and board-basis helpers used by trip booking sync
├── types/           # brain handler types shared with @pureluxe/ai
├── proposals/       # change_requests placeholder; Phase 1 fills propose / review
└── index.ts
```

## Import rule

| This package may import | This package must never import |
|---|---|
| `@pureluxe/db` | `apps/studio` |
| `@pureluxe/rates` | `apps/mcp` |
| `@pureluxe/shared` | React / Next.js |
| PDFKit | `@pureluxe/ai` (tools stay in `packages/ai`) |

Doors may import domain. Domain never imports doors.

Studio injects Claude into `proposeOptionsQuoteEdit`. Domain does not call the model itself.

## What stays outside domain

| Work | Put it here |
|---|---|
| Chat streaming and React screens | `apps/studio` |
| Tool names, schemas, skills | `@pureluxe/ai` |
| DB reads and writes | `@pureluxe/db` |
| Rate Layer / Sabre | `@pureluxe/rates` |
| MCP protocol, OAuth, allowlists | `apps/mcp` |
| Rate source settings UI | `apps/studio/lib/rates/rate-sources-settings.ts` |

Do not add new shared trip logic only inside `apps/studio/lib`.

## Usage

```ts
import { getTripDetail, searchTripRates, generateOptionsQuotePdf } from "@pureluxe/domain";
import { isConfirmReply } from "@pureluxe/domain/intents";
import { formatRoomMoney } from "@pureluxe/domain/price-math";
import { isQuoteAccepted } from "@pureluxe/domain/trip-status";
import { displayTripTitle } from "@pureluxe/domain/trip-title";
import { nightsBetween } from "@pureluxe/domain/booking-dates";
import type { TripChange } from "@pureluxe/domain/brain";
```

Studio API routes stay thin adapters. MCP handlers stay thin adapters. Both call the same domain functions.
