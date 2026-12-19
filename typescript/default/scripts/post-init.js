#!/usr/bin/env node
import fs from "node:fs";

// The CLI sets package.json.name before running this hook in the project.
// The server reads its metadata directly from the manifest.
const { name } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
lock.name = lock.packages[""].name = name;
fs.writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
const readme = fs.readFileSync("README.md", "utf8");
fs.writeFileSync("README.md", readme.replaceAll("my-mcp-server", () => name));
