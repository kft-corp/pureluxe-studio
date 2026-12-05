# PureLuxe

This repository is a **pnpm monorepo** for PureLuxe. One brain, many doors.

| Door / package | Who it’s for | Status |
|---|---|---|
| **Studio** (`apps/studio`) | Advisors, ops, finance, admin — approvals, lists, trip work | **In progress now** |
| **MCP** (`apps/mcp`) | Claude / ChatGPT connector — thin AI door | **Skeleton (Phase 0)** |
| **Client** (`apps/client`) | Guests — later client door | **Planned for later** |
| **Workers** (`apps/workers`) | Reminders / outbound jobs | **Deferred to Phase 3** |

Shared brain code lives in `packages/`. Studio and MCP stay separate processes, but they call the same domain, tools, and database helpers.

---

## Tech stack

| Layer | Choice |
|---|---|
| App framework | Next.js (App Router) |
| UI | React 19 · Tailwind CSS 4 |
| Language | TypeScript |
| Workspace | pnpm (`apps/*`, `packages/*`) |
| Active packages | `@pureluxe/studio` → `apps/studio` · `@pureluxe/mcp` → `apps/mcp` |

---

## Prerequisites

- [Node.js](https://nodejs.org/) **20 or newer**
- [pnpm](https://pnpm.io/) **10** (this repo pins `pnpm@10.24.0`)

Install pnpm if needed:

```bash
npm install -g pnpm@10
```

---

## Getting started

From the repository root:

```bash
pnpm install
pnpm dev
```

Open **[http://localhost:3002](http://localhost:3002)** in your browser.

That’s enough to run the current Studio shell. Auth, database, and AI keys are not required until those features are wired up.

---

## Common commands

Run these from the **repo root**:

| Command | Description |
|---|---|
| `pnpm dev` | Start Studio in development mode |
| `pnpm dev:mcp` | Start the MCP skeleton (`GET /healthz` on port 3010) |
| `pnpm build` | Create a production build |
| `pnpm start` | Serve the production build |
| `pnpm start:mcp` | Start the MCP skeleton without watch |
| `pnpm lint` | Lint the Studio app |

`pnpm dev:studio` and `pnpm build:studio` are aliases for the same Studio targets. `pnpm dev` still starts Studio only.

---

## Repository layout

```
pureluxe-studio/
├── apps/
│   ├── studio/          # Admin door (Next.js)
│   ├── mcp/             # AI connector door (skeleton)
│   ├── workers/         # Phase 3 placeholder
│   └── client/          # Client app (future — not created yet)
├── packages/
│   ├── domain/          # Brain actions (@pureluxe/domain)
│   ├── ai/              # Tool defs, skills, prompts (@pureluxe/ai)
│   ├── db/              # Supabase client + queries (@pureluxe/db)
│   ├── auth/            # Sessions and later connector tokens
│   ├── rates/           # Rate Layer brain
│   └── shared/          # Messages, AppError, Zod
├── supabase/            # SQL migrations
├── docs/                # docs/studio · docs/client · product plan
├── .env.example         # Env var template (no secrets)
├── package.json         # Root scripts & workspace entry
└── pnpm-workspace.yaml  # Declares apps/* and packages/*
```

**Import rule:** doors (`apps/studio`, `apps/mcp`) may import `domain` / `ai` / `db` / `auth` / `rates` / `shared`. `@pureluxe/domain` and `@pureluxe/ai` never import apps.

---

## Environment variables

1. Copy the template when you start auth or database work:

   ```bash
   cp .env.example .env.local
   ```

2. Fill in values in `.env.local` only (never commit real secrets).

   Required for Studio sign-in:
   - `STUDIO_SESSION_SECRET` — random string, at least 32 characters
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` — local dev URI is `http://localhost:3002/api/auth/callback` (must match Google Cloud Console)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — see [supabase/README.md](./supabase/README.md)

   The Studio app loads this file from the **repo root** via `apps/studio/scripts/load-root-env.cjs` (used by `pnpm dev` / `build` / `start`). MCP loads the same root files and uses optional `MCP_PORT` (default `3010`).

---

## Documentation

| Doc | What it’s for |
|---|---|
| [docs/README.md](./docs/README.md) | Docs index (Studio + Client) |
| [Studio build brief](./docs/studio/build-brief.md) | What to build for Studio core modules |
| [Studio technical design](./docs/studio/technical-design.md) | Stack, APIs, schemas, build order |
| [Studio structure](./docs/studio/structure.md) | `apps/studio` folder scaffold |
| [Supabase setup](./supabase/README.md) | Migrations, tables, first admin |
| [Client docs](./docs/client/README.md) | Placeholder until Client phase |

---

## Current status

| Area | Status |
|---|---|
| Monorepo (pnpm workspaces) | Ready |
| Studio app (`apps/studio`) | Bootstrapped and runnable locally |
| MCP app (`apps/mcp`) | Skeleton server (`pnpm dev:mcp`, `/healthz`) |
| Client app (`apps/client`) | Not started — planned for a later phase |
| Shared packages (`packages/`) | `shared`, `db`, `auth`, `ai`, `rates`, and `domain` |
| Database (Supabase) | Apply SQL in dashboard through `043_phase0_foundations.sql` (see `supabase/README.md`) |

Next: Phase 1 MCP wiring. Studio stays the admin door. See the docs above for the full plan.
