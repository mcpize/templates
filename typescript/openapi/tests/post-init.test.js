import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { validate } from "../scripts/post-init.js";

const script = fileURLToPath(new URL("../scripts/post-init.js", import.meta.url));

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "openapi test "));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  return {
    cwd,
    generate(options = {}) {
      const env = {
        ...process.env,
        MCPIZE_PROJECT_DIR: cwd,
        MCPIZE_INIT_FROM_URL: "",
        MCPIZE_INIT_FROM_FILE: "",
        ...options,
      };
      return spawnSync(process.execPath, [script], { env, cwd, encoding: "utf8" });
    },
  };
}

test("exactly one source is required", (t) => {
  const { generate } = fixture(t);
  for (const result of [
    generate(),
    generate({ MCPIZE_INIT_FROM_URL: "https://example.test", MCPIZE_INIT_FROM_FILE: "api.json" }),
  ]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /exactly one/);
  }
});

test("an existing source tree is never replaced", (t) => {
  const { generate, cwd } = fixture(t);
  fs.mkdirSync(path.join(cwd, "src"));
  const source = path.join(cwd, "src", "index.ts");
  fs.writeFileSync(source, "untouched");
  // CLI 1.3.0 already changes cwd to the project when passing a relative --dir.
  for (const dir of [cwd, "./sample"]) {
    const result = generate({ MCPIZE_PROJECT_DIR: dir, MCPIZE_INIT_FROM_FILE: "missing.json" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Existing src/);
  }
  assert.equal(fs.readFileSync(source, "utf8"), "untouched");
});

test("invalid inputs do not leak URLs or filenames", (t) => {
  const { generate } = fixture(t);
  for (const result of [
    generate({ MCPIZE_INIT_FROM_URL: "https://demo:synthetic-secret@example.test/spec" }),
    generate({ MCPIZE_INIT_FROM_FILE: "missing synthetic-secret.yaml" }),
  ]) {
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-secret/);
  }
});

test("only self-contained documents without embedded server credentials are accepted", () => {
  const spec = {
    openapi: "3.0.3",
    info: { title: "Test", version: "1.0" },
    servers: [{ url: "https://api.example.test" }],
    paths: { "/test": { get: { responses: { 200: { description: "OK" } } } } },
  };
  assert.doesNotThrow(() => validate(spec));
  assert.throws(() => validate({ ...spec, paths: {} }), /nonempty paths/);
  assert.throws(() => validate({ ...spec, servers: [{ url: "https://api.example.test?a=secret" }] }));
  assert.throws(() => validate({ ...spec, components: { $ref: "./components.yaml" } }), /Bundle/);
});
