"""Verify CLI project creation without modifying the running project."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "post-init.py"


def run_init(root: Path, name: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT)],
        cwd=root,
        env={**os.environ, "MCPIZE_PROJECT_DIR": "./sample", "MCPIZE_PROJECT_NAME": name},
        capture_output=True,
        text=True,
        check=False,
    )


def test_relative_dir_uses_project_working_directory(tmp_path):
    (tmp_path / "src/my_mcp_server").mkdir(parents=True)
    lock = tmp_path / "uv.lock"
    lock.write_text('name = "my-mcp-server"\nname = "mcp"\n')
    result = run_init(tmp_path, "sample-api")
    assert result.returncode == 0, result.stderr
    assert (tmp_path / "src/sample_api").is_dir()
    assert lock.read_text() == 'name = "sample-api"\nname = "mcp"\n'


@pytest.mark.parametrize("name", ["mcp", "json", "existing"])
def test_conflicting_names_do_not_change_files(tmp_path, name):
    (tmp_path / "src/my_mcp_server").mkdir(parents=True)
    (tmp_path / "src/existing").mkdir()
    lock = tmp_path / "uv.lock"
    original = 'name = "my-mcp-server"\nname = "mcp"\n'
    lock.write_text(original)
    result = run_init(tmp_path, name)
    assert result.returncode == 1
    assert lock.read_text() == original
    assert (tmp_path / "src/my_mcp_server").is_dir()
