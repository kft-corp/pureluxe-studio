# OAuth

Connector login for Claude (and later ChatGPT).

- Discovery: `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`, and `/.well-known/oauth-authorization-server`
- Register: `POST /oauth/register` (dynamic client registration)
- Authorize: `GET /oauth/authorize` → Google sign-in
- Callback: `GET /oauth/google/callback`
- Token: `POST /oauth/token` (authorization_code + PKCE S256, refresh_token)
- Revoke: `POST /oauth/revoke`

Login maps to the same Studio `team_members` row. The team connector allows a Studio login role only when that role has `team_mcp.read`. Login reads grants from DB and caches that role’s permissions for 1 day. Later `/mcp` calls reuse the cache. Admin can grant or remove that permission in Team; a running MCP process may keep the old grants until the 1-day TTL or a restart.

Per-person keys are a short bridge (`MCP_ALLOW_PERSONAL_KEYS`). A shared team key is rejected at startup.

Keep trip, quote, and rate logic out of this folder.
