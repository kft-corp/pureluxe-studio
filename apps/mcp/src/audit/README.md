# Audit

Write `tool_calls` for every connector tool call: who, role, door, tool, when, result, request id.

Use `@pureluxe/db` `insertToolCall`. Do not open a second audit path in Studio. Never store tool payloads.
