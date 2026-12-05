# @pureluxe/rates

Rate Layer brain: resolve sources, search, normalize, and recommend. Doors do not talk to Sabre or other suppliers directly.

## Import rule

| This package may import | This package must never import |
|---|---|
| `@pureluxe/db` | `apps/studio` |
| `@pureluxe/shared` | `apps/mcp` |

Doors and `@pureluxe/domain` may call this package. Keep supplier I/O here, not in MCP handlers.
