#!/usr/bin/env node

/**
 * Post-init script for OpenAPI template
 *
 * Environment variables (from mcpize init options):
 * - MCPIZE_INIT_FROM_URL: OpenAPI spec URL
 * - MCPIZE_INIT_FROM_FILE: Local OpenAPI spec file path
 * - MCPIZE_PROJECT_DIR: Target project directory
 * - MCPIZE_PROJECT_NAME: Project name
 *
 * openapi-mcp-generator 4.1.0 emits a Hono + fetch-to-node transport that is
 * broken with @modelcontextprotocol/sdk >= 1.26: it reads the body with
 * c.req.json() and then hands the already-consumed stream to the SDK
 * ("ReadableStream is locked"), and it connects ONE module-level Server to
 * every transport ("Already connected to a transport"). So we keep the
 * generated tools (src/index.ts) but turn the Server into a per-request
 * factory and replace src/streamable-http.ts with a stateless Express
 * transport that follows the SDK docs (simpleStatelessStreamableHttp.ts).
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const GENERATOR = "openapi-mcp-generator@4.1.0";

// Deps used only by the generated Hono transport we replace below.
const TRANSPORT_ONLY_DEPS = [
  "hono",
  "@hono/node-server",
  "fetch-to-node",
  "uuid",
  "@types/uuid",
  "shx",
];

const projectDir = process.env.MCPIZE_PROJECT_DIR || process.cwd();
const projectName = process.env.MCPIZE_PROJECT_NAME || "my-openapi-mcp";
const fromUrl = process.env.MCPIZE_INIT_FROM_URL;
const fromFile = process.env.MCPIZE_INIT_FROM_FILE;

// Determine input source
const input = fromUrl || fromFile;

if (!input) {
  console.log("No OpenAPI spec provided. Skipping generation.");
  console.log("You can generate later with:");
  console.log("  mcpize init . --template openapi --from-url <url>");
  process.exit(0);
}

const generatedDir = path.join(projectDir, ".generated");

console.log(`Generating MCP server from: ${input}`);

try {
  // 1. Run openapi-mcp-generator into temp directory (pinned version)
  console.log(`Running ${GENERATOR}...`);
  execSync(
    `npx -y ${GENERATOR} --input "${input}" --output "${generatedDir}" --transport=streamable-http`,
    { stdio: "inherit" },
  );

  // 2. Copy src/ from generated to project
  const generatedSrc = path.join(generatedDir, "src");
  const projectSrc = path.join(projectDir, "src");

  if (!fs.existsSync(generatedSrc)) {
    throw new Error("Generator produced no src/ directory");
  }
  if (fs.existsSync(projectSrc)) {
    fs.rmSync(projectSrc, { recursive: true });
  }
  copyDir(generatedSrc, projectSrc);
  console.log("Copied generated source files.");

  // 3. Merge dependencies from generated package.json. The template's ranges
  // win (MCP SDK, zod, express, @types/node, typescript): the generator pins
  // outdated ones (e.g. sdk ^1.10.0, typescript ^5.8.3). Transport-only deps
  // are dropped because we replace that file.
  const generatedPkgPath = path.join(generatedDir, "package.json");
  const projectPkgPath = path.join(projectDir, "package.json");

  if (fs.existsSync(generatedPkgPath) && fs.existsSync(projectPkgPath)) {
    const generatedPkg = JSON.parse(fs.readFileSync(generatedPkgPath, "utf-8"));
    const projectPkg = JSON.parse(fs.readFileSync(projectPkgPath, "utf-8"));

    projectPkg.dependencies = {
      ...withoutTransportDeps(generatedPkg.dependencies),
      ...projectPkg.dependencies,
    };
    projectPkg.devDependencies = {
      ...withoutTransportDeps(generatedPkg.devDependencies),
      ...projectPkg.devDependencies,
    };

    // Take description from generated if not set
    if (
      !projectPkg.description ||
      projectPkg.description === "MCP server generated from OpenAPI spec"
    ) {
      projectPkg.description =
        generatedPkg.description || `MCP Server for ${projectName}`;
    }

    fs.writeFileSync(projectPkgPath, JSON.stringify(projectPkg, null, 2) + "\n");
    console.log("Merged dependencies into package.json.");
  }

  // 4. Turn the module-level Server into a per-request factory and point
  // main() at our transport (PORT default 8080 for Cloud Run).
  const indexPath = path.join(projectSrc, "index.ts");
  fs.writeFileSync(indexPath, patchIndex(fs.readFileSync(indexPath, "utf-8")));
  console.log("Patched src/index.ts (per-request server factory, PORT 8080).");

  // 5. Replace the generated Hono transport with a stateless Express one.
  fs.writeFileSync(path.join(projectSrc, "streamable-http.ts"), transportSource());
  console.log("Wrote src/streamable-http.ts (stateless Streamable HTTP + /health).");

  // 6. Clean up generated directory
  fs.rmSync(generatedDir, { recursive: true });
  console.log("Cleaned up temporary files.");

  console.log("\nOpenAPI MCP server generated successfully!");
} catch (error) {
  console.error("Failed to generate MCP server:", error.message);

  // Clean up on failure
  if (fs.existsSync(generatedDir)) {
    fs.rmSync(generatedDir, { recursive: true });
  }

  process.exit(1);
}

function withoutTransportDeps(deps = {}) {
  return Object.fromEntries(
    Object.entries(deps).filter(([name]) => !TRANSPORT_ONLY_DEPS.includes(name)),
  );
}

/**
 * Rewrite generated src/index.ts:
 *   const server = new Server(...);            -> removed
 *   server.setRequestHandler(ListTools...)      \
 *   server.setRequestHandler(CallTool...)       / -> export function createServer()
 *   setupStreamableHttpServer(server, <port>)   -> (createServer, PORT || 8080)
 * Fails loudly if the generator output no longer matches.
 */
