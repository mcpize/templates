# OpenAPI to MCP with Python

Build a Streamable HTTP MCP server with [FastMCP](https://gofastmcp.com/integrations/openapi). Use Python 3.11+, [uv](https://docs.astral.sh/uv/) and the [MCPize CLI](https://github.com/mcpize/cli).

## Create a project

Choose a fresh directory outside other MCPize projects and Git repositories. Supply a trusted OpenAPI 3 JSON or YAML document with at least one operation.

```bash
mcpize init pet-api --template python/openapi --from-file ./openapi.yaml
cd pet-api
uv run --frozen pytest
uv run --frozen python -m server.main
```

For a remote document, replace `--from-file ./openapi.yaml` with `--from-url https://api.example.com/openapi.json`. Use a public URL or a local file. URLs entered into commands may remain in shell history.

- The generator loads up to 16 MiB. It uses uv to provide a pinned YAML parser before installing project dependencies, even with `--no-install`.
- Include an absolute HTTP(S) URL in `servers[0].url`. For a local file without one, add `--api-base-url https://api.example.com/v1`. The override becomes the upstream in the bundled specification.
- The generator converts the document to `openapi.json`. It does not save the download URL. Review the document for sensitive data, private endpoints, sample credentials and default values before committing or deploying.
- The local listener exposes `http://127.0.0.1:8080/mcp` and `/health`. It accepts both modern discovery and the legacy initialization handshake.

## Runtime settings

| Variable | Purpose | Default |
|---|---|---|
| `OPENAPI_URL` | Optional trusted JSON specification fetched on startup | Bundled `openapi.json` |
| `API_BASE_URL` | Override the upstream for API calls | First server URL in the specification |
| `PORT` | HTTP port | 8080 |
| `HOST` | Bind address | 127.0.0.1 locally, 0.0.0.0 in Docker and Cloud Run |
| `LOG_LEVEL` | Application log level | INFO |

If a remote specification is unavailable, the server falls back to the bundled file. Keep that file up to date. Regenerate in a fresh directory and review the diff before replacing it. Keep credentials out of URLs, logs and the specification. Configure secrets separately.

## Test and deploy

The project includes offline tests. `tests/test_init.py` checks YAML input and private URL handling. `tests/test_server.py` checks the bundled tool list and uses a mock `httpx2` client for calls to an example endpoint.

Review all exposed operations and authentication requirements. Limit write operations before connecting real data.

```bash
mcpize login
mcpize deploy
```

Check the target project and copy the gateway URL printed by the CLI. This template exposes API tools. For polling or webhook notifications, use one of the [Events examples](https://github.com/mcpize/templates#deliver-an-event).
