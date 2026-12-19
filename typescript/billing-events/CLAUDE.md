# Develop this MCPize server

Use Node.js 22.12+ and TypeScript in strict mode with ES modules. This project uses [TypeScript MCP SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/), the Node adapter and Express.

## Files

- `src/index.ts` starts the HTTP listener and handles shutdown.
- `src/server.ts` contains the shared tool factory, `/health` and `/mcp`.
- `src/tools.ts` holds pure tool functions. Test changes in `tests/tools.test.ts`.
- `tests/http.test.ts` checks JSON over real loopback HTTP across protocol generations.
- `package.json` supplies the advertised server name and version.
- `mcpize.yaml` describes the entry point, build and HTTP command. Keep it aligned with the Dockerfile.

## Add a tool

Register it inside `createMcpServer`. Use `z.object` schemas and return both forms of the same output.

```typescript
server.registerTool(
  "count-words",
  {
    description: "Count whitespace-separated words in a piece of text.",
    inputSchema: z.object({ text: z.string().describe("Text to count") }),
    outputSchema: z.object({ count: z.number().int() }),
  },
  ({ text }) => {
    const output = { count: text.trim() ? text.trim().split(/\s+/).length : 0 };
    return {
      content: [{ type: "text", text: JSON.stringify(output) }],
      structuredContent: output,
    };
  },
);
```

Keep a fresh server per request. Let `isLegacyRequest` classify traffic. Existing clients require the JSON transport for `initialize` and subsequent calls. Modern requests use the SDK's header and metadata validation. Add tests for both paths and update the expected tool list when adding a tool.

## Usage billing

Use the single helper instance from `src/server.ts` and keep `billing.middleware()` on the MCP route. Read `billing.getSubscriber()` inside a tool call. Treat IDs as untrusted outside the authenticated gateway.

Call `billing.charge("premium-analysis", units)` only when the operation has succeeded. Use a configured event code and a positive integer count. One request can carry one pending charge. The SDK writes headers before ending the response, so retain the tested writeHead handling. Test overlapping free and billable calls, invalid input and missing identities.

When adapting to a different runtime without access to response headers, the gateway also supports `result._meta["mcpize/charge"]` with `{ event, count }`. Use one reporting mechanism. For event delivery to agents, refer to the dedicated [MCP Events guide](https://mcpize.com/docs/mcp-events).

## Verify

Run `npm ci`, `npm test` and `npm run build`. Use `npm run dev` for hot reload or `npm start` after compilation. In a separate terminal, use `npm run test:smoke` to check a running local server. The default endpoint is `http://127.0.0.1:8080/mcp`.

## Configuration and deployment

Keep secrets out of source, tests, logs and chat. Use synthetic data for tests. Never log tool arguments, response bodies, credentials or subscriber IDs. Use `process.env` for configuration. Retain the local Host and Origin checks. In production the service must sit behind the authenticated gateway. Before deploying, verify the linked server and Git remote. Obtain the owner's decision before changing visibility or prices.
