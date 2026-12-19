# Working on the OpenAPI server

- Use Node.js 22.19+, npm and strict TypeScript. Run `npm ci`, `npm test` and `npm run build` in the generated project.
- Start with `npm start` and use `npm run test:smoke` in another terminal. It checks both MCP protocol families plus repeated and concurrent requests. For tool execution tests use a synthetic upstream.
- `scripts/generator/package-lock.json` pins the generator and YAML parser. `scripts/post-init.js` validates the source, runs the generator in a private temporary directory and copies the MCPize HTTP adapter. Keep tests for missing sources, existing files and redacted errors.
- To regenerate, use `mcpize init fresh-api --template typescript/openapi --from-file ./openapi.yaml` outside the current project. Review and merge the diff. Preserve user edits and existing environment files.
- `src/index.ts` defines the tool map and JSON Schema validation. The SDK v2 `Server` in `createServer()` handles `tools/list` and `tools/call`. Keep the fresh per-request factory in `src/streamable-http.ts` for both legacy clients and modern discovery.
- Check every operation and upstream host before publishing. Require explicit permission before testing writes, deploying or changing pricing. Use MCPize secrets for credentials. Keep URLs, request bodies, tokens, user identifiers and responses out of logs.
