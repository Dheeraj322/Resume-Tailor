"""Programmatic entrypoint for the Resume Tailor backend.

This is what the packaged desktop app (and PyInstaller) launches. It binds the
API/SPA server to 127.0.0.1 on the port the desktop shell chose (via
``RESUME_TAILOR_PORT``), defaulting to 8000 for local/dev use.

Run directly during development with::

    RESUME_TAILOR_DATA_DIR=/tmp/rt-test RESUME_TAILOR_PORT=8123 python run.py

Unlike the ``uvicorn app.main:app`` CLI form, importing the app object here
means the call graph survives being frozen into a single binary.
"""

from __future__ import annotations

import uvicorn

# Importing config first ensures env (.env, data dir) is resolved before the app.
from app.config import PORT
from app.main import app


def main() -> None:
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="info")


if __name__ == "__main__":
    main()
