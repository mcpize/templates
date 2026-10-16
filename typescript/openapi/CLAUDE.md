# OpenAPI MCP Server Development Guide

This is an MCP server generated from an OpenAPI specification using MCPize.

## Project Structure

```
├── src/
│   ├── index.ts           # MCP tools + createServer() factory (generated, patched)
│   └── streamable-http.ts # Stateless HTTP transport: /mcp, /health (written by post-init)
├── scripts/
│   ├── post-init.js       # Generates src/ from an OpenAPI spec
│   └── smoke-test.js      # Smoke test (npm run test:smoke)
├── package.json           # Dependencies and scripts
├── tsconfig.json          # TypeScript configuration
├── mcpize.yaml            # MCPize deployment manifest
└── Dockerfile             # Container build instructions
```

## Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Run in development mode with hot reload
npm run build        # Compile TypeScript to JavaScript
npm start            # Run compiled server
npm run test:smoke   # Health, initialize, tools/list repeated sequentially + concurrently (server must be running)
```

## How It Works

The server is generated from an OpenAPI spec using `openapi-mcp-generator`:

1. Each OpenAPI endpoint becomes an MCP tool
2. Request/response schemas are converted to Zod validation (zod 3, via `json-schema-to-zod`)
3. `scripts/post-init.js` wraps the generated low-level `Server` in `createServer()` and
   replaces the generator's transport with a stateless Express Streamable HTTP transport:
   every `POST /mcp` gets a fresh server + transport (the SDK refuses to connect one
   server to a second transport), so the server survives any number of requests

## Regenerating from OpenAPI

To regenerate from an updated OpenAPI spec:

```bash
# Replaces src/ and re-applies the MCPize patches (factory, transport, PORT 8080)
MCPIZE_INIT_FROM_URL=<spec-url> node scripts/post-init.js
# or: MCPIZE_INIT_FROM_FILE=./openapi.yaml node scripts/post-init.js
npm install
```

Don't run `openapi-mcp-generator` directly into the project: its own transport crashes
after the first request with `@modelcontextprotocol/sdk` >= 1.26.

## Adding Custom Tools

The generated `src/index.ts` uses the low-level `Server` class (not `McpServer`),
so `server.registerTool()` is not available. Tools live in `toolDefinitionMap`
(JSON Schema `inputSchema`) and are served by the `ListToolsRequestSchema` /
`CallToolRequestSchema` handlers:

- **Another API endpoint** — add it to the OpenAPI spec and regenerate.
- **Custom (non-API) tool** — add its definition to the `ListToolsRequestSchema`
  handler's result and branch on `request.params.name` at the top of the
  `CallToolRequestSchema` handler before the `toolDefinitionMap` lookup.

Both handlers live inside `createServer()`, which runs once per request — keep
module-level state (caches, clients) outside it.

## Environment Variables

- `PORT`: Server port (default: 8080, set by MCPize/Cloud Run)
- `API_BASE_URL`: Upstream API base URL (defaults to the spec's `servers` entry)
- Add API keys and other secrets via MCPize dashboard

## Testing

Smoke test against a running server (`npm start` or `npm run dev` first):

```bash
npm run test:smoke                    # PORT=... to target another port
SMOKE_ROUNDS=20 npm run test:smoke    # more repeat rounds
```

Use MCP Inspector to test your server:

```bash
npx @modelcontextprotocol/inspector
```

Connect to `http://localhost:8080/mcp` to test tools.

## Deployment

```bash
mcpize deploy --yes
```

## Best Practices

1. **Don't modify generated code directly** — changes may be lost on regeneration
2. **Keep custom tools in one clearly marked block** — regeneration replaces `src/`, so re-apply it afterwards
3. **Use environment variables** — never hardcode API keys or secrets
4. **Test with MCP Inspector** — verify all endpoints work before deploying
5. **Pin generator version** — use `openapi-mcp-generator@4.1.0` for consistency

