"""Export the current database into ``seed_data.json`` (the shipped template).

Curate a profile in the running app, then run this to capture it as the new
default that fresh installs are seeded from:

    python -m app.export_seed

This intentionally captures library/profile content only — never LLM settings,
API keys, or generated applications. Make sure the database holds template-safe,
non-personal demo data before exporting (it ships to every new user).
"""

from __future__ import annotations

import json

from .database import SessionLocal
from .models import (
    ContactInfo, CustomSection, EducationItem, ExperienceItem, Profile,
    ProjectItem, RequiredSkill, SkillCategory, SummaryParagraph,
)
from .seed import SEED_DATA_PATH


def export() -> None:
    db = SessionLocal()
    try:
        contact = db.get(ContactInfo, 1)
        summary = db.get(SummaryParagraph, 1)
        profile = db.get(Profile, 1)
        if not (contact and summary and profile):
            raise SystemExit("Database is not seeded — nothing to export.")

        def ordered(model):
            return db.query(model).order_by(model.sort_order).all()

        data = {
            "_comment": (
                "Default 'template' library shipped with the app. Fictional demo data "
                "(no real PII). Re-export from a live DB with: python -m app.export_seed"
            ),
            "contact": {
                "name": contact.name, "title": contact.title,
                "location": contact.location, "email": contact.email,
                "phone": contact.phone, "links_json": contact.links_json,
            },
            "summary": {"role_opener": summary.role_opener, "body": summary.body},
            "profile": {
                "name": profile.name, "prompt_text": profile.prompt_text,
                "settings_json": profile.settings_json, "onboarded": profile.onboarded,
            },
            "experiences": [
                {"title": e.title, "company": e.company, "start": e.start, "end": e.end,
                 "location": e.location, "summary": e.summary, "bullets_json": e.bullets_json,
                 "sort_order": e.sort_order, "enabled": e.enabled}
                for e in ordered(ExperienceItem)
            ],
            "projects": [
                {"title": p.title, "start": p.start, "end": p.end,
                 "bullets_json": p.bullets_json, "sort_order": p.sort_order, "enabled": p.enabled}
                for p in ordered(ProjectItem)
            ],
            "education": [
                {"degree": ed.degree, "institution": ed.institution, "location": ed.location,
                 "grade": ed.grade, "note": ed.note, "sort_order": ed.sort_order, "enabled": ed.enabled}
                for ed in ordered(EducationItem)
            ],
            "skill_categories": [
                {"name": c.name, "skills_json": c.skills_json,
                 "sort_order": c.sort_order, "enabled": c.enabled}
                for c in ordered(SkillCategory)
            ],
            "required_skills": [r.skill for r in db.query(RequiredSkill).order_by(RequiredSkill.id).all()],
            "custom_sections": [
                {"title": cs.title, "entries_json": cs.entries_json, "selectable": cs.selectable,
                 "enabled": cs.enabled, "sort_order": cs.sort_order}
                for cs in ordered(CustomSection)
            ],
        }
        SEED_DATA_PATH.write_text(
            json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        print(f"Exported template to {SEED_DATA_PATH} "
              f"({len(data['experiences'])} experiences, {len(data['projects'])} projects).")
    finally:
        db.close()


if __name__ == "__main__":
    export()
