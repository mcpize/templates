// Smoke test — verifies the MCP server is running and responding correctly.
// Usage: npm run test:smoke (server must be running on PORT or 8080)
//
// Repeats initialize + tools/list sequentially and concurrently to prove the
// server survives more than one request (stateless, fresh server per request).

const BASE = `http://localhost:${process.env.PORT || 8080}`;
const ROUNDS = Number(process.env.SMOKE_ROUNDS) || 5;
const HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

async function rpc(method, params = {}) {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body;
}

async function round() {
  await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "1.0.0" },
  });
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
  console.log("✓ Initialize passed");
  console.log(
    `✓ Found ${tools.length} tool(s): ${tools.map((t) => t.name).join(", ")}`,
  );

  // 3. Repeat sequentially, then concurrently
  for (let i = 0; i < ROUNDS; i++) await round();
  console.log(`✓ ${ROUNDS} sequential rounds passed`);

  await Promise.all(Array.from({ length: ROUNDS }, round));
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
