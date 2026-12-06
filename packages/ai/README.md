# @pureluxe/ai

Tool definitions, skills, prompts, and the in-Studio agent. This is the catalog. MCP and Studio both use it.

Do not copy tool schemas into `apps/mcp`.

## Layout

```
src/
├── agent/       # LangGraph turns and tool bindings
├── context/     # trip facts → stage + gaps
├── mcp/         # named MCP tool catalog, MCP descriptions, output schemas, trip payloads
├── prompts/     # instructions
├── skills/      # versioned advisor skill for the team connector
├── providers/   # Claude helpers
├── tools/       # lookup shapes and stream chunks
└── index.ts
```

## Import rule

| This package may import | This package must never import |
|---|---|
| `@pureluxe/shared` | `apps/studio` |
| `@pureluxe/domain/brain` (handler types only) | `apps/mcp` |
| | React / Next.js |

Doors import `@pureluxe/ai`. This package never imports doors.

Each tool spec includes `audienceAllowlist` and `mode` from the signed matrix. Studio chat uses them as metadata today. Phase 1 MCP allowlists read the same fields.

Handler input/result types live in `@pureluxe/domain` and are re-exported here for the agent. Rate-compare and leg-split card types live in `@pureluxe/shared` so chat UI stays browser-safe.

Studio wires handlers from domain. MCP will bind the same domain handlers in Phase 1.
