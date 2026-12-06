# @pureluxe/auth

Studio and guest auth — Google OAuth, sessions, sign-in gates. Server only.

## Layout

```
src/
├── validation/      # Zod env checks (Google client + Studio session secret)
├── errors/          # Auth errors with user-safe messages
├── oauth/           # Google sign-in URL + profile from code
├── session/         # iron-session cookie (Studio) + future connector token types
├── authorize/       # “Is this person allowed in Studio?”
└── index.ts         # public exports
```

## Usage

```ts
import {
  authorizeStudioSignIn,
  buildGoogleAuthUrl,
  getStudioSession,
} from "@pureluxe/auth";
import { messages } from "@pureluxe/shared";
```

User-facing copy lives in `@pureluxe/shared` (`messages`, `AppError`).

## Import rule

Doors may import `@pureluxe/auth`. This package never imports `apps/studio` or `apps/mcp`. Connector token types (`ConnectorTokenClaims`, `ConnectorActor`) and `authorizeMcpTeamSignIn` are here for MCP OAuth. Sign-in loads the Studio role’s grants from DB and caches them for 1 day. Later connector calls reuse that role permission cache. The team connector is allowed only when `team_mcp.read` is present. Trip logic stays in `@pureluxe/domain`.
