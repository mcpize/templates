"""OpenAPI MCP Server package."""

from importlib.metadata import PackageNotFoundError, version

try:
    __version__ = version("my-openapi-mcp")
except PackageNotFoundError:  # running from source without `uv sync`
    __version__ = "0.0.0"
