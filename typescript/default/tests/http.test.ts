import { once } from "node:events";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../src/server.js";

const host = "127.0.0.1";
const { app, close } = createApp(host);
const server = app.listen(0, host);
let url: string;

beforeAll(async () => {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
  url = `http://${host}:${address.port}`;
});

afterAll(async () => {
  server.close();
  await close();
});

const modern = "2026-07-28";
const clientInfo = { name: "template-test", version: "1.0" };
let sequence = 0;

async function rpc(
  version: string,
  method: string,
  params: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
) {
  const id = ++sequence;
  const meta = {
    "io.modelcontextprotocol/protocolVersion": modern,
    "io.modelcontextprotocol/clientInfo": clientInfo,
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  const response = await fetch(url + "/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(method !== "initialize" ? { "MCP-Protocol-Version": version } : {}),
      ...(version === modern ? { "Mcp-Method": method } : {}),
      ...(version === modern && params.name ? { "Mcp-Name": String(params.name) } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id, method,
      params: version === modern ? { ...params, _meta: meta } : params,
    }),
  });
  expect(response.headers.get("content-type")).toContain("application/json");
  const body = await response.json();
  expect(body.id).toBe(id);
  return { ...body, status: response.status, charge: response.headers.get("x-mcpize-charge") };
}

it("serves the health probe", async () => {
  const res = await fetch(url + "/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "healthy" });
});

it.each(["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25", modern])(
  "serves the same JSON tools on MCP %s",
  async (version) => {
    if (version === modern) {
      const probe = await rpc(version, "server/discover");
      expect(probe.result.supportedVersions).toContain(modern);
      expect(probe.result.capabilities.tools).toBeDefined();
    } else {
      const init = await rpc(version, "initialize", {
        protocolVersion: version, capabilities: {}, clientInfo,
      });
      expect(init.result.protocolVersion).toBe(version);
    }
    const list = await rpc(version, "tools/list");
    expect(list.result.tools.map((tool: { name: string }) => tool.name)).toEqual(["hello", "echo"]);
    expect(list.charge).toBeNull();

    const call = (name: string, args: object) => rpc(version, "tools/call", { name, arguments: args });
    const hello = await call("hello", { name: "World" });
    expect(hello.result.structuredContent).toEqual({ message: "Hello, World! Welcome to MCP." });
    expect(JSON.parse(hello.result.content[0].text)).toEqual(hello.result.structuredContent);
    expect(hello.charge).toBeNull();
    const echo = await call("echo", { text: "hello" });
    expect(echo.result.structuredContent.echo).toBe("hello");
    expect(Date.parse(echo.result.structuredContent.timestamp)).not.toBeNaN();
    expect(echo.charge).toBeNull();
  },
);

it("does not accept inconsistent modern headers as a legacy call", async () => {
  const mismatch = await rpc(modern, "tools/list", {}, { "Mcp-Method": "tools/call" });
  expect(mismatch.status).toBe(400);
  expect(mismatch.error.code).toBe(-32020);
  expect(mismatch.charge).toBeNull();
});

it("rejects malformed JSON without echoing the body", async () => {
  const res = await fetch(url + "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{private-input",
  });
  expect(res.status).toBe(400);
  expect(await res.text()).not.toContain("private-input");
});

it("rejects unsupported content types before reading the body", async () => {
  const res = await fetch(url + "/mcp", { method: "POST", body: "{}" });
  expect(res.status).toBe(415);
  expect(res.headers.has("x-mcpize-charge")).toBe(false);
});
