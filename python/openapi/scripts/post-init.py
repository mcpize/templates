#!/usr/bin/env python3
"""Bundle one trusted OpenAPI document during mcpize init.

The template's postInit command supplies PyYAML through uv before project install.
"""

import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen

import yaml

TEMPLATE_NAME = "my-openapi-mcp"
MAX_BYTES = 16 * 1024 * 1024
PLACEHOLDER = {
    "openapi": "3.0.0",
    "info": {
        "title": "Placeholder API",
        "description": (
            "This file will be replaced during mcpize init with your actual OpenAPI spec"
        ),
        "version": "1.0.0",
    },
    "servers": [{"url": "https://api.example.com"}],
    "paths": {},
}


def http_url(value: str, *, download: bool = False) -> str:
    """Only the download URL may contain a query. Never write it into the project."""
    parsed = urlsplit(value)
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.hostname
        or parsed.username is not None
        or parsed.fragment
        or (parsed.query and not download)
        or any(c.isspace() for c in value)
    ):
        raise ValueError
    return value


def load_document(source: str, filename: str) -> dict:
    if source:
        with urlopen(http_url(source, download=True), timeout=30) as response:
            data = response.read(MAX_BYTES + 1)
    else:
        with Path(filename).open("rb") as file:
            data = file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise SystemExit("OpenAPI document exceeds 16 MiB.")
    # Parse JSON first to preserve keys and strings when a URL has no extension.
    try:
        spec = json.loads(data)
    except json.JSONDecodeError:
        spec = yaml.safe_load(data)

    if (
        not isinstance(spec, dict)
        or not str(spec.get("openapi", "")).startswith("3.")
        or not isinstance(spec.get("info"), dict)
        or not isinstance(spec.get("paths"), dict)
        or not spec["paths"]
    ):
        raise SystemExit("Provide an OpenAPI 3 document with info and nonempty paths.")
    return spec


def configure_servers(spec: dict, source: str, override: str) -> None:
    servers = spec.get("servers") or []
    if override:
        spec["servers"] = [{"url": http_url(override)}]
        return

    if source and not servers:
        servers = [{"url": "/"}]
        spec["servers"] = servers
    if not servers:
        raise SystemExit("Provide --api-base-url for a local spec without an HTTP server.")
    for server in servers:
        url = server["url"]
        if source and url.startswith("/") and not url.startswith("//"):
            url = urljoin(source, url)
        server["url"] = http_url(url)


def check_nested_servers(node: object, base_url: str) -> None:
    """Path and operation servers remain in the document even with a base override."""
    if isinstance(node, dict):
        if isinstance(node.get("servers"), list):
            for server in node["servers"]:
                if isinstance(server, dict) and "url" in server:
                    http_url(urljoin(base_url, server["url"]))
        for value in node.values():
            check_nested_servers(value, base_url)
    elif isinstance(node, list):
        for value in node:
            check_nested_servers(value, base_url)


def rename_project(root: Path, name: str) -> None:
    if name == TEMPLATE_NAME:
        return
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name):
        raise SystemExit("Use letters, numbers and hyphens for the project name.")
    if f'name = "{name}"' in (root / "uv.lock").read_text().splitlines():
        raise SystemExit("Choose a project name distinct from its dependencies.")
    # Only the editable project's name changes. Keep the resolved dependencies.
    for rel in ("pyproject.toml", "src/server/__init__.py", "uv.lock"):
        path = root / rel
        path.write_text(path.read_text().replace(TEMPLATE_NAME, name))


def main() -> None:
    root = Path(os.environ.get("MCPIZE_PROJECT_DIR", "."))
    if not root.is_absolute():
        # CLI 1.3.0 already changed cwd to the relative --dir.
        root = Path.cwd()
    source = os.environ.get("MCPIZE_INIT_FROM_URL", "")
    filename = os.environ.get("MCPIZE_INIT_FROM_FILE", "")
    if bool(source) == bool(filename):
        raise SystemExit("Provide exactly one of --from-file or --from-url.")

    dest = root / "openapi.json"
    if dest.is_symlink() or (dest.exists() and json.loads(dest.read_bytes()) != PLACEHOLDER):
        raise SystemExit("An OpenAPI document already exists. Generate in a new directory.")
    spec = load_document(source, filename)
    configure_servers(spec, source, os.environ.get("MCPIZE_INIT_API_BASE_URL", ""))
    check_nested_servers(spec, spec["servers"][0]["url"])
    encoded = json.dumps(spec, indent=2, allow_nan=False, default=str) + "\n"
    name = os.environ.get("MCPIZE_PROJECT_NAME", TEMPLATE_NAME)
    rename_project(root, re.sub(r"[-_.]+", "-", name.lower()))
    dest.write_text(encoded, encoding="utf-8")
    print("Bundled the OpenAPI specification in openapi.json. Review it before publishing.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Remote exceptions and YAML diagnostics can contain URLs and document text.
        sys.exit(
            "Cannot load OpenAPI. Check the JSON or YAML file, use HTTP(S) URLs and "
            "keep credentials and query strings out of server URLs. "
            "Use --api-base-url to supply an absolute upstream URL."
        )
