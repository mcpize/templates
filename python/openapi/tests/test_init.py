"""Use only local fixtures. Never download a real API document during tests."""

import io
import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "post-init.py"
SPEC = """openapi: 3.0.3
info:
  title: Example
  version: 1.0.0
servers:
  - url: /v1
paths:
  /example:
    get:
      operationId: sample
      responses:
        '200':
          description: Example
"""


def run_init(root: Path, **options: str) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("MCPIZE_")}
    return subprocess.run(
        [sys.executable, str(SCRIPT)],
        cwd=root,
        env={**env, **options},
        capture_output=True,
        text=True,
        check=False,
    )


def test_yaml_file_and_credential_free_base_override(tmp_path):
    source = tmp_path / "example input.yaml"
    source.write_text(SPEC)
    options = {
        "MCPIZE_PROJECT_DIR": "./sample",
        "MCPIZE_INIT_FROM_FILE": str(source),
        "MCPIZE_INIT_API_BASE_URL": "https://api.example.test/v2",
    }
    initial = run_init(tmp_path, **options)
    assert initial.returncode == 0, initial.stderr
    result = tmp_path / "openapi.json"
    spec = json.loads(result.read_text())
    assert spec["servers"] == [{"url": "https://api.example.test/v2"}]
    assert spec["paths"]["/example"]["get"]["operationId"] == "sample"

    source.write_text(SPEC.replace("sample", "changed"))
    assert run_init(tmp_path, **options).returncode == 1
    assert json.loads(result.read_text()) == spec


@pytest.mark.parametrize("url", ["https://user:demo-key@api.test", "/v1?token=demo-key"])
def test_nested_servers_are_checked_even_with_base_override(tmp_path, url):
    source = tmp_path / "example.yaml"
    source.write_text(SPEC.replace("    get:", f"    get:\n      servers:\n        - url: {url}"))
    result = run_init(
        tmp_path,
        MCPIZE_INIT_FROM_FILE=str(source),
        MCPIZE_INIT_API_BASE_URL="https://api.example.test",
    )
    assert result.returncode == 1
    assert "demo-key" not in result.stdout + result.stderr
    assert not (tmp_path / "openapi.json").exists()


def test_empty_user_spec_is_preserved(tmp_path):
    dest = tmp_path / "openapi.json"
    original = '{"info":{"title":"Private API"},"paths":{}}'
    dest.write_text(original)
    source = tmp_path / "example.yaml"
    source.write_text(SPEC)
    result = run_init(
        tmp_path,
        MCPIZE_INIT_FROM_FILE=str(source),
        MCPIZE_INIT_API_BASE_URL="https://api.example.test",
    )
    assert result.returncode == 1
    assert dest.read_text() == original


def test_dependency_collision_aborts_before_modifying_project(tmp_path):
    source = tmp_path / "example.yaml"
    source.write_text(SPEC)
    (tmp_path / "uv.lock").write_text('name = "mcp"\n')
    project = tmp_path / "pyproject.toml"
    original = 'name = "my-openapi-mcp"\n'
    project.write_text(original)
    result = run_init(
        tmp_path,
        MCPIZE_PROJECT_NAME="mcp",
        MCPIZE_INIT_FROM_FILE=str(source),
        MCPIZE_INIT_API_BASE_URL="https://api.example.test",
    )
    assert result.returncode == 1
    assert project.read_text() == original
    assert not (tmp_path / "openapi.json").exists()


def test_signed_url_is_only_used_for_download(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("MCPIZE_PROJECT_DIR", str(tmp_path))
    monkeypatch.setenv("MCPIZE_PROJECT_NAME", "my-openapi-mcp")
    monkeypatch.setenv("MCPIZE_INIT_FROM_URL", "https://api.example.test/spec?token=demo-key")
    monkeypatch.delenv("MCPIZE_INIT_FROM_FILE", raising=False)
    monkeypatch.delenv("MCPIZE_INIT_API_BASE_URL", raising=False)
    monkeypatch.setattr("urllib.request.urlopen", lambda *_a, **_kw: io.BytesIO(SPEC.encode()))
    runpy.run_path(str(SCRIPT))["main"]()
    output = capsys.readouterr()
    content = (tmp_path / "openapi.json").read_text()
    assert "demo-key" not in content + output.out + output.err
    assert json.loads(content)["servers"] == [{"url": "https://api.example.test/v1"}]
    assert not (tmp_path / ".env.example").exists()


@pytest.mark.parametrize(
    "content", ["broken: [demo-key", SPEC.replace("/v1", "https://api.test/v1?token=demo-key")]
)
def test_failure_does_not_log_document_or_write_partial_output(tmp_path, content):
    source = tmp_path / "example.yaml"
    source.write_text(content)
    result = run_init(tmp_path, MCPIZE_INIT_FROM_FILE=str(source))
    assert result.returncode == 1
    assert "demo-key" not in result.stdout + result.stderr
    assert not (tmp_path / "openapi.json").exists()
