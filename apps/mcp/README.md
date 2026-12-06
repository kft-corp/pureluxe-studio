# @pureluxe/mcp

Thin AI connector door. Claude calls this service. This app speaks MCP protocol, login, and allowlists. It does not own trip, quote, rate, or tool-definition logic.

The connector is a locked door: Express HTTP server, Google OAuth, default deny, audit, quotas, and the registered tools (`ping`, `list_my_access`). Sign-in and tool calls use live Studio role grants. More trip, rates, and quote tools are added by registering them in the catalog.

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
│   ├── mcp/               # Streamable HTTP transport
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
