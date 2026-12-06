# Policy

Role × door allowlists and default-deny.

The team connector allows door `team_mcp` when the signed-in role has `team_mcp.read`. Grants come from `studio_role_permissions`, the same matrix Studio uses. MCP caches those role grants for 1 day after the last DB read. Each registered tool also needs its own Studio permission.

Unknown door, missing grant, or unknown tool is forbidden. Confirm, cancel, pay, passport, and card stay forbidden on AI doors. Only registered tools run. Allowlisted names without a handler stay denied until they are wired.
