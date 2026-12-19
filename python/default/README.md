# my-mcp-server

[![MCPize](https://mcpize.com/badge/@mcpize/mcpize?type=hosted)](https://mcpize.com)

MCP server built with [FastMCP 4](https://gofastmcp.com) for [MCPize](https://mcpize.com).

## Requirements

- Python 3.11+
- [uv](https://docs.astral.sh/uv/)

## Quick start

Create a project with the [MCPize CLI](https://github.com/mcpize/cli). Choose a fresh directory outside other MCPize projects and Git repositories. Use a project name beginning with a letter, such as `greeting-api`. The CLI renames the Python package and updates the lockfile during creation.

```bash
mcpize init greeting-api --template python
cd greeting-api
uv run --frozen pytest
uv run --frozen greeting-api
```

In an existing generated project, use `make dev` to install dependencies and `make run` to start the server. It serves Streamable HTTP at `http://127.0.0.1:8080/mcp` and health checks at `/health`. The default server supports modern discovery and the legacy initialize handshake. For polling, see the [Python Events template](https://github.com/mcpize/templates/tree/main/python/events).

Set `PORT` or `HOST` to customize the listener. Docker and Cloud Run bind to all interfaces. Keep secrets out of source, logs and environment examples. Use a mock API to test tools before connecting private data.

## Development

```bash
make test       # Run tests
make lint       # Check code style
make format     # Auto-format code
```

## Tools

| Tool | Description |
|------|-------------|
| `hello` | Returns a greeting message |
| `echo` | Echoes input with timestamp |
| `delayed_echo` | Async echo with configurable delay |

## Testing

```bash
make test       # Unit tests + in-memory MCP client tests
npx @modelcontextprotocol/inspector   # Then connect to http://localhost:8080/mcp (Streamable HTTP)
```

## Deploy

Verify the project and any Git association before deployment. Copy the gateway URL printed by the CLI.

```bash
mcpize login
mcpize deploy
```

## Project Structure

```
├── src/my_mcp_server/
│   ├── __init__.py
│   ├── tools.py        # Tool functions
│   ├── server.py       # MCP server and health endpoint
│   └── py.typed        # PEP 561 marker
├── tests/
│   ├── test_tools.py
│   └── test_server.py
├── pyproject.toml
├── Makefile
└── Dockerfile
```

## License

MIT
