"""Applications dashboard: history, detail, PDF download, delete (PROJECT_SPEC §3.1)."""

from __future__ import annotations

import shutil
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import config, models, serialize
from ..database import get_db
from ..schemas import ApplicationOut
from .system import open_path

router = APIRouter(prefix="/api/applications", tags=["applications"])


def _existing_pdf(app_id: int, db: Session) -> Path:
    """Resolve an application's compiled PDF path or raise 404."""
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")
    if not app.pdf_path or not Path(app.pdf_path).exists():
        raise HTTPException(404, "No compiled PDF for this application yet.")
    return Path(app.pdf_path)


@router.get("", response_model=list[ApplicationOut])
def list_applications(db: Session = Depends(get_db)):
    """Active applications only — anything in the recycle bin is hidden here."""
    rows = (
        db.query(models.Application)
        .filter(models.Application.deleted_at.is_(None))
        .order_by(models.Application.created_at.desc())
        .all()
    )
    return [serialize.application_dict(a) for a in rows]


@router.get("/trash", response_model=list[ApplicationOut])
def list_trash(db: Session = Depends(get_db)):
    """Applications currently in the recycle bin, most-recently-deleted first."""
    rows = (
        db.query(models.Application)
        .filter(models.Application.deleted_at.is_not(None))
        .order_by(models.Application.deleted_at.desc())
        .all()
    )
    return [serialize.application_dict(a) for a in rows]


@router.get("/{app_id}", response_model=ApplicationOut)
def get_application(app_id: int, db: Session = Depends(get_db)):
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")
    return serialize.application_dict(app)


@router.get("/{app_id}/pdf")
def download_pdf(app_id: int, db: Session = Depends(get_db)):
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")
    if not app.pdf_path or not Path(app.pdf_path).exists():
        raise HTTPException(404, "No compiled PDF for this application yet.")
    # inline (not attachment) so it renders in the preview <iframe> instead of
    # triggering a download (which leaves the iframe blank).
    return FileResponse(
        app.pdf_path,
        media_type="application/pdf",
        filename=Path(app.pdf_path).name,
        content_disposition_type="inline",
    )


@router.post("/{app_id}/open")
def open_application_pdf(app_id: int, db: Session = Depends(get_db)):
    """Open the compiled PDF in the OS default viewer (desktop / local backend).

    Used by the desktop app, whose webview can't open a new browser tab.
    """
    pdf = _existing_pdf(app_id, db)
    try:
        open_path(str(pdf))
    except Exception as e:  # noqa: BLE001 - surface any OS/launch failure
        raise HTTPException(500, f"Couldn't open the PDF: {e}")
    return {"ok": True}


@router.post("/{app_id}/save")
def save_application_pdf(
    app_id: int, overwrite: bool = False, db: Session = Depends(get_db)
):
    """Save a copy of the PDF to the user's Downloads folder; return its path.

    The desktop webview can't trigger a browser download, so we write the file
    directly (browser-like "Download" UX) and report where it landed.

    If a file with the same name already exists and ``overwrite`` is false, we
    DON'T write — we return ``{"exists": true, "saved": false}`` so the UI can
    ask the user whether to replace it. Calling again with ``overwrite=true``
    replaces it.
    """
    pdf = _existing_pdf(app_id, db)
    downloads = Path.home() / "Downloads"
    dest = downloads / pdf.name
    if dest.exists() and not overwrite:
        return {"path": str(dest), "exists": True, "saved": False}
    try:
        downloads.mkdir(parents=True, exist_ok=True)
        shutil.copy2(pdf, dest)
    except OSError as e:
        raise HTTPException(500, f"Couldn't save the PDF: {e}")
    return {"path": str(dest), "exists": False, "saved": True}


# ─── RECYCLE BIN ──────────────────────────────────────────────────────────────
# Deleting moves an application to the recycle bin (soft delete) so it can be
# restored. Emptying the bin — or deleting a single item from it — is permanent:
# the row and its files are erased, and any now-empty folder is cleaned up so
# nothing residual is left behind.

# Folders we must never remove when cleaning up, even if they end up empty.
_PROTECTED_DIRS = {config.APPLICATIONS_DIR.resolve(), config.DATA_DIR.resolve()}


def _purge_files(app: models.Application) -> None:
    """Delete an application's generated files and any folder they leave empty."""
    for path_str in (app.pdf_path, app.cover_letter_path):
        if not path_str:
            continue
        p = Path(path_str)
        try:
            if p.exists():
                p.unlink()
        except OSError:
            continue
        # Remove the per-application <Org>/ folder if it's now empty, so the
        # recycle bin leaves no residual directory. Never touch a protected root.
        parent = p.parent
        try:
            if (
                parent.is_dir()
                and parent.resolve() not in _PROTECTED_DIRS
                and not any(parent.iterdir())
            ):
                parent.rmdir()
        except OSError:
            pass


# NOTE: ``/trash`` must be declared before ``/{app_id}`` — otherwise the dynamic
# ``{app_id}`` route captures the literal "trash" and 422s on int validation
# instead of falling through to this handler.
@router.delete("/trash", status_code=204)
def empty_trash(db: Session = Depends(get_db)):
    """Empty the recycle bin: permanently erase every soft-deleted application
    and its files, leaving no residual rows or folders. Irreversible."""
    rows = (
        db.query(models.Application)
        .filter(models.Application.deleted_at.is_not(None))
        .all()
    )
    for app in rows:
        _purge_files(app)
        db.delete(app)
    db.commit()


@router.delete("/{app_id}", status_code=204)
def delete_application(app_id: int, db: Session = Depends(get_db)):
    """Move an application to the recycle bin (soft delete). Files are kept so a
    restore brings the PDF back; permanent removal happens on emptying the bin."""
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")
    if app.deleted_at is None:
        app.deleted_at = datetime.utcnow()
        db.commit()


@router.post("/{app_id}/restore", response_model=ApplicationOut)
def restore_application(app_id: int, db: Session = Depends(get_db)):
    """Bring an application back from the recycle bin."""
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")
    app.deleted_at = None
    db.commit()
    db.refresh(app)
    return serialize.application_dict(app)


@router.delete("/{app_id}/permanent", status_code=204)
def delete_application_permanent(app_id: int, db: Session = Depends(get_db)):
    """Permanently erase a single application — row and files. Irreversible."""
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")
    _purge_files(app)
    db.delete(app)
    db.commit()
