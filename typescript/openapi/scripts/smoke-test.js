// Smoke test — verifies the MCP server is running and responding correctly.
// Usage: npm run test:smoke (server must be running on PORT or 8080)
//
// Repeats initialize + tools/list sequentially and concurrently to prove the
// server survives more than one request (stateless, fresh server per request).

import assert from "node:assert/strict";

const BASE = `http://127.0.0.1:${process.env.PORT || 8080}`;
const MODERN = "2026-07-28";
const CLIENT = { name: "smoke-test", version: "1.0.0" };
const ROUNDS = Number(process.env.SMOKE_ROUNDS) || 5;
const HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

async function rpc(method, params = {}, modern = false) {
  const headers = { ...HEADERS };
  if (modern) {
    headers["MCP-Protocol-Version"] = MODERN;
    headers["Mcp-Method"] = method;
    params._meta = {
      "io.modelcontextprotocol/protocolVersion": MODERN,
      "io.modelcontextprotocol/clientInfo": CLIENT,
      "io.modelcontextprotocol/clientCapabilities": {},
    };
  }
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  if (!modern) {
    // Older clients call response.json() even when their Accept header permits SSE.
    assert.match(res.headers.get("content-type") ?? "", /^application\/json\b/i, method);
  }
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.code}`);
  return body;
}

async function round(protocolVersion = "2025-03-26") {
  const init = await rpc("initialize", {
    protocolVersion,
    capabilities: {},
    clientInfo: CLIENT,
  });
  assert.equal(init.result.protocolVersion, protocolVersion);
  const { result } = await rpc("tools/list");
  const tools = result?.tools || [];
  if (!tools.length) throw new Error("No tools registered");
  return tools;
}

async function main() {
  // 1. Health check
  const health = await fetch(`${BASE}/health`);
  if (!health.ok) throw new Error(`Health check failed: ${health.status}`);
  console.log("✓ Health check passed");

  // 2. Initialize + list tools
  const tools = await round();
  assert.deepEqual(await round("2025-11-25"), tools);
  console.log("✓ Legacy initialize and tools/list return JSON for both revisions");
  const discovery = await rpc("server/discover", {}, true);
  assert.ok(discovery.result.capabilities.tools);
  const current = await rpc("tools/list", {}, true);
  assert.deepEqual(current.result.tools.map(t => t.name), tools.map(t => t.name));
  console.log(`✓ Same ${tools.length} tool(s) with initialize and server/discover`);

  // 3. Repeat sequentially, then concurrently
  for (let i = 0; i < ROUNDS; i++) await round();
  console.log(`✓ ${ROUNDS} sequential rounds passed`);

  await Promise.all(Array.from({ length: ROUNDS }, () => round()));
  console.log(`✓ ${ROUNDS} concurrent rounds passed`);

  // 4. Still healthy afterwards
  const after = await fetch(`${BASE}/health`);
  if (!after.ok) throw new Error(`Health check after load failed: ${after.status}`);
  console.log("✓ Server still healthy");
}

main().catch((err) => {
  console.error("✖", err.message);
  process.exit(1);
});
