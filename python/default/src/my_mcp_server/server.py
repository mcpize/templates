"""MCP server entry point."""

import logging
from os import getenv

from fastmcp import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

from . import __version__
from .tools import delayed_echo, echo, hello

logging.basicConfig(
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    level=getenv("LOG_LEVEL", "INFO"),
)

# MCP Server Setup

# version is reported as serverInfo.version (FastMCP's own version if omitted)
mcp = FastMCP("my-mcp-server", version=__version__, mask_error_details=True)


# Health endpoint
@mcp.custom_route("/health", methods=["GET"])
async def health_check(request: Request) -> JSONResponse:
    return JSONResponse({"status": "healthy"})


# Register tools
mcp.tool()(hello)
mcp.tool()(echo)
mcp.tool()(delayed_echo)


def main() -> None:
    """Let FastMCP own HTTP startup, signal handling and shutdown."""
    mcp.run(
        transport="http",
        host=getenv("HOST", "0.0.0.0" if getenv("K_SERVICE") else "127.0.0.1"),
        port=int(getenv("PORT", "8080")),
        path="/mcp",
        stateless_http=True,
        json_response=True,
        uvicorn_config={"access_log": False},
        show_banner=False,
    )


if __name__ == "__main__":
    main()
