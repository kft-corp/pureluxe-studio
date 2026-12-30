# Audit

Write `tool_calls` for every connector tool call: who, role, door, tool, when, result, request id, and trip id when the call is trip-scoped.

Use `@pureluxe/db` `insertToolCall`. Do not open a second audit path in Studio. Never store tool payloads.

`connector_metrics` reads these rows. Time to first quote is the first successful trip-scoped call through the first successful `quote_save` (or `quote_preview` on older rows). Connector share is trips created in the window that also have a successful team connector call.
