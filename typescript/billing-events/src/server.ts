import { createRequire } from "node:module";
import {
  localhostHostValidation,
  localhostOriginValidation,
  NodeStreamableHTTPServerTransport,
  toNodeHandler,
  toWebRequest,
} from "@modelcontextprotocol/node";
import { createMcpHandler, isLegacyRequest, McpServer } from "@modelcontextprotocol/server";
import express, { type ErrorRequestHandler } from "express";
import { z } from "zod/v4";
import { hello, echo, analyze } from "./tools.js";
import { createBilling } from "./billing.js";

const billing = createBilling();
const { name, version } = createRequire(import.meta.url)("../package.json");

// Both protocol generations share these tools. Each request gets a fresh server.
function createMcpServer() {
  const server = new McpServer({ name, version });

  server.registerTool(
    "hello",
    {
      title: "Hello Tool",
      description: "Returns a greeting message",
      inputSchema: z.object({ name: z.string().describe("Name to greet") }),
      outputSchema: z.object({ message: z.string() }),
    },
    ({ name }) => {
      const output = hello(name);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    },
  );

  server.registerTool(
    "echo",
    {
      title: "Echo Tool",
      description: "Echoes back the input text",
      inputSchema: z.object({ text: z.string().describe("Text to echo") }),
      outputSchema: z.object({ echo: z.string(), timestamp: z.string() }),
    },
    ({ text }) => {
      const output = echo(text);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    },
  );

  server.registerTool(
    "analyze",
    {
      title: "Premium Analysis",
      description: "Perform premium analysis (charged per use)",
      inputSchema: z.object({ data: z.string().describe("Data to analyze") }),
      outputSchema: z.object({ result: z.string(), tokens: z.number() }),
    },
    ({ data }) => {
      const output = analyze(data);
      // Configure this event in MCPize before making the tool available.
      // Charge only after the operation succeeds.
      billing.charge("premium-analysis");
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    },
  );

  return server;
}

export function createApp(host: string) {
  const app = express();
  app.disable("x-powered-by");
  const local = ["127.0.0.1", "localhost", "::1"].includes(host);
  const checkHost = localhostHostValidation();
  const checkOrigin = localhostOriginValidation();
  const modern = createMcpHandler(createMcpServer, { legacy: "reject" });
  const handleModern = toNodeHandler(modern);

  app.get("/health", (_req, res) => {
    res.json({ status: "healthy" });
  });

  app.use("/mcp", (req, res, next) => {
    if (local && !checkHost(req, res)) return;
    if (checkOrigin(req, res)) next();
  });

  app.post("/mcp", express.json(), billing.middleware(), async (req, res) => {
    if (!req.is("application/json")) {
      res.status(415).json({ error: "Expected application/json" });
      return;
    }
    // Let the SDK validate modern headers and the per-request _meta envelope.
    const request = await toWebRequest(req, req.body);
    if (!(await isLegacyRequest(request, req.body))) {
      return handleModern(req, res, req.body);
    }

    // Preserve JSON responses for older MCPize clients. The default v2
    // legacy fallback would send them a single result over SSE instead.
    const server = createMcpServer();
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once("close", () => { void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Keep exception details and request data out of responses and logs.
  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) return res.end();
    const status = error?.status === 413 ? 413 : error?.status === 400 ? 400 : 500;
    res.status(status).json({ error: status === 500 ? "Internal server error" : "Invalid request" });
  };
  app.use(onError);
  return { app, close: modern.close };
}
