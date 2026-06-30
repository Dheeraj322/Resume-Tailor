"""Tailoring + compilation endpoints — the heart of the app (PROJECT_SPEC §3.4, §3.5)."""

from __future__ import annotations

import re
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from .. import config, models, serialize
from ..database import get_db
from ..llm.base import LLMError, LLMNotConfigured
from ..schemas import (
    CompileRequest, CompileResponse, Decisions, PreviewSaveRequest,
    PreviewSaveResponse, TailorRequest, TailorResponse,
)
from ..tailor import compile as comp
from ..tailor import engine

router = APIRouter(prefix="/api", tags=["tailor"])


def _section_order(settings: dict) -> list[str] | None:
    """Ordered keys of the sections the user has enabled (None = template default).

    Reads ``settings['section_layout']`` — a list of ``{"key", "enabled"}`` — set
    from the Library → Layout panel. Disabled sections are dropped entirely.
    """
    layout = settings.get("section_layout")
    if not isinstance(layout, list) or not layout:
        return None
    return [s["key"] for s in layout if isinstance(s, dict) and s.get("key") and s.get("enabled", True)]


def _load_library(db: Session):
    profile = db.get(models.Profile, 1)
    contact = db.get(models.ContactInfo, 1)
    summary = db.get(models.SummaryParagraph, 1)
    if not (profile and contact and summary):
        raise HTTPException(400, "Profile is not set up yet. Complete onboarding first.")
    experiences = db.query(models.ExperienceItem).order_by(models.ExperienceItem.sort_order).all()
    projects = db.query(models.ProjectItem).order_by(models.ProjectItem.sort_order).all()
    categories = db.query(models.SkillCategory).order_by(models.SkillCategory.sort_order).all()
    required = [r.skill for r in db.query(models.RequiredSkill).all()]
    return profile, contact, summary, experiences, projects, categories, required


@router.post("/tailor", response_model=TailorResponse)
def tailor(payload: TailorRequest, db: Session = Depends(get_db)):
    if not payload.jd.strip():
        raise HTTPException(422, "Job description is empty.")

    profile, contact, summary, experiences, projects, categories, required = _load_library(db)
    settings = dict(profile.settings_json or {})
    if payload.page_limit is not None:
        settings["page_limit"] = payload.page_limit

    try:
        result = engine.run_tailor(
            profile_prompt=profile.prompt_text,
            settings=settings,
            experiences=[serialize.experience_dict(e) for e in experiences],
            projects=[serialize.project_dict(p) for p in projects],
            # Enabled categories only — in strict mode these are rendered verbatim;
            # in optimize mode they're the pool the LLM starts from.
            skills_pool_lines=serialize.skill_pool_lines([c for c in categories if c.enabled]),
            required_skills=required,
            current_title=contact.title,
            summary_opener=summary.role_opener,
            jd=payload.jd,
            optimize_skills=payload.optimize_skills,
        )
    except LLMNotConfigured as e:
        raise HTTPException(503, str(e))
    except LLMError as e:
        raise HTTPException(502, str(e))

    decisions = result["decisions"]
    app = models.Application(
        org=decisions.get("org_name", ""),
        role=decisions.get("role_name", ""),
        jd_text=payload.jd,
        decisions_json=decisions,
        status="draft",
    )
    db.add(app)
    db.commit()
    db.refresh(app)

    return TailorResponse(
        ok=result["ok"], application_id=app.id,
        decisions=Decisions(**decisions), errors=result["errors"],
        provider=result["provider"],
    )


@router.get("/preview/pdf")
def preview_pdf(db: Session = Depends(get_db)):
    """Compile the *entire* current library into a real PDF for live preview.

    Unlike ``/tailor`` this does no JD selection and no page-limit trimming — it
    renders every entry exactly as the LaTeX template would, so the user sees the
    true typeset output (it may run to several pages; that's expected for the
    full library). Returns the PDF bytes, or 422 with the LaTeX log on failure.
    """
    result = _compile_preview(db)
    return Response(
        content=result.pdf_bytes,
        media_type="application/pdf",
        headers={"Cache-Control": "no-store"},
    )


def _compile_preview(db: Session):
    """Compile the full enabled library into a PDF (shared by preview + save)."""
    profile, contact, summary, experiences, projects, categories, required = _load_library(db)
    education = db.query(models.EducationItem).order_by(models.EducationItem.sort_order).all()
    custom = db.query(models.CustomSection).order_by(models.CustomSection.sort_order).all()

    # Only items toggled on in the Library appear in the preview.
    params = {
        "contact": serialize.contact_dict(contact),
        "title": contact.title,
        "role_opener": summary.role_opener,
        "summary_body": summary.body,
        "experiences": [serialize.experience_dict(e) for e in experiences if e.enabled],
        "projects": [serialize.project_dict(p) for p in projects if p.enabled],
        "education": [serialize.education_dict(e) for e in education if e.enabled],
        "skills_lines": serialize.skill_pool_lines([c for c in categories if c.enabled]),
        "custom_sections": [
            serialize.custom_section_dict(c) for c in custom if c.enabled
        ],
        "section_order": _section_order(profile.settings_json or {}),
    }

    try:
        # page_limit huge + no recompiles ⇒ a single, untrimmed render of everything.
        result = comp.compile_resume(params, page_limit=9999, max_recompiles=0)
    except comp.LatexNotInstalled as e:
        raise HTTPException(503, str(e))

    if not result.success:
        raise HTTPException(422, detail={"error": result.error, "log_tail": result.log_tail})
    return result


