# my-mcp-server

A TypeScript MCP server with two tools, input validation and HTTP tests, ready for [MCPize hosting](https://mcpize.com/hosting).

## Run locally

Use Node.js 22.12 or later. Run these commands in the directory containing `mcpize.yaml`.

```bash
npm ci
npm test
npm run build
npm start
```

Connect a Streamable HTTP client to `http://127.0.0.1:8080/mcp`. In another terminal, run `npm run test:smoke` from the same directory. It checks `/health`, compares the tools discovered by a legacy client and a modern one, and verifies that the server reports the name in `package.json`. It never invokes a tool.

Use `npm run dev` for hot reload. The process binds to loopback by default. Change `PORT` in both terminals to use another port. The production container listens on all interfaces behind MCPize.

## Tools

| Tool | Example arguments | Result |
| --- | --- | --- |
| `hello` | `{"name":"Ada"}` | A greeting in `message` |
| `echo` | `{"text":"ping"}` | The same text in `echo` and a UTC `timestamp` |

## Add a tool

Implement the operation in `src/tools.ts` and register it in `createMcpServer` in `src/server.ts`. Use a Zod object for each schema and return both readable text and structured data. Keep API keys in the hosting dashboard. The server never needs to print caller IDs, credentials, arguments or responses.

[TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/) handles modern `server/discover` and legacy `initialize`. The two paths share one tool definition. The template retains JSON responses for older clients. `npm test` exercises both paths over loopback HTTP using revisions from `2024-11-05` through `2026-07-28`.

## Deploy

Before running `mcpize deploy`, confirm the project directory and target server. The CLI can associate a Git remote with an existing deployment. Use a fresh directory outside other repositories for a new example. A marketplace listing is a separate choice.

## MCP Events

For event delivery, use [TypeScript polling](https://github.com/mcpize/templates/tree/main/typescript/events) or the [ChatGPT webhook clock](https://github.com/mcpize/templates/tree/main/node/chatgpt-webhook-clock). Compatible servers on Starter, Pro and Team hosting automatically have access to [MCP Events](https://mcpize.com/docs/mcp-events). Use authenticated clients and check the account limits before subscribing.

## License

MIT
