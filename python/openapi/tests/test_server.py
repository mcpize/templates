"""In-memory tests for the MCP server (no network needed).

API calls go through httpx2.MockTransport, so these tests never reach the real API.
test_bundled_spec runs against whatever openapi.json the project ships; the other
tests use a small inline spec, so they keep passing after the spec is replaced.
"""

import httpx2
import pytest
from fastmcp import Client

from server import __version__
from server.main import create_mcp_server, load_spec

BASE_URL = "https://api.example.test"

PETS_SPEC = {
    "openapi": "3.0.0",
    "info": {"title": "Pets API", "version": "1.0.0"},
    "servers": [{"url": BASE_URL}],
    "paths": {
        "/pets/{pet_id}": {
            "get": {
                "operationId": "get_pet",
                "summary": "Get a pet by ID",
                "parameters": [
                    {
                        "name": "pet_id",
                        "in": "path",
                        "required": True,
                        "schema": {"type": "integer"},
                    }
                ],
                "responses": {
                    "200": {
                        "description": "A pet",
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "id": {"type": "integer"},
                                        "name": {"type": "string"},
                                    },
                                }
                            }
                        },
                    }
                },
            }
        }
    },
}


def mock_client(handler) -> httpx2.AsyncClient:
    """HTTP client that answers every request with `handler` instead of the network."""
    return httpx2.AsyncClient(base_url=BASE_URL, transport=httpx2.MockTransport(handler))


def not_found(request: httpx2.Request) -> httpx2.Response:
    return httpx2.Response(404, json={"error": "not found"})


async def test_bundled_spec():
    spec = load_spec()
    mcp = create_mcp_server(spec, mock_client(not_found))

    async with Client(mcp) as client:
        assert client.server_info.name == spec.get("info", {}).get("title", "OpenAPI MCP Server")
        assert client.server_info.version == __version__
        await client.list_tools()


async def test_calls_api_endpoint():
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        return httpx2.Response(200, json={"id": 7, "name": "Rex"})

    mcp = create_mcp_server(PETS_SPEC, mock_client(handler))

    async with Client(mcp) as client:
        tools = await client.list_tools()
        assert {t.name for t in tools} == {"get_pet"}

        result = await client.call_tool("get_pet", {"pet_id": 7})

    assert result.structured_content == {"id": 7, "name": "Rex"}
    assert len(requests) == 1
    assert requests[0].method == "GET"
    assert str(requests[0].url) == f"{BASE_URL}/pets/7"


async def test_api_error_is_reported():
    mcp = create_mcp_server(PETS_SPEC, mock_client(not_found))

    async with Client(mcp) as client:
        result = await client.call_tool("get_pet", {"pet_id": 1}, raise_on_error=False)

    assert result.is_error


async def test_closes_http_client_on_shutdown():
    http_client = mock_client(not_found)
    mcp = create_mcp_server(PETS_SPEC, http_client)

    async with Client(mcp):
        assert not http_client.is_closed

    assert http_client.is_closed


def test_requires_base_url(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr("server.main.API_BASE_URL", "")
    spec = {**PETS_SPEC, "servers": []}

    with pytest.raises(RuntimeError, match="No API base URL"):
        create_mcp_server(spec)


def test_unavailable_spec_url_is_private(monkeypatch: pytest.MonkeyPatch, caplog):
    def fail(url, **_kwargs):
        raise httpx2.RequestError(url)

    monkeypatch.setattr("server.main.OPENAPI_URL", "https://example.test?token=demo-key")
    monkeypatch.setattr(httpx2, "get", fail)
    assert "paths" in load_spec()
    assert "demo-key" not in caplog.text
