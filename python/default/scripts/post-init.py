#!/usr/bin/env python3
"""Post-init script for Python default template.

Renames my_mcp_server / my-mcp-server to the actual project name
derived from the target directory.

Environment variables (set by mcpize init):
- MCPIZE_PROJECT_DIR: Target project directory
- MCPIZE_PROJECT_NAME: Project name (basename of target dir)
"""

import keyword
import os
import re
import sys
from pathlib import Path

TEMPLATE_HYPHEN = "my-mcp-server"
TEMPLATE_UNDERSCORE = "my_mcp_server"

project_dir = Path(os.environ.get("MCPIZE_PROJECT_DIR", "."))
if not project_dir.is_absolute():
    # CLI 1.3.0 already changed cwd to the relative --dir.
    project_dir = Path.cwd()
project_name = re.sub(
    r"[-_.]+", "-", os.environ.get("MCPIZE_PROJECT_NAME", TEMPLATE_HYPHEN).lower()
)

# Derive underscore variant: my-cool-project -> my_cool_project
pkg_underscore = project_name.replace("-", "_")


def replace_in_file(file_path: Path, replacements: list[tuple[str, str]]) -> bool:
    """Replace strings in a file. Returns True if any changes were made."""
    if not file_path.exists():
        return False
    content = file_path.read_text()
    original = content
    for old, new in replacements:
        content = content.replace(old, new)
    if content != original:
        file_path.write_text(content)
        return True
    return False


def main():
    if project_name == TEMPLATE_HYPHEN:
        return

    if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", project_name) or keyword.iskeyword(
        pkg_underscore
    ):
        raise SystemExit("Use a Python project name starting with a letter, e.g. my-server.")

    lock = project_dir / "uv.lock"
    if pkg_underscore in getattr(sys, "stdlib_module_names", ()) or (
        lock.exists() and f'name = "{project_name}"' in lock.read_text().splitlines()
    ):
        raise SystemExit("Choose a project name distinct from Python modules and dependencies.")

    print(f"Renaming project: {TEMPLATE_HYPHEN} -> {project_name}")

    # Order matters: replace underscore variant first (longer match),
    # then hyphen variant
    replacements = [
        (TEMPLATE_UNDERSCORE, pkg_underscore),
        (TEMPLATE_HYPHEN, project_name),
    ]

    # 1. Rename source directory
    old_src = project_dir / "src" / TEMPLATE_UNDERSCORE
    new_src = project_dir / "src" / pkg_underscore
    if old_src.exists() and old_src != new_src:
        if new_src.exists():
            raise SystemExit("The target package exists. Generate in a new directory.")
        old_src.rename(new_src)
        print(f"  Renamed src/{TEMPLATE_UNDERSCORE}/ -> src/{pkg_underscore}/")

    # 2. Update file contents
    files_to_update = [
        "pyproject.toml",
        # Only the editable project changes. Keep the resolved dependencies.
        "uv.lock",
        "mcpize.yaml",
        "Dockerfile",
        "Makefile",
        f"src/{pkg_underscore}/__init__.py",
        f"src/{pkg_underscore}/server.py",
        "tests/test_tools.py",
        "tests/test_server.py",
        "README.md",
        "CLAUDE.md",
        ".cursor/rules",
    ]

    for rel_path in files_to_update:
        file_path = project_dir / rel_path
        if replace_in_file(file_path, replacements):
            print(f"  Updated {rel_path}")

    print(f"Done! Project renamed to {project_name}")


if __name__ == "__main__":
    main()
