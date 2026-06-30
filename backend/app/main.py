"""FastAPI application: REST API + (in production) the built frontend.

On startup the database is created and, if empty, seeded with the prototype's
example library so a fresh clone is immediately usable.
"""

from __future__ import annotations

import logging
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

import threading

from . import crypto
from .config import BACKEND_DIR, DATA_DIR, RESOURCE_DIR
from .tailor.compile import ensure_base_packages
from .routers import applications, library, llm, onboarding, profile, system, tailor
from .seed import init_db, is_seeded, seed
from .database import SessionLocal

app = FastAPI(title="Resume Tailor", version="1.0.0")

# Dev convenience: the Vite dev server runs on a different port.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup() -> None:
    init_db()  # ensure all tables exist (idempotent — adds new ones like llm_settings)
    db = SessionLocal()
    try:
        if not is_seeded(db):
            seed()  # imports the starter library
    finally:
        db.close()

    log = logging.getLogger("uvicorn.error")
    source = crypto.secret_source()
    if source is None:
        log.warning(
            "No secret available (data/ not writable?): API keys are stored "
            "UNENCRYPTED in the database. Set APP_SECRET_KEY (see .env.example)."
        )
    elif source == "local-file":
        log.info(
            "Encrypting stored API keys with an auto-generated local secret "
            "(data/.secret_key). Set APP_SECRET_KEY for a stable, portable secret."
        )

    # First-run LaTeX warm-up (bundled TinyTeX) — off the request path so the
    # server is immediately ready; no-op when no tlmgr is present.
    threading.Thread(
        target=ensure_base_packages, args=(DATA_DIR,), daemon=True
    ).start()


@app.get("/api/health")
def health():
    from .config import IS_DESKTOP
    return {"status": "ok", "desktop": IS_DESKTOP}


app.include_router(profile.router)
app.include_router(library.router)
app.include_router(onboarding.router)
app.include_router(tailor.router)
app.include_router(applications.router)
app.include_router(llm.router)
app.include_router(system.router)


# ─── SERVE BUILT FRONTEND (production) ─────────────────────────────────────────
# When `frontend/dist` exists, serve it. API routes are registered first, so
# they always win; everything else falls through to the SPA's index.html.
# Frozen desktop builds bundle the dist under the resource dir; dev/Docker keep
# it next to the backend at ``<project>/frontend/dist``.
_FRONTEND_DIST = next(
    (p for p in (RESOURCE_DIR / "frontend" / "dist", BACKEND_DIR.parent / "frontend" / "dist") if p.exists()),
    BACKEND_DIR.parent / "frontend" / "dist",
)
if _FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=_FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}")
    def spa(full_path: str):
        candidate = _FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_FRONTEND_DIST / "index.html")
