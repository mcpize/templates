# MCPize templates

Create a project with the [MCPize CLI](https://github.com/mcpize/cli). Use Node.js 22.19 or later for the full TypeScript collection. For Python templates, install Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
npm install -g mcpize
mcpize init my-server --template typescript
cd my-server
npm test
mcpize dev
```

Open a new project **outside existing Git repositories**. Before deploying, check the project and any Git remote so the CLI targets the right server.

## Choose a starting point

| Template | What you get |
|---|---|
| [typescript/default](typescript/default) | TypeScript SDK v2 with ordinary tools for modern and legacy clients |
| [python/default](python/default) | A FastMCP server with tests and a Python package named after your project |
| [typescript/openapi](typescript/openapi) | Generate TypeScript tools from an OpenAPI document |
| [python/openapi](python/openapi) | Wrap an OpenAPI service with FastMCP |
| [typescript/billing-events](typescript/billing-events) | Charge for a successful operation using MCPize custom billing |
| [typescript/events](typescript/events) | Poll a replayable clock using the TypeScript SDK |
| [python/events](python/events) | Poll the same clock with FastMCP, including a test client |
| [node/chatgpt-webhook-clock](node/chatgpt-webhook-clock) | Trigger a ChatGPT task with a signed webhook |

These are the public template paths used by `mcpize init`. Short names `typescript` and `python` select the respective defaults. `openapi` selects `typescript/openapi`. Create a fresh directory for each project.

```bash
mcpize init my-api --template openapi --from-file ./openapi.yaml
mcpize init other-api --template python/openapi --from-url https://api.example.com/openapi.json
```

Supply one document per OpenAPI project. Use a sanitized local file for private specifications. Never put credentials in the URL or in committed examples.

## Deliver an event

Choose a single example. Use the README in the generated directory to run it.

```bash
mcpize init poll-ts --template typescript/events
mcpize init poll-py --template python/events
mcpize init task-clock --template node/chatgpt-webhook-clock
```

**Poll.** A client checks for changes and saves a cursor. To check delivery and replay locally, start either polling clock on port 8080. In another terminal run `uv run --frozen python scripts/check_clock.py` from the generated Python polling project.

**ChatGPT Webhooks.** The server delivers a signed event when you explicitly call `emit_test_tick`. Run `npm test` in the clock project, then follow the [ChatGPT setup guide](https://mcpize.com/docs/mcp-events). CLI 1.4+ supports `mcpize dev --events` for local discovery. Discovery creates no subscriptions.

**Hosting.** MCPize enables Events on compatible native Streamable HTTP servers with Starter, Pro or Team hosting. Clients must authenticate. Free hosting keeps ordinary tools available. [Quotas](https://mcpize.com/docs/mcp-events#limits) apply across your account. The gateway does not relay Push streams.

**Billing events** record charges. They do not subscribe a client to MCP Events.

## Identify callers

On a private origin that accepts traffic only from MCPize, use `X-MCPize-User-ID` to partition per-user state. Reject anonymous calls for private operations. On a directly accessible origin anyone can supply this header. The hosted `Authorization` header identifies the gateway. See the [request header reference](https://github.com/mcpize/cli/blob/main/docs/request-headers.md).

## Compatibility

PHP template support ended on December 19, 2026. A frozen copy remains for older CLI versions. Existing deployments do not need to migrate. Use TypeScript or Python for new templates.

## Contributing

Each active path contains a `template.config.json`, `mcpize.yaml`, Dockerfile, dependency lock, documentation and tests. Test from a separate directory with `MCPIZE_TEMPLATES_DIR` pointing to the absolute path of this checkout. Only commit source files and safe sample settings. The repository test workflow creates each project with CLI 1.3.0 and 1.4.0. It tests HTTP discovery and legacy initialization on both. Run `python3 scripts/check-template.py` from this checkout for all eight templates, or append one path such as `typescript/default`. The full suite uses Node.js 22.20+, a global MCPize CLI, Python 3.13 and uv. It installs dependencies into temporary projects and exercises HTTP on loopback.

## License

MIT
