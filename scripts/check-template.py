"""Exercise fresh CLI projects on loopback. Requires Node 22.20+, mcpize and uv for Python."""

import argparse
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = sorted(str(path.parent.relative_to(ROOT)) for path in ROOT.glob("*/*/template.config.json"))
MODERN = "2026-07-28"
LEGACY = "2025-11-25"
CLIENT = {"name": "template-check", "version": "1.0"}
EVENTS = "io.modelcontextprotocol/events"
HOST = "127.0.0.1"


def request(port, path, headers=None, data=None):
    """Do not follow redirects, use a proxy or contact any remote service."""
    conn = http.client.HTTPConnection(HOST, port, timeout=10)
    try:
        conn.request("GET" if data is None else "POST", path, data, headers or {})
        response = conn.getresponse()
        assert response.status == 200, (path, response.status)
        return response.read().decode()
    finally:
        conn.close()


def rpc(port, method, params=None, *, modern=True):
    values = dict(params or {})
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if modern:
        headers.update({"MCP-Protocol-Version": MODERN, "Mcp-Method": method})
        if "name" in values:
            headers["Mcp-Name"] = values["name"]
        values["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": MODERN,
            "io.modelcontextprotocol/clientInfo": CLIENT,
            "io.modelcontextprotocol/clientCapabilities": {"extensions": {EVENTS: {}}},
        }
    elif method != "initialize":
        headers["MCP-Protocol-Version"] = LEGACY
    data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": values})
    body = request(port, "/mcp", headers, data)
    # Some stateless legacy transports send one terminal response as SSE.
    if not body.lstrip().startswith("{"):
        body = next(line[5:].strip() for line in body.splitlines() if line.startswith("data:"))
    reply = json.loads(body)
    assert reply.get("id") == 1 and "result" in reply, (method, reply.get("error"))
    return reply["result"]


def check_http(template, port):
    params = {"protocolVersion": LEGACY, "capabilities": {}, "clientInfo": CLIENT}
    legacy = rpc(port, "initialize", params, modern=False)
    assert legacy["protocolVersion"] == LEGACY
    previous = rpc(port, "tools/list", modern=False)["tools"]
    info = rpc(port, "server/discover")
    assert MODERN in info["supportedVersions"]
    tools = rpc(port, "tools/list")["tools"]
    assert tools and sorted(t["name"] for t in tools) == sorted(t["name"] for t in previous)

    if template.endswith("/events") or template == "node/chatgpt-webhook-clock":
        assert EVENTS in info["capabilities"]["extensions"]
        (event,) = rpc(port, "events/list")["events"]
        if template.startswith("node/"):
            assert event["name"] == "clock.tick" and event["delivery"] == ["webhook"]
        else:
            assert event["name"] == "clock-tick" and event["delivery"] == ["poll"]
            params = {"name": event["name"], "arguments": {}, "cursor": None}
            first = rpc(port, "events/poll", params)
            assert not first["events"] and first["cursor"]
            params.update(cursor=first["cursor"], maxEvents=1)
            time.sleep(first["nextPollMs"] / 1000 + 0.05)
            batch = rpc(port, "events/poll", params)
            assert batch["events"] and batch["events"][0]["eventId"]
            assert rpc(port, "events/poll", params)["events"] == batch["events"]


def check(template, root):
    name = "sample-" + template.replace("/", "-")
    project = root / name
    # Keep real service credentials and the developer's CLI session out of each project.
    env = {k: os.environ[k] for k in ("PATH", "LANG", "UV_PYTHON", "TMPDIR") if k in os.environ}
    env.update(HOME=str(root), MCPIZE_TEMPLATES_DIR=str(ROOT), CI="true", NO_UPDATE_NOTIFIER="1",
               HOST=HOST, TICK_MS="200")

    def run(*cmd, cwd=project):
        subprocess.run(cmd, check=True, cwd=cwd, env=env, timeout=240)

    print(f"\nChecking {template}", flush=True)
    spec = ROOT / "scripts" / "sample api.yaml"
    args = ["--from-file", str(spec)] if template.endswith("/openapi") else []
    run("mcpize", "init", name, "--template", template, "--no-git", "--no-install", *args, cwd=root)
    assert (project / "mcpize.yaml").is_file()
    assert not (project / ".git").exists() and not (project / ".env").exists()

    if template.startswith("python/"):
        run("uv", "sync", "--frozen")
        python = ".venv/bin/python"
        if template == "python/events":
            run(python, "-m", "unittest", "discover", "-s", "tests")
            command = [python, "src/server.py"]
        else:
            run(python, "-m", "pytest", "-q")
            module = "server.main" if template == "python/openapi" else name.replace("-", "_") + ".server"
            command = [python, "-m", module]
    else:
        run("npm", "ci", "--no-audit", "--no-fund")
        run("npm", "test")
        if template.startswith("typescript/"):
            run("npm", "run", "build")
            command = ["node", "dist/index.js"]
        else:
            command = ["node", "server.mjs"]

    with socket.socket() as sock:
        sock.bind((HOST, 0))
        port = sock.getsockname()[1]
    env["PORT"] = str(port)
    with subprocess.Popen(command, cwd=project, env=env) as server:
        try:
            for _ in range(150):
                if server.poll() is not None:
                    raise RuntimeError(f"{template} exited before readiness")
                try:
                    request(port, "/health")
                    break
                except ConnectionRefusedError:
                    time.sleep(0.1)
            else:
                raise TimeoutError(f"{template} did not start")
            check_http(template, port)
            if (project / "scripts/smoke-test.js").is_file():
                run("npm", "run", "test:smoke")
            if template == "python/events":
                run(python, "scripts/check_clock.py")
        finally:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
    print(f"Passed {template}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("template", nargs="?", choices=TEMPLATES)
    parser.add_argument("--list", action="store_true", help="Print the CI matrix as JSON")
    args = parser.parse_args()
    if args.list:
        print(json.dumps(TEMPLATES))
    else:
        with tempfile.TemporaryDirectory(prefix="mcpize-ci-") as directory:
            for template in ([args.template] if args.template else TEMPLATES):
                check(template, Path(directory))
