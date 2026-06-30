"""ORM-row → plain-dict converters, shared by the API and the tailor engine.

The ORM stores list/dict payloads in ``*_json`` columns; the API and engine work
with clean keys (``bullets``, ``links``, ``skills`` …). These helpers bridge the
two so conversion logic lives in one place.
"""

from __future__ import annotations

from . import models


def contact_dict(c: models.ContactInfo) -> dict:
    return {
        "name": c.name, "title": c.title, "location": c.location,
        "email": c.email, "phone": c.phone, "links": c.links_json or [],
    }


def summary_dict(s: models.SummaryParagraph) -> dict:
    return {"body": s.body, "role_opener": s.role_opener}


def experience_dict(e: models.ExperienceItem) -> dict:
    return {
        "id": e.id, "title": e.title, "company": e.company,
        "start": e.start, "end": e.end, "location": e.location,
        "summary": e.summary or "",
        "bullets": e.bullets_json or [], "sort_order": e.sort_order,
        "enabled": bool(e.enabled),
    }


def project_dict(p: models.ProjectItem) -> dict:
    return {
        "id": p.id, "title": p.title, "start": p.start, "end": p.end,
        "bullets": p.bullets_json or [], "sort_order": p.sort_order,
        "enabled": bool(p.enabled),
    }


def education_dict(e: models.EducationItem) -> dict:
    return {
        "id": e.id, "degree": e.degree, "institution": e.institution,
        "location": e.location, "grade": e.grade, "note": e.note,
        "sort_order": e.sort_order, "enabled": bool(e.enabled),
    }


def skill_category_dict(s: models.SkillCategory) -> dict:
    return {
        "id": s.id, "name": s.name,
        "skills": s.skills_json or [], "sort_order": s.sort_order,
        "enabled": bool(s.enabled),
    }


def custom_section_dict(c: models.CustomSection) -> dict:
    return {
        "id": c.id, "title": c.title, "entries": c.entries_json or [],
        "selectable": c.selectable, "enabled": c.enabled, "sort_order": c.sort_order,
    }


def application_dict(a: models.Application) -> dict:
    return {
        "id": a.id, "org": a.org, "role": a.role, "jd_text": a.jd_text,
        "decisions": a.decisions_json or {}, "pdf_path": a.pdf_path,
        "cover_letter_path": a.cover_letter_path, "page_count": a.page_count,
        "status": a.status,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "deleted_at": a.deleted_at.isoformat() if a.deleted_at else None,
    }


def skill_pool_lines(categories: list[models.SkillCategory]) -> list[str]:
    """Render the skills pool as ``Category: a, b, c`` lines for the LLM prompt."""
    return [f"{c.name}: {', '.join(c.skills_json or [])}" for c in categories]
