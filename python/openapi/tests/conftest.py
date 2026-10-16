"""Pytest configuration and fixtures.

Importing server.main builds the module-level server from the spec, so make that
work offline and for any spec: never fetch OPENAPI_URL, and provide a base URL in
case the spec has no `servers` entry.
"""

import os

os.environ.pop("OPENAPI_URL", None)
os.environ.setdefault("API_BASE_URL", "https://api.example.test")