function patchIndex(src) {
  const serverDecl =
    /\/\*\*\s*\n\s*\* MCP Server instance\s*\n\s*\*\/\s*\nconst server = new Server\(([\s\S]*?)\n\);\n/;
  const handlers =
    /server\.setRequestHandler\(ListToolsRequestSchema,[\s\S]*?\n\}\);\n\s*server\.setRequestHandler\(CallToolRequestSchema,[\s\S]*?\n\}\);\n/;
  const setupCall = /setupStreamableHttpServer\(server,[^;\n]*\);/;

  const declMatch = src.match(serverDecl);
  const handlersMatch = src.match(handlers);
  if (!declMatch || !handlersMatch || !setupCall.test(src)) {
    throw new Error(
      `Unexpected ${GENERATOR} output in src/index.ts — cannot apply server factory patch`,
    );
  }

  const indent = (code) => code.replace(/^(?=.)/gm, "  ");
  const factory = `/**
 * Build a FRESH MCP Server per request.
 *
 * In stateless Streamable HTTP mode the SDK allows a Server to be connected to
 * exactly ONE transport; reusing a module-level instance throws "Already
 * connected to a transport" on the second request. The HTTP handler in
 * streamable-http.ts calls this factory for every request.
 */
export function createServer(): Server {
  const server = new Server(${declMatch[1]}
  );

${indent(handlersMatch[0].trimEnd())}

  return server;
}
`;

  return src
    .replace(serverDecl, "")
    .replace(handlers, () => factory)
    .replace(
      setupCall,
      'setupStreamableHttpServer(createServer, parseInt(process.env.PORT || "8080"));',
    );
}

/**
 * Stateless Streamable HTTP transport (SDK 1.32.1 docs/server.md,
 * src/examples/server/simpleStatelessStreamableHttp.ts).
 */
function transportSource() {
  return `/**
 * Stateless Streamable HTTP transport (generated by MCPize post-init).
 *
 * Every POST /mcp gets a fresh Server + StreamableHTTPServerTransport, so
 * requests are independent and any Cloud Run instance can serve any request.
 * See @modelcontextprotocol/sdk docs/server.md ("Stateless vs stateful").
 */
import express, { Request, Response } from "express";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

function methodNotAllowed(_req: Request, res: Response) {
  res.status(405).set("Allow", "POST").json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed." },
    id: null,
  });
}

export async function setupStreamableHttpServer(
  createServer: () => Server,
  port = 8080,
) {
  const app = express();
  app.use(express.json());

  // Health check endpoint (Docker HEALTHCHECK, Cloud Run probes)
  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "healthy" });
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    const server = createServer();
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        transport.close();
        server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  // Stateless server: no SSE stream (GET) and no sessions to end (DELETE)
  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  // JSON error handler (Express defaults to HTML errors, e.g. on bad JSON)
  app.use((err: { status?: number; type?: string }, _req: Request, res: Response, _next: express.NextFunction) => {
    const parseError = err.type === "entity.parse.failed";
    res.status(err.status ?? 500).json({
      jsonrpc: "2.0",
      error: parseError
        ? { code: -32700, message: "Parse error" }
        : { code: -32603, message: "Internal server error" },
      id: null,
    });
  });

  return app.listen(port, (error?: Error) => {
    if (error) {
      console.error("Failed to start server:", error);
      process.exit(1);
    }
    console.error(\`MCP Streamable HTTP server running at http://localhost:\${port}\`);
    console.error(\`- MCP endpoint: http://localhost:\${port}/mcp\`);
    console.error(\`- Health check: http://localhost:\${port}/health\`);
  });
}
`;
}

/**
 * Recursively copy directory
 */
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
