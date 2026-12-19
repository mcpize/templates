import { createServer } from "node:http";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { createClock } from "./clock.js";

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "127.0.0.1";
const local = ["127.0.0.1", "localhost", "::1"].includes(host);
const validateHost = localhostHostValidation();
const validateOrigin = localhostOriginValidation();
const handle = toNodeHandler(createClock(Number(process.env.TICK_MS ?? 5_000)));

createServer((req, res) => {
  const path = req.url?.split("?")[0];
  if (path === "/health") return res.end("ok");
  if (path !== "/mcp") return res.writeHead(404).end();
  if (local && !validateHost(req, res)) return;
  if (!validateOrigin(req, res)) return;
  return handle(req, res);
}).listen(port, host, () => console.log(`Listening on http://${host}:${port}/mcp`));
