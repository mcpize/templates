import assert from "node:assert/strict";
import test from "node:test";
import { createClock } from "../src/clock.js";

const extension = "io.modelcontextprotocol/events";
const modern = "2026-07-28";
const legacy = "2025-06-18";
const clientInfo = { name: "clock-smoke", version: "1.0" };

// Exercise the SDK's HTTP transport with a controllable clock, without waiting for a tick.
function fixture(time = 10_000) {
  const handler = createClock(1_000, () => time);
  async function rpc(method: string, params: Record<string, unknown> = {}, version = modern) {
    const meta = {
      "io.modelcontextprotocol/protocolVersion": modern,
      "io.modelcontextprotocol/clientInfo": clientInfo,
      "io.modelcontextprotocol/clientCapabilities": { extensions: { [extension]: {} } },
    };
    const response = await handler.fetch(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": version,
          "Mcp-Method": method,
          ...(params.name ? { "Mcp-Name": String(params.name) } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params: version === modern ? { ...params, _meta: meta } : params,
        }),
      }),
    );
    const body = await response.text();
    assert.ok(response.ok || response.status === 400, body);
    // The legacy stateless transport sends a single result over SSE.
    return JSON.parse(body.match(/^data: (.+)$/m)?.[1] ?? body);
  }
  async function poll(cursor: string | null, parity = "all", options = {}) {
    return rpc("events/poll", { name: "clock-tick", arguments: { parity }, cursor, ...options });
  }
  return {
    rpc,
    poll,
    advance(ms: number) {
      time += ms;
    },
  };
}

test("discovery exposes the poll-only clock and its schemas", async () => {
  const { rpc } = fixture();
  const { result } = await rpc("server/discover");
  assert.deepEqual(result.capabilities.extensions?.[extension], {});
  const { events } = (await rpc("events/list")).result;
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "clock-tick");
  assert.deepEqual(events[0].delivery, ["poll"]);
  assert.ok(events[0].inputSchema.properties.parity);
  assert.equal(events[0].payloadSchema.properties.tick.type, "integer");
});

test("empty polls advance, pages replay after restart and retain stable IDs", async () => {
  const { poll, advance } = fixture();
  const first = (await poll(null, "even")).result;
  assert.deepEqual(first.events, []);
  assert.ok(first.cursor);
  assert.equal(first.nextPollMs, 1_000);
  advance(1_000);
  const empty = (await poll(first.cursor, "even")).result;
  assert.deepEqual(empty.events, []);
  assert.notEqual(empty.cursor, first.cursor);
  advance(3_000);
  const page = (await poll(empty.cursor, "even", { maxEvents: 1 })).result;
  assert.equal(page.hasMore, true);
  assert.equal(page.events.length, 1);
  assert.deepEqual(page.events[0].data, { tick: 12, parity: "even" });
  assert.ok(page.events[0].eventId);
  const restarted = fixture(14_000);
  const replay = (await restarted.poll(empty.cursor, "even", { maxEvents: 1 })).result;
  assert.deepEqual(replay.events, page.events);
  const rest = (await restarted.poll(page.cursor, "even")).result;
  assert.equal(rest.events.length, 1);
  assert.equal(rest.events[0].data.tick, 14);
  assert.equal(rest.hasMore, false);
  assert.notEqual(rest.events[0].eventId, page.events[0].eventId);
});

test("age limits report gaps and invalid filters or mismatched cursors fail closed", async (t) => {
  // The SDK applies the age limit a second time using the process clock.
  t.mock.method(Date, "now", () => 13_500);
  const { poll, advance } = fixture();
  const { cursor } = (await poll(null)).result;
  advance(3_500);
  const recent = (await poll(cursor, "all", { maxAgeMs: 1_000 })).result;
  assert.equal(recent.truncated, true);
  assert.equal(recent.events.length, 1);
  assert.equal(recent.events[0].data.tick, 13);
  for (const call of [poll(null, "unknown"), poll(cursor, "odd"), poll("bad")]) {
    assert.equal((await call).error.code, -32602);
  }
});

test("a full page followed only by filtered ticks needs no immediate poll", async () => {
  const { poll, advance } = fixture();
  const { cursor } = (await poll(null, "even")).result;
  advance(3_000);
  const page = (await poll(cursor, "even", { maxEvents: 1 })).result;
  assert.equal(page.events.length, 1);
  assert.equal(page.hasMore, false);
  assert.equal(page.cursor, (await poll(null, "even")).result.cursor);
});

test("the default filter accepts both parities and bounds stale replay", async () => {
  const { rpc, advance } = fixture();
  const request = (cursor: string | null) => rpc("events/poll", { name: "clock-tick", cursor });
  const first = (await request(null)).result;
  advance(125_000);
  const page = (await request(first.cursor)).result;
  assert.equal(page.truncated, true);
  assert.deepEqual(page.events[0].data, { tick: 16, parity: "even" });
  assert.deepEqual(page.events[1].data, { tick: 17, parity: "odd" });
  const last = (await request(page.cursor)).result;
  assert.equal(last.truncated, false);
  assert.equal(last.hasMore, false);
  assert.equal(last.events.at(-1).data.tick, 135);
});

test("the clock tool works with modern discovery and legacy initialize", async () => {
  const { rpc } = fixture();
  const init = await rpc(
    "initialize",
    { protocolVersion: legacy, capabilities: {}, clientInfo },
    legacy,
  );
  assert.equal(init.result.capabilities.extensions?.[extension], undefined);
  for (const version of [modern, legacy]) {
    const tools = (await rpc("tools/list", {}, version)).result.tools;
    assert.equal(tools[0].name, "clock_now");
    const call = await rpc("tools/call", { name: "clock_now", arguments: {} }, version);
    assert.equal(call.result.content[0].text, "10");
  }
});