@router.post("/preview/save", response_model=PreviewSaveResponse)
def preview_save(payload: PreviewSaveRequest, db: Session = Depends(get_db)):
    """Compile the library preview and write it to a user-chosen folder + name."""
    result = _compile_preview(db)

    # Sanitize the filename to a bare name and force a .pdf extension.
    stem = Path((payload.filename or "resume").strip()).name
    stem = re.sub(r"[^A-Za-z0-9._\- ]+", "_", stem).strip() or "resume"
    if not stem.lower().endswith(".pdf"):
        stem += ".pdf"

    try:
        base = Path(payload.dir).expanduser()
        base.mkdir(parents=True, exist_ok=True)
        dest = base / stem
        dest.write_bytes(result.pdf_bytes)
    except OSError as e:
        raise HTTPException(400, f"Could not save to '{payload.dir}': {e}")

    return PreviewSaveResponse(path=str(dest))


def _sanitize(value: str, sep: str = "") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9]+", sep, value).strip(sep)
    return cleaned or "Resume"


def _build_filename(naming_format: str, name: str, org: str, role: str) -> str:
    out = (naming_format or "{name}_{org}_{role}").format(
        name=_sanitize(name, "_"), org=_sanitize(org), role=_sanitize(role, "_"),
    )
    out = re.sub(r"[^A-Za-z0-9_\-]+", "_", out).strip("_") or "Resume"
    return out + ".pdf"


@router.post("/applications/{app_id}/compile", response_model=CompileResponse)
def compile_application(app_id: int, payload: CompileRequest, db: Session = Depends(get_db)):
    app = db.get(models.Application, app_id)
    if app is None:
        raise HTTPException(404, f"Application {app_id} not found")

    profile, contact, summary, experiences, projects, categories, required = _load_library(db)
    settings = dict(profile.settings_json or {})
    page_limit = payload.page_limit or settings.get("page_limit", 1)

    decisions = payload.decisions.model_dump()
    app.decisions_json = decisions
    app.org = decisions.get("org_name", app.org)
    app.role = decisions.get("role_name", app.role)

    education = db.query(models.EducationItem).order_by(models.EducationItem.sort_order).all()
    custom = db.query(models.CustomSection).order_by(models.CustomSection.sort_order).all()

    params = engine.assemble_document_params(
        decisions=decisions,
        contact=serialize.contact_dict(contact),
        summary_body=summary.body,
        experiences_by_id={e.id: serialize.experience_dict(e) for e in experiences},
        projects_by_id={p.id: serialize.project_dict(p) for p in projects},
        education=[serialize.education_dict(e) for e in education],
        custom_sections=[serialize.custom_section_dict(c) for c in custom],
    )
    params["section_order"] = _section_order(settings)

    try:
        result = comp.compile_resume(params, page_limit=page_limit)
    except comp.LatexNotInstalled as e:
        raise HTTPException(503, str(e))

    if not result.success:
        app.status = "failed"
        db.commit()
        return CompileResponse(
            success=False, application_id=app.id, status="failed",
            error=result.error, log_tail=result.log_tail,
        )

    filename = _build_filename(
        settings.get("naming_format", "{name}_{org}_{role}"),
        contact.name, app.org, app.role,
    )
    # Base output dir: user-configured location (Settings) or the default data dir.
    # Each application still gets an <Org>/ subfolder under it.
    base_dir = config.APPLICATIONS_DIR
    custom = (settings.get("output_dir") or "").strip()
    if custom:
        try:
            base_dir = Path(custom).expanduser()
            base_dir.mkdir(parents=True, exist_ok=True)
        except OSError as e:
            raise HTTPException(400, f"Output location '{custom}' is not usable: {e}")
    dest_dir = base_dir / (_sanitize(app.org) or "General")
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / filename
    dest.write_bytes(result.pdf_bytes)

    # Optional flat "ready to upload" copy: a single folder the user picks where
    # every resume lands directly (no <Org>/ nesting), so they can grab the latest
    # without digging through the managed layout above.
    export = (settings.get("export_dir") or "").strip()
    if export:
        try:
            export_dir = Path(export).expanduser()
            export_dir.mkdir(parents=True, exist_ok=True)
            (export_dir / filename).write_bytes(result.pdf_bytes)
        except OSError as e:
            raise HTTPException(400, f"Upload folder '{export}' is not usable: {e}")

    app.pdf_path = str(dest)
    app.page_count = result.page_count
    app.status = "compiled"
    db.commit()
    db.refresh(app)

    return CompileResponse(
        success=True, application_id=app.id, status="compiled",
        page_count=result.page_count, trims_applied=result.trims_applied,
        pdf_url=f"/api/applications/{app.id}/pdf",
    )
