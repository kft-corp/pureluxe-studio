# @pureluxe/mcp

Thin AI connector door. Claude calls this service. This app speaks MCP protocol, login, and allowlists. It does not own trip, quote, rate, or tool-definition logic.

The connector is a locked door: Express HTTP server, Google OAuth, default deny, audit, quotas, and the registered tools. Sign-in and tool calls use live Studio role grants. After `team_mcp.read`, each tool also needs the matching Studio grant (`clients.read`, `trips.read`, `bookings.read`, `knowledge.read`, `rates.search`, `trip_builder.read`, `trip_builder.write`).

Identity: `ping`, `list_my_access`. `list_my_access` returns the versioned advisor skill. Claude should call it after connecting and follow that skill for the rest of the chat.

The same skill is also available as prompt `advisor_skill`, resource `pureluxe://skills/advisor`, and server instructions. Skill text lives in `@pureluxe/ai`. Version `ADVISOR_SKILL_V1.15` is the travel-agent planner: client, trip, stays, hotels, rates when asked, quote, then the PDF link. After every step, Claude adds one Heads-up at once when the tool JSON has an issue that can change the next decision. A suggest-hotels ask lists the hotel_find shortlist; rates_search runs when they ask for rates. Hotel and rate replies are a senior-advisor briefing with a markdown table the advisor can scan: first 5 hotels, then one rate row per grouped room rate. The same Room name repeats for meal, cancel, programme, and prepaid changes. Rate comes from `rate_kind`. Meal stays in Meal. Cost is net. Regular first, then the other kinds of rate, then cheaper meals. When a client is selected, hotel, room, activity, and restaurant results include client fit and mismatch. When no client is selected, the list is general. After the options PDF is ready or rebuilt, the tool returns the PDF url and a quote review so the advisor can open it immediately. Claude reads the full tool JSON and briefs every hotel, room, distinct rate, meal, cancel, payment, inclusion, place note, activity, restaurant, and quote review line. Rate source is named in advisor words. Cost and Sell stay distinct. Quote accept, room select, booking, and payment stay in Studio.

Each MCP tool returns the full structured JSON for that action, with an output schema the host can read. Recoverable misses such as a missing trip, invalid dates, no matching client, or a locked quote return MCP tool-error JSON with `ok: false`, `status`, `error`, and `next_step`, so Claude can brief the advisor and suggest the next step. Login, grant, rate-limit, and unexpected 500 failures stay MCP errors with a plain error message. `trip_get` returns the saved trip plus stage, next step, and readiness. `rates_search` returns every distinct room rate with `rate_kind`, `rate_source_label`, programme when present, meal plan, bed, view, taxes, fees, extras, refundable, cancel deadline, payment, guarantee, occupancy, nightly split, plan text, commission, `upgrade_delta`, `rate_ref`, `client_fit`, and `recommended_for_client`, plus `rooms` grouped by room label with every rate under that room, `hotel_facts` including hotel cancel/guarantee/deposit text, and `compare_planning` with cheapest overall and cheapest refundable. Claude tables every grouped rate row and repeats the same Room name for meal, cancel, programme, and prepaid changes. `rate_kind` is Regular, Free cancel, the programme name, Package, or Prepaid. Meal stays in Meal. `rates_price_check` returns whether the price moved, the difference, and confirmed meal, cancel, guarantee, inclusions, and nightly split. Rate access codes, RateKey, and BookingKey stay off the chat. `hotel_find` defaults to 10 hotels, omits internal scores, and ranks from the lead client when a trip is open: preferences, diet, mobility, and VIP/VVIP default hotel tier unless the advisor named a tier or hotel. Each hotel includes `client_fit`. `place_get_notes` takes `destination` and `topic`, not `query`. It returns structured `when`, `where`, `visa`, and experiences. Stay dates narrow the when-section. When a client is selected, neighbourhoods, cities, and experiences rank from party, diet, mobility, and preferences, and each ranked row includes `client_fit`. When no client is selected, pass `ask`, `adults`, and `children` when those stay needs are known. Country city lists come from stored cities and itinerary templates, not a fixed route. `hotels` stays empty. Hotel shopping stays on `hotel_find`. `hotel_get` returns structured stay rules, transfers, markets, benefits, extras, and blackouts. Claude restyles the advisor reply from that JSON. Studio Trip Builder keeps its own short chat copy and UI cards.

Metrics: `connector_metrics` reads baseline numbers from `tool_calls` and trips for a date window (default last 7 days, max 90). It returns tool-call count, trips created, share planned on the connector, quotes opened, average minutes from the first trip-scoped call to the first quote PDF, and average successful tool calls to that first quote. First-week figures can be noisy. There is no second audit log.

Team habit: plan real daily trips on the connector. After connecting, call `ping`, then `list_my_access`, then keep `trip_id` for later trip, rate, and quote tools. Check `connector_metrics` once a week.

Lookups: `client_search`, `client_get`, `client_list`, `history_search_trips`, `history_search_bookings`, `history_get_booking`, `hotel_find`, `hotel_get`, `place_get_notes`.

Trip shape: `trip_create`, `trip_open`, `trip_get`, `trip_set_client`, `trip_set_travellers`, `trip_set_dates`, `trip_set_stays`, `trip_shift_dates`, `trip_undo`, `trip_propose_split`, `trip_remove_stay`. Trip-scoped calls take `trip_id` from create, open, or history.

