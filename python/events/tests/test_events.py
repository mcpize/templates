import unittest

from starlette.testclient import TestClient

from src.server import create_clock

EXTENSION = "io.modelcontextprotocol/events"
MODERN = "2026-07-28"
LEGACY = "2025-06-18"
CLIENT = {"name": "clock-smoke", "version": "1.0"}


class ClockTests(unittest.TestCase):
    def setUp(self):
        self.time = 10_000
        self.start_server()

    def start_server(self):
        server = create_clock(1000, lambda: self.time)
        app = server.http_app(path="/mcp", stateless_http=True, json_response=True)
        self.client = self.enterContext(TestClient(app, base_url="http://localhost"))

    def rpc(self, method, params=None, version=MODERN):
        headers = {
            "Accept": "application/json, text/event-stream",
            "MCP-Protocol-Version": version,
            "Mcp-Method": method,
        }
        params = dict(params or {})
        if "name" in params:
            headers["Mcp-Name"] = params["name"]
        if version == MODERN:
            params["_meta"] = {
                "io.modelcontextprotocol/protocolVersion": MODERN,
                "io.modelcontextprotocol/clientInfo": CLIENT,
                "io.modelcontextprotocol/clientCapabilities": {"extensions": {EXTENSION: {}}},
            }
        response = self.client.post(
            "/mcp",
            headers=headers,
            json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        )
        self.assertIn(response.status_code, (200, 400), response.text)
        return response.json()

    def poll(self, cursor, parity="all", **options):
        return self.rpc(
            "events/poll",
            {
                "name": "clock-tick",
                "arguments": {"parity": parity},
                "cursor": cursor,
                **options,
            },
        )

    def test_discovery_includes_only_poll_and_both_schemas(self):
        caps = self.rpc("server/discover")["result"]["capabilities"]
        self.assertEqual(caps.get("extensions", {}).get(EXTENSION), {})
        (event,) = self.rpc("events/list")["result"]["events"]
        self.assertEqual(event["name"], "clock-tick")
        self.assertEqual(event["delivery"], ["poll"])
        self.assertIn("parity", event["inputSchema"]["properties"])
        self.assertEqual(event["payloadSchema"]["properties"]["tick"]["type"], "integer")

    def test_empty_polls_advance_and_pages_replay_after_restart(self):
        first = self.poll(None, "even")["result"]
        self.assertEqual(first["events"], [])
        self.assertTrue(first["cursor"])
        self.assertEqual(first["nextPollMs"], 1000)
        self.time = 11_000
        empty = self.poll(first["cursor"], "even")["result"]
        self.assertEqual(empty["events"], [])
        self.assertNotEqual(empty["cursor"], first["cursor"])
        self.time = 14_000
        page = self.poll(empty["cursor"], "even", maxEvents=1)["result"]
        self.assertTrue(page["hasMore"])
        (event,) = page["events"]
        self.assertEqual(event["data"], {"tick": 12, "parity": "even"})
        self.assertTrue(event["eventId"])
        self.start_server()
        replay = self.poll(empty["cursor"], "even", maxEvents=1)["result"]
        self.assertEqual(replay["events"], page["events"])
        rest = self.poll(page["cursor"], "even")["result"]
        self.assertFalse(rest["hasMore"])
        (last,) = rest["events"]
        self.assertEqual(last["data"]["tick"], 14)
        self.assertNotEqual(last["eventId"], event["eventId"])

    def test_age_limit_signals_a_gap(self):
        cursor = self.poll(None)["result"]["cursor"]
        self.time = 13_500
        recent = self.poll(cursor, maxAgeMs=1000)["result"]
        self.assertTrue(recent["truncated"])
        self.assertEqual([e["data"]["tick"] for e in recent["events"]], [13])

    def test_rejects_invalid_filters_and_mismatched_cursors(self):
        cursor = self.poll(None)["result"]["cursor"]
        for reply in [self.poll(None, "unknown"), self.poll(cursor, "odd"), self.poll("bad")]:
            self.assertEqual(reply["error"]["code"], -32602)

    def test_full_page_followed_only_by_filtered_ticks_needs_no_immediate_poll(self):
        cursor = self.poll(None, "even")["result"]["cursor"]
        self.time = 13_000
        page = self.poll(cursor, "even", maxEvents=1)["result"]
        self.assertEqual(len(page["events"]), 1)
        self.assertFalse(page["hasMore"])
        self.assertEqual(page["cursor"], self.poll(None, "even")["result"]["cursor"])

    def test_default_filter_accepts_both_parities_and_bounds_stale_replay(self):
        def request(cursor):
            return self.rpc("events/poll", {"name": "clock-tick", "cursor": cursor})["result"]

        first = request(None)
        self.time = 135_000
        page = request(first["cursor"])
        self.assertTrue(page["truncated"])
        self.assertEqual(page["events"][0]["data"], {"tick": 16, "parity": "even"})
        self.assertEqual(page["events"][1]["data"], {"tick": 17, "parity": "odd"})
        last = request(page["cursor"])
        self.assertFalse(last["truncated"])
        self.assertFalse(last["hasMore"])
        self.assertEqual(last["events"][-1]["data"]["tick"], 135)

    def test_tool_works_with_legacy_initialize_and_modern_discovery(self):
        init = self.rpc(
            "initialize",
            {
                "protocolVersion": LEGACY,
                "capabilities": {},
                "clientInfo": CLIENT,
            },
            LEGACY,
        )
        self.assertNotIn(EXTENSION, init["result"]["capabilities"].get("extensions", {}))
        for version in [MODERN, LEGACY]:
            tools = self.rpc("tools/list", version=version)["result"]["tools"]
            self.assertEqual([tool["name"] for tool in tools], ["clock_now"])
            result = self.rpc("tools/call", {"name": "clock_now", "arguments": {}}, version)
            self.assertEqual(result["result"]["content"][0]["text"], "10")
