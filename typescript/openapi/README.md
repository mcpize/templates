# OpenAPI to MCP with TypeScript

Create a Streamable HTTP MCP server from a trusted, bundled OpenAPI 3 document. The generated project supports modern discovery and the legacy initialization handshake. Use the [Events examples](https://github.com/mcpize/templates#deliver-an-event) for server-initiated notifications.

## Create a project

Use Node.js 22.19 or later, npm and the [MCPize CLI](https://github.com/mcpize/cli). Start outside existing MCPize projects and Git repositories, and choose a new project directory. Give the CLI exactly one source.

```bash
mcpize init pet-api --template typescript/openapi --from-file ./openapi.yaml
cd pet-api
npm test
npm run build
npm start
```

For a remote document, replace `--from-file ./openapi.yaml` with `--from-url https://api.example.com/openapi.json`. Use a public URL or a local file. URLs entered in commands may stay in shell history. Keep credentials, private examples and sensitive defaults out of the document.

- JSON and YAML are supported up to 16 MiB. Bundle external references into one document before generation.
- Include at least one operation in `paths`. Set `servers[0].url` to an HTTP(S) base URL. A remote document can use a root-relative server path. For a remote document without servers, the download origin becomes the default.
- Generation runs an isolated `npm ci` using the lockfile in `scripts/generator`. This step needs registry access or a warm npm cache even with `--no-install`.
- The generator refuses to replace `src/`. For a specification change, scaffold into another directory and review the diff before merging changes.

## Check the generated server

Use `npm run dev` for hot reload or `npm start` after building. With the server running, open a second terminal in the project directory.

```bash
npm run test:smoke
```

The smoke test checks `/health`, compares the tools exposed by `initialize` and `server/discover`, and repeats calls sequentially and concurrently. It does not call your upstream API. For real data, check the operation list, credentials and expected side effects before testing an individual tool at `http://127.0.0.1:8080/mcp`.

## Runtime and deployment

The [pinned generator](https://github.com/harsha-iiiv/openapi-mcp-generator) produces tool definitions and a fresh server factory in `src/index.ts`. MCPize supplies the Node.js HTTP adapter in `src/streamable-http.ts`. Tool schemas use JSON Schema. Each request gets an independent server instance.

- `PORT` defaults to 8080. Local development uses `127.0.0.1`. The Docker image sets `HOST=0.0.0.0`.
- `API_BASE_URL` overrides the default upstream. Review any per-operation server URLs and authentication settings in the generated code. Configure secrets separately.
- A generated write operation can change data. Remove tools you do not want to expose and check access controls before deploying.

```bash
mcpize login
mcpize deploy
```

Confirm the target project and copy the gateway URL printed by the CLI. Listing and pricing are separate choices.
