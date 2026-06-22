"""Entry point for the Renovate Operator mini-service.

Run with::

    python -m uvicorn app.main:app --host 0.0.0.0 --port 3030 --reload

or via the bun script::

    bun run dev

This ``index.py`` is provided as a convenience so the service can also be
launched with ``python index.py`` directly — it simply starts uvicorn on the
port defined by the ``PORT`` env var (default 3030).
"""

from __future__ import annotations

import os

import uvicorn

from app import __version__


def main() -> None:
    port = int(os.environ.get("PORT", "3030"))
    host = os.environ.get("HOST", "0.0.0.0")
    reload = os.environ.get("RELOAD", "false").lower() in ("1", "true", "yes", "on")
    print(
        f"[renovate-operator v{__version__}] starting uvicorn on "
        f"{host}:{port} (reload={reload})"
    )
    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        reload=reload,
    )


if __name__ == "__main__":
    main()