Rates and quotes: `rates_search`, `rates_get_snapshot`, `rates_price_check`, `rates_use_pasted_quote`, `quote_add_options`, `quote_set_client_price`, `quote_set_wording`, `quote_list_lines`, `quote_edit_lines`, `quote_add_lines`, `quote_rewrite_section`, `quote_remove_option`, `quote_clear_section`, `quote_preview`, `quote_send`. `rates_search` returns every distinct room rate, grouped room rates with `rate_kind`, meal upgrades, cost, cancel, payment, inclusions, extras, hotel facts, rate source, and `rate_ref`. `rates_get_snapshot` returns the same room facts from the last shop. `rates_price_check` rechecks quoted rooms after the options quote, including rooms the client has not selected yet, and returns the live confirmed cost and terms. Whenever quote PDF data is created or rebuilt, the tool returns a signed PureLuxe URL plus `quote_review`. Claude gives that URL in the same reply so the advisor can open the PDF immediately, then rechecks the quoted rooms with `rates_price_check` and reviews title, note, printable lines, rooms, and `review_flags`. If markup or sell is missing, `quote_add_options` returns `add_status=need_markup` so the advisor can be asked once. The link expires; a later tool call returns a new one. PDF generation finds Source Sans under `apps/studio/assets/fonts` even when MCP starts from `apps/mcp`. A failed generate leaves the trip document out of date instead of stuck on Generating.

Stay Studio-only: `quote_accept_and_select`, `quote_select_final`, booking confirm / amend / cancel, payments, SQL, and passport or bank fields.

Express is the HTTP layer for this MCP app only. Studio stays on Next.js. MCP protocol handling stays in `@modelcontextprotocol/sdk`.

## Layout

```
apps/mcp/
├── src/
│   ├── server.ts          # Express entry: health, OAuth, /mcp
│   ├── load-root-env.ts   # load repo-root .env / .env.local
│   ├── validation/        # MCP env, secrets, personal-key bridge
│   ├── http/              # JSON helpers and request ids
│   ├── oauth/             # discovery, DCR, Google login, tokens, revoke
│   ├── auth/              # Bearer token → Studio member + live grants
│   ├── policy/            # team_mcp.read × tool grants, default deny
│   ├── audit/             # tool_calls logging
│   ├── quota/             # per-advisor rate limit
│   ├── mcp/               # Streamable HTTP transport, advisor skill prompt/resource
│   ├── tools/             # domain handler factory for one signed-in member
│   └── register-tools.ts  # @pureluxe/ai defs → @pureluxe/domain handlers
├── package.json
└── README.md
```

## Import rule

| This app may import | This app must never import |
|---|---|
| `@pureluxe/ai` | `apps/studio` |
| `@pureluxe/auth` | React / Next.js |
| `@pureluxe/db` | Sabre / pricing internals |
| `@pureluxe/domain` | A second copy of tool schemas |
| `@pureluxe/rates` | |
| `@pureluxe/shared` | |

Domain and `@pureluxe/ai` never import this app.

## Where new code goes

| Work | Put it here |
|---|---|
| Tool defs / skills | `packages/ai` |
| Trip / quote / propose logic | `packages/domain` |
| MCP protocol, OAuth, allowlists | `apps/mcp` |
| Approval UI | `apps/studio` |

## Run locally

From the repo root:

```bash
pnpm install
pnpm dev:mcp
```

Required root `.env.local` (see `.env.example`):

- `MCP_TOKEN_SECRET` — at least 32 characters
- `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` — needed when a signed-in tool writes audit
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — same Google app as Studio
- Add this Google redirect URI: `http://localhost:3010/oauth/google/callback`
- MCP OAuth does not need `STUDIO_SESSION_SECRET`
- Rate search uses the same Sabre env as Studio (`SABRE_BASE_URL`, `SABRE_EPR_USER`, `SABRE_EPR_PASS`, `SABRE_PCC`). Quote PDF uses the same storage env as Studio.
- Anthropic is not required on MCP. Claude is the host.

A public `MCP_PUBLIC_URL` must be `https://`. Local HTTP is allowed only on `localhost` / `127.0.0.1`.

Default URLs:

- Health: [http://localhost:3010/healthz](http://localhost:3010/healthz)
- MCP: `http://localhost:3010/mcp`

Optional short bridge for local inspectors:

```bash
MCP_ALLOW_PERSONAL_KEYS=true
MCP_PERSONAL_KEYS=[{"memberId":"<team-member-uuid>","key":"<32+-char-secret>"}]
```

Each key maps to one team member. Do not set `MCP_API_KEY` or any shared team key.

Unsigned `/mcp` calls return 401. An active Studio member can call the connector only when their role has `team_mcp.read`. Apply migration `044_team_mcp_permission.sql` before testing. Admin can grant or remove that permission in Team. Role grants are cached in the MCP process for 1 day. Login refreshes the cache from DB. Restarting MCP clears the cache.

OAuth clients, used auth codes, and revoked token ids live in process memory. Run one MCP instance. Restarting the process clears those maps; issued JWTs stay valid until they expire.

Production needs public HTTPS on port 443. Claude cannot use a laptop-only URL.

## Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Watch the MCP server |
| `pnpm start` | Start the MCP server |
| `pnpm typecheck` | `tsc --noEmit` |

From the monorepo root: `pnpm dev:mcp` and `pnpm start:mcp`.
