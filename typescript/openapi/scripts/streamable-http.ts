import { createServer } from "node:http";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import {
  createMcpHandler,
  isLegacyRequest,
  type Server,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";

export function setupStreamableHttpServer(factory: () => Server) {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? (process.env.K_SERVICE ? "0.0.0.0" : "127.0.0.1");
  const local = ["127.0.0.1", "localhost", "::1"].includes(host);
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();
  const modern = createMcpHandler(factory, { legacy: "reject" });
  const handle = toNodeHandler({
    async fetch(request) {
      if (!(await isLegacyRequest(request))) return modern.fetch(request);

      // Older MCPize clients read a single JSON response. The default v2
      // fallback would return the same JSON-RPC result in an SSE stream.
      const server = factory();
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      try {
        await server.connect(transport);
        return await transport.handleRequest(request);
      } finally {
        await server.close();
      }
    },
  });
  const http = createServer((req, res) => {
    const path = req.url?.split("?")[0];
    if (path === "/health") {
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ status: "healthy" }));
    }
    if (path !== "/mcp") return res.writeHead(404).end();
    if (local && !validateHost(req, res)) return;
    if (!validateOrigin(req, res)) return;
    if (req.method !== "POST") return res.writeHead(405, { Allow: "POST" }).end();
    return handle(req, res);
  });
  http.once("close", () => { void modern.close(); });
  return http.listen(port, host, () => console.log(`Listening for MCP on port ${port}`));
}
