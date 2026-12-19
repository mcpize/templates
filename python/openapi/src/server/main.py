"""MCP server generated from OpenAPI specification."""

import json
import logging
from os import getenv
from pathlib import Path

import httpx2
from fastmcp import FastMCP
from fastmcp.server.lifespan import lifespan
from starlette.requests import Request
from starlette.responses import JSONResponse

from . import __version__

logging.basicConfig(
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    level=getenv("LOG_LEVEL", "INFO"),
)
logger = logging.getLogger(__name__)
# The HTTP clients normally log the full URL at INFO, including query strings.
for name in ("httpx", "httpx2", "httpcore", "httpcore2"):
    logging.getLogger(name).setLevel(logging.WARNING)

# Configuration

OPENAPI_URL = getenv("OPENAPI_URL", "")
API_BASE_URL = getenv("API_BASE_URL", "")

# Local spec file path (relative to project root)
LOCAL_SPEC = Path(__file__).parent.parent.parent / "openapi.json"


def load_spec() -> dict:
    """Load OpenAPI specification from URL or local file.

    Priority:
    1. If OPENAPI_URL is set, try to fetch from URL
    2. Fall back to local openapi.json file
    """
    # Try URL first if configured
    if OPENAPI_URL:
        try:
            logger.info("Fetching the configured OpenAPI specification")
            response = httpx2.get(OPENAPI_URL, timeout=10.0)
            response.raise_for_status()
            return response.json()
        except (httpx2.HTTPError, httpx2.InvalidURL, ValueError):
            logger.warning("Remote OpenAPI specification unavailable. Using the local file.")

    # Fall back to local file
    if LOCAL_SPEC.exists():
        logger.info("Loading the bundled OpenAPI specification")
        return json.loads(LOCAL_SPEC.read_text())

    raise RuntimeError("No OpenAPI spec available. Set OPENAPI_URL or provide openapi.json file.")


def create_mcp_server(
    spec: dict | None = None,
    client: httpx2.AsyncClient | None = None,
) -> FastMCP:
    """Create MCP server from OpenAPI specification.

    Args:
        spec: OpenAPI spec dict. Defaults to load_spec().
        client: HTTP client for API calls. Defaults to an httpx2.AsyncClient for the
            resolved base URL. Tests pass one with httpx2.MockTransport.

    Returns:
        FastMCP server whose lifespan closes the HTTP client on shutdown.
    """
    if spec is None:
        spec = load_spec()

    # Get API title from spec
    title = spec.get("info", {}).get("title", "OpenAPI MCP Server")

    if client is None:
        # Determine base URL: explicit config > spec servers > error
        base_url = API_BASE_URL
        if not base_url:
            servers = spec.get("servers", [])
            if servers:
                base_url = servers[0].get("url", "")

        if not base_url:
            raise RuntimeError(
                "No API base URL found. Set API_BASE_URL or add servers to OpenAPI spec."
            )

        # Create HTTP client for API calls (httpx2 defaults to a 5s timeout)
        client = httpx2.AsyncClient(base_url=base_url, timeout=30.0)

    # FastMCP closes only clients it creates itself, so close ours on server shutdown
    @lifespan
    async def close_http_client(server: FastMCP):
        try:
            yield {}
        finally:
            await client.aclose()

    # Generate MCP server from OpenAPI spec
    return FastMCP.from_openapi(
        openapi_spec=spec,
        client=client,
        name=title,
        version=__version__,  # serverInfo.version (defaults to FastMCP's own version)
        lifespan=close_http_client,
        mask_error_details=True,
    )


# Create server at module load
mcp = create_mcp_server()


# Health endpoint
@mcp.custom_route("/health", methods=["GET"])
async def health_check(request: Request) -> JSONResponse:
    return JSONResponse({"status": "healthy"})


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
