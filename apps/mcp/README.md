# @pureluxe/mcp

Thin AI connector door. Claude and ChatGPT will call this service. This app speaks MCP protocol, login, and allowlists. It does not own trip, quote, rate, or tool-definition logic.

Stage B is an empty HTTP server. Full MCP tools, OAuth, and audit land in Phase 1.

## Layout

```
apps/mcp/
├── src/
│   ├── server.ts          # process entry (GET /healthz today)
│   ├── load-root-env.ts   # load repo-root .env / .env.local
│   ├── validation/        # MCP_PORT and later connector env
│   ├── oauth/             # Phase 1 — connector login
│   ├── policy/            # Phase 1 — role × door allowlists
│   └── audit/             # Phase 1 — tool_calls logging
├── package.json
└── README.md
```

Phase 1 adds `register-tools.ts` here. That file will bind `@pureluxe/ai` tool defs to `@pureluxe/domain` handlers. It will not copy trip logic.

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

Default URL: [http://localhost:3010/healthz](http://localhost:3010/healthz)

Optional root `.env.local`:

```bash
MCP_PORT=3010
```

## Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Watch the skeleton server |
| `pnpm start` | Start the skeleton server |
| `pnpm typecheck` | `tsc --noEmit` |

From the monorepo root: `pnpm dev:mcp` and `pnpm start:mcp`.
