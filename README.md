# MCPize Templates

Project templates for [MCPize CLI](https://github.com/mcpize/cli).

## Available Templates

| Template | Description |
|----------|-------------|
| `typescript/default` | TypeScript MCP server with `@modelcontextprotocol/sdk` (recommended) |
| `typescript/billing-events` | TypeScript MCP server with event billing |
| `typescript/openapi` | Generate a TypeScript MCP server from an OpenAPI spec |
| `python/default` | Python MCP server with FastMCP |
| `python/openapi` | Generate a Python MCP server from an OpenAPI spec using FastMCP |
| `php/default` | PHP MCP server with the official PHP SDK |

## Usage

```bash
# Install CLI
npm install -g mcpize

# Create from template (runtime/name; "typescript" = "typescript/default")
mcpize init my-server --template typescript
mcpize init my-server --template typescript/billing-events
mcpize init my-server --template python
mcpize init my-server --template php

# OpenAPI templates ("openapi" = "typescript/openapi")
mcpize init my-api --template openapi --from-url https://api.example.com/openapi.json
mcpize init my-api --template python/openapi --from-file ./openapi.yaml
```

## Knowing who's calling

On HTTP servers, every authenticated request from the MCPize gateway carries `X-MCPize-User-ID`, a stable ID for the signed-in user. It's the same across sessions and MCP clients, so key per-user state, rate limits and analytics on it. Anonymous calls (like x402 pay-per-call) don't have it, so handle the missing header. Don't use `Authorization` for this: on MCPize hosting it holds the gateway's token, which is the same for everyone.

```typescript
const userId = req.headers["x-mcpize-user-id"]; // undefined for anonymous calls
```

Full list of headers: [request headers reference](https://github.com/mcpize/cli/blob/main/docs/request-headers.md).

## Template Structure

Each template lives at `<runtime>/<name>/` and should include:

```
runtime/template-name/
├── src/                  # Source code
├── Dockerfile            # Container build
├── mcpize.yaml           # MCPize configuration (runtime, build, startCommand)
├── package.json          # Dependencies: package.json (Node.js), pyproject.toml + uv.lock (Python), composer.json (PHP)
├── template.config.json  # Optional: description, postInit script, CLI options
└── CLAUDE.md             # AI assistant instructions (optional)
```

## Contributing

1. Create a new folder under the runtime directory (e.g., `typescript/my-template`)
2. Add required files (Dockerfile, mcpize.yaml, source code)
3. Submit a pull request

## License

MIT
