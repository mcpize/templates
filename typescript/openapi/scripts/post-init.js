#!/usr/bin/env node
// Code generation is isolated from the target project's dependencies and source.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// CLI 1.3.0 runs here with cwd already set to the possibly relative --dir.
const dir = process.env.MCPIZE_PROJECT_DIR || "";
const root = path.isAbsolute(dir) ? dir : process.cwd();
const scripts = path.dirname(fileURLToPath(import.meta.url));
const fromUrl = process.env.MCPIZE_INIT_FROM_URL;
const fromFile = process.env.MCPIZE_INIT_FROM_FILE;
const target = path.join(root, "src");
const maxBytes = 16 * 1024 * 1024;

// Keep raw network errors, input URLs, generation logs and document excerpts private.
class SetupError extends Error {}

function checkUrl(value, download = false) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.hash || (!download && url.search) || /\s/.test(value)) {
    throw new SetupError("Use HTTP(S) URLs without credentials. Keep query strings out of server URLs.");
  }
  return url;
}

async function readSpec() {
  if (fromFile) {
    const stat = fs.statSync(fromFile);
    if (!stat.isFile() || stat.size > maxBytes) {
      throw new SetupError("Provide a regular OpenAPI file up to 16 MiB.");
    }
    return fs.readFileSync(fromFile, "utf8");
  }
  const response = await fetch(checkUrl(fromUrl, true), { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) {
    throw new SetupError("Cannot download OpenAPI document (HTTP " + response.status + ").");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new SetupError("OpenAPI document exceeds 16 MiB.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function validate(spec) {
  if (!String(spec?.openapi).startsWith("3.") || !spec.info || !Object.keys(spec.paths ?? {}).length) {
    throw new SetupError("Provide an OpenAPI 3 document with info and nonempty paths.");
  }
  // The download URL itself can be signed. Only its origin belongs in generated code.
  if (!spec.servers?.length && fromUrl) spec.servers = [{ url: "/" }];
  if (!spec.servers?.length) throw new SetupError("Set servers[0].url in the OpenAPI document.");
  for (const server of spec.servers) {
    if (fromUrl && server.url.startsWith("/") && !server.url.startsWith("//")) {
      server.url = new URL(server.url, new URL(fromUrl).origin).href;
    }
    checkUrl(server.url);
  }
  // The generator resolves references. Require a single bundled document.
  const scan = (node) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.$ref === "string" && !node.$ref.startsWith("#")) {
      throw new SetupError("Bundle external OpenAPI references before generating the server.");
    }
    if (Array.isArray(node.servers)) {
      for (const server of node.servers) {
        if (typeof server?.url === "string") checkUrl(new URL(server.url, spec.servers[0].url).href);
      }
    }
    Object.values(node).forEach(scan);
  };
  scan(spec);
}

function generate(temp, content) {
  for (const name of ["package.json", "package-lock.json"]) {
    fs.copyFileSync(path.join(scripts, "generator", name), path.join(temp, name));
  }
  const env = { ...process.env };
  delete env.MCPIZE_INIT_FROM_URL;
  delete env.MCPIZE_INIT_FROM_FILE;
  const options = { cwd: temp, env, stdio: "pipe", timeout: 120_000 };
  // Only constant npm arguments go through cmd.exe on Windows. The source path
  // and URL are never passed to a shell, npm, or the generator.
  execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
    ...options,
    shell: process.platform === "win32",
  });
  const require = createRequire(path.join(temp, "package.json"));
  const spec = require("yaml").parse(content, { maxAliasCount: 100, stringKeys: true });
  validate(spec);
  fs.writeFileSync(path.join(temp, "spec.json"), JSON.stringify(spec));
  execFileSync(process.execPath, [
    "node_modules/openapi-mcp-generator/bin/openapi-mcp-generator.js",
    "--input", "spec.json", "--output", "generated", "--transport=streamable-http",
  ], options);

  const src = path.join(temp, "generated", "src");
  const index = path.join(src, "index.ts");
  const generated = fs.readFileSync(index, "utf8");
  const startup = "setupStreamableHttpServer(createServer, Number(process.env.PORT) || 3000)";
  if (!generated.includes("export function createServer(") || !generated.includes(startup)) {
    throw new SetupError("Unexpected generator output. Verify the pinned generator version.");
  }
  // The generator logs upstream URLs and error bodies. Omit those statements
  // and use the same local-only defaults and HTTP adapter as other MCPize examples.
  const patched = generated
    .replace(startup, "setupStreamableHttpServer(createServer)")
    .replace(/^[ \t]*console\.(?:error|warn|log)\(.*\);[ \t]*\r?\n/gm, "");
  fs.writeFileSync(index, patched);
  fs.copyFileSync(path.join(scripts, "streamable-http.ts"), path.join(src, "streamable-http.ts"));
  if (fs.existsSync(target)) throw new SetupError("The target src already exists.");
  fs.renameSync(src, target);
}

async function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19)) {
    throw new SetupError("The OpenAPI generator requires Node.js 22.19 or later.");
  }
  if (Boolean(fromUrl) === Boolean(fromFile)) {
    throw new SetupError("Provide exactly one of --from-file or --from-url.");
  }
  if (fs.existsSync(target)) {
    throw new SetupError("Existing src directory. Generate in a new directory and review the diff.");
  }
  const content = await readSpec();
  const temp = fs.mkdtempSync(path.join(root, ".generated-"));
  try {
    generate(temp, content);
    console.log("Generated OpenAPI tools and Streamable HTTP server in src/.");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof SetupError ? error.message :
      "OpenAPI generation failed. Check npm registry access and the JSON or YAML specification.");
    process.exitCode = 1;
  });
}
