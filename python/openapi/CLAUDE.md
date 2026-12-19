# OpenAPI MCP Server Development Guide

Python MCP server generated from OpenAPI specification using FastMCP 4.

## Project Structure

```
├── src/server/
│   ├── __init__.py     # Package version (read from installed metadata)
│   └── main.py         # FastMCP.from_openapi() entry point
├── tests/
│   ├── conftest.py     # Offline env for importing server.main
│   └── test_server.py  # In-memory MCP client tests (httpx2.MockTransport)
├── openapi.json        # OpenAPI specification (downloaded at init)
├── pyproject.toml      # Dependencies
├── Dockerfile          # Container build
├── mcpize.yaml         # MCPize deployment config
└── .env.example        # Environment template
```

## How It Works

This server uses FastMCP's `from_openapi()` to automatically convert OpenAPI endpoints into MCP tools:

```python
mcp = FastMCP.from_openapi(
    openapi_spec=spec,
    client=httpx2.AsyncClient(base_url=api_url, timeout=30.0),
    name="API Name",
    version=__version__,          # serverInfo.version (FastMCP's own version if omitted)
    lifespan=close_http_client,   # closes the client on shutdown
)
```

Every API endpoint becomes an MCP tool that AI models can call.

FastMCP closes only clients it creates itself, so `create_mcp_server()` closes the client it
passes in from a server lifespan. A closed client cannot be reopened: build a new server with
`create_mcp_server(spec, client)` for each test instead of reusing the module-level `mcp`.

FastMCP 4 uses `httpx2` (a drop-in fork of `httpx`): pass an `httpx2.AsyncClient`, not an
`httpx.AsyncClient` (deprecated, emits a warning).

## Commands

```bash
uv sync                          # Install dependencies
uv run python -m server.main     # Start server
uv run pytest                    # Run tests
uv run ruff check . && uv run ruff format .   # Lint and format
```

After renaming the project in `pyproject.toml`, run `uv lock` (Dockerfile and `mcpize.yaml` use
`uv sync --frozen`). `mcpize init` does this for you.

## Configuration

| Variable | Description |
|----------|-------------|
| `OPENAPI_URL` | URL to fetch spec (optional, falls back to local file) |
| `API_BASE_URL` | Base URL for API calls (overrides spec) |
| `PORT` | Server port (default: 8080) |
| `LOG_LEVEL` | Logging level (default: INFO) |

## Spec Loading Priority

1. If `OPENAPI_URL` is set → fetch from URL
2. If URL fails or not set → use local `openapi.json`
3. If neither available → error

## Customizing Tool Behavior

To customize how endpoints are mapped to MCP tools, edit `main.py`:

```python
from fastmcp import FastMCP
from fastmcp.server.providers.openapi import RouteMap, MCPType

# Make all endpoints tools (default behavior)
route_maps = [RouteMap(mcp_type=MCPType.TOOL)]

# Or exclude certain paths (pattern is a regex, not a glob)
route_maps = [
    RouteMap(pattern=r"^/internal/.*", mcp_type=MCPType.EXCLUDE),
    RouteMap(mcp_type=MCPType.TOOL),
]

mcp = FastMCP.from_openapi(
    openapi_spec=spec,
    client=client,
    route_maps=route_maps,
)
```

## Adding Custom Tools

You can add custom tools alongside auto-generated ones:

```python
# In main.py, after creating mcp

@mcp.tool()
def custom_tool(param: str) -> str:
    """Custom tool description."""
    return f"Result: {param}"
```

## Updating the OpenAPI Spec

Generate in a fresh directory, review the new document and merge the changes. Check for credentials and unintended write operations before publication. For a runtime update, use a trusted JSON source in OPENAPI_URL and restart the server.

```bash
mcpize init fresh-api --template python/openapi --from-file ./openapi.yaml
```

## Deployment

Verify the selected project, Git association, operations and authorization first.

```bash
mcpize deploy
```

## Best Practices

- Keep a reviewed local specification as fallback.
- Set API_BASE_URL explicitly if the upstream differs from the specification.
- Use the default 10-second specification timeout and 30-second tool request timeout unless measurements require a change.
- Keep URLs, request bodies, tokens, user identifiers and responses out of logs.
- Test against a mock API before making authorized live calls.

## Troubleshooting

**"No OpenAPI spec available"**
- Check `openapi.json` exists in project root
- Verify `OPENAPI_URL` is accessible

**Tools not appearing**
- Check OpenAPI spec is valid JSON
- Verify endpoints have proper operationId
- Check FastMCP logs for parsing errors

**API calls failing**
- Verify `API_BASE_URL` is correct
- Check API authentication requirements
- Review the httpx2 client configuration (base URL, timeout, auth headers)
