"""Seed the database with the default template library.

A fresh database is populated from ``seed_data.json`` — a fictional but fully
fleshed-out "John Doe" profile (no real personal data). It ships as a *template*
so a new user lands in a populated, working example they can edit into their own
resume via the Library and Onboarding screens, rather than a set of empty fields.

To refresh the template from a live database (e.g. after curating it in the app):
    python -m app.export_seed         # re-writes seed_data.json from data/app.db

Run directly to (re)seed the database:
    python -m app.seed [--force]      # --force wipes existing content first
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from .database import SessionLocal, engine
from .models import (
    Application, Base, ContactInfo, CustomSection, EducationItem,
    ExperienceItem, Profile, ProjectItem, RequiredSkill, SkillCategory,
    SummaryParagraph,
)

# ─── DEFAULT TEMPLATE CONTENT ─────────────────────────────────────────────────
# The shipped template lives in seed_data.json (data, not code, so it's easy to
# re-export from a curated database — see export_seed.py). It is fictional demo
# content; the user replaces it with their own in the app.

SEED_DATA_PATH = Path(__file__).resolve().parent / "seed_data.json"


def load_seed_data() -> dict:
    with SEED_DATA_PATH.open(encoding="utf-8") as fh:
        return json.load(fh)


def default_prompt() -> str:
    """The template's tailoring instructions — used by 'Reset to defaults'."""
    return load_seed_data()["profile"]["prompt_text"]


# ─── SCHEMA / MIGRATION ───────────────────────────────────────────────────────

def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    _ensure_columns()


def _ensure_columns() -> None:
    """Lightweight migration: add new columns to pre-existing tables.

    ``create_all`` creates missing tables but never alters existing ones, so when
    we add a column to a model we must ``ALTER TABLE`` for databases created
    before the change. New databases already have the column and are skipped.
    """
    from sqlalchemy import inspect, text

    insp = inspect(engine)
    additions = [
        ("experiences", "enabled", "BOOLEAN NOT NULL DEFAULT 1"),
        ("projects", "enabled", "BOOLEAN NOT NULL DEFAULT 1"),
        ("education", "enabled", "BOOLEAN NOT NULL DEFAULT 1"),
        ("skill_categories", "enabled", "BOOLEAN NOT NULL DEFAULT 1"),
        ("experiences", "summary", "TEXT NOT NULL DEFAULT ''"),
        ("projects", "start", "TEXT NOT NULL DEFAULT ''"),
        ("projects", "end", "TEXT NOT NULL DEFAULT ''"),
        ("applications", "deleted_at", "DATETIME"),  # recycle-bin soft delete
    ]
    with engine.begin() as conn:
        for table, col, decl in additions:
            existing = {c["name"] for c in insp.get_columns(table)}
            if col not in existing:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {decl}"))


def is_seeded(db) -> bool:
    return db.query(Profile).first() is not None


# ─── SEED ─────────────────────────────────────────────────────────────────────

def seed(force: bool = False) -> None:
    init_db()
    data = load_seed_data()
    db = SessionLocal()
    try:
        if is_seeded(db) and not force:
            print("Database already seeded. Use --force to reseed.")
            return
        if force:
            for model in (
                Application, ExperienceItem, ProjectItem, EducationItem,
                SkillCategory, RequiredSkill, CustomSection, ContactInfo,
                SummaryParagraph, Profile,
            ):
                db.query(model).delete()
            db.commit()

        contact = data["contact"]
        summary = data["summary"]
        profile = data["profile"]

        db.add(ContactInfo(id=1, **contact))
        db.add(SummaryParagraph(id=1, **summary))
        db.add(Profile(
            id=1,
            name=profile["name"],
            prompt_text=profile["prompt_text"],
            settings_json=profile["settings_json"],
            onboarded=profile.get("onboarded", False),
        ))

        for e in data["experiences"]:
            db.add(ExperienceItem(**e))
        for p in data["projects"]:
            db.add(ProjectItem(**p))
        for ed in data["education"]:
            db.add(EducationItem(**ed))
        for cat in data["skill_categories"]:
            db.add(SkillCategory(**cat))
        for skill in data["required_skills"]:
            db.add(RequiredSkill(skill=skill))
        for cs in data["custom_sections"]:
            db.add(CustomSection(**cs))

        db.commit()
        exp_n = db.query(ExperienceItem).count()
        proj_n = db.query(ProjectItem).count()
        print(f"Seeded default template ({profile['name']}): "
              f"{exp_n} experience(s), {proj_n} project(s).")
    finally:
        db.close()


if __name__ == "__main__":
    seed(force="--force" in sys.argv)
