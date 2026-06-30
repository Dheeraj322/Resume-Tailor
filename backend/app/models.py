"""ORM models — the database generalization of the flat ``.tex`` modules.

Single-user app: there is exactly one ``Profile`` (id=1), one ``ContactInfo``,
and one ``SummaryParagraph``. Library items (experiences, projects, education,
skills, custom sections) are rows the user can add/edit/delete. The schema is
item-scoped so multi-user could be layered on later without a rewrite.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Profile(Base):
    """The per-user tailoring profile (PROJECT_SPEC §4). Singleton, id=1."""

    __tablename__ = "profile"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    name: Mapped[str] = mapped_column(String, default="")
    # Free-text instructions fed to the LLM (assembled from the questionnaire).
    prompt_text: Mapped[str] = mapped_column(Text, default="")
    # Typed settings that drive validation and rendering. See schemas.ProfileSettings.
    settings_json: Mapped[dict] = mapped_column(JSON, default=dict)
    onboarded: Mapped[bool] = mapped_column(Boolean, default=False)


class LLMSettings(Base):
    """User-configurable LLM provider settings (cross-provider). Singleton, id=1.

    ``provider`` is a preset key (anthropic, groq, ollama, openai, openrouter,
    custom) or "" to fall back to env-var auto-detection. ``base_url`` and
    ``model`` override the preset defaults; ``api_key`` is stored here for
    self-hosted convenience and is never returned by the API (write-only).
    """

    __tablename__ = "llm_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    provider: Mapped[str] = mapped_column(String, default="")
    model: Mapped[str] = mapped_column(String, default="")
    base_url: Mapped[str | None] = mapped_column(String, nullable=True)
    api_key: Mapped[str | None] = mapped_column(String, nullable=True)  # write-only
    temperature: Mapped[float | None] = mapped_column(Float, nullable=True)


class ContactInfo(Base):
    """Header fields (PROJECT_SPEC §2.1). Singleton, id=1."""

    __tablename__ = "contact_info"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    name: Mapped[str] = mapped_column(String, default="")
    title: Mapped[str] = mapped_column(String, default="")  # current header title
    location: Mapped[str] = mapped_column(String, default="")
    email: Mapped[str] = mapped_column(String, default="")
    phone: Mapped[str] = mapped_column(String, default="")
    # [{"label": "LinkedIn", "url": "https://..."}, ...]
    links_json: Mapped[list] = mapped_column(JSON, default=list)


class SummaryParagraph(Base):
    """Professional summary (PROJECT_SPEC §2.2). Singleton, id=1."""

    __tablename__ = "summary"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    body: Mapped[str] = mapped_column(Text, default="")
    # The leading role words that get swapped per-JD (everything before the
    # fixed body, e.g. "2D Animation Specialist").
    role_opener: Mapped[str] = mapped_column(String, default="")


class ExperienceItem(Base):
    """One work experience (PROJECT_SPEC §2.3)."""

    __tablename__ = "experiences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String, default="")
    company: Mapped[str] = mapped_column(String, default="")
    start: Mapped[str] = mapped_column(String, default="")
    end: Mapped[str] = mapped_column(String, default="")
    location: Mapped[str] = mapped_column(String, default="")
    # Optional one-line context shown under the header, before the bullets
    # (e.g. what the company does). Blank = omitted.
    summary: Mapped[str] = mapped_column(Text, default="")
    # Bullets are plain text with **keyword** emphasis -> rendered to \textbf{}.
    bullets_json: Mapped[list] = mapped_column(JSON, default=list)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    # Whether this item is shown in the resume preview (PROJECT_SPEC §3.1 review).
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class ProjectItem(Base):
    """One project (PROJECT_SPEC §2.4) — title + bullets, no company/dates."""

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String, default="")
    # Optional dates (like experiences) — used for an optional date line and for
    # newest-first sorting. Blank = no date shown.
    start: Mapped[str] = mapped_column(String, default="")
    end: Mapped[str] = mapped_column(String, default="")
    bullets_json: Mapped[list] = mapped_column(JSON, default=list)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class EducationItem(Base):
    """One education entry (PROJECT_SPEC §2.5). Usually static."""

    __tablename__ = "education"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    degree: Mapped[str] = mapped_column(String, default="")
    institution: Mapped[str] = mapped_column(String, default="")
    location: Mapped[str] = mapped_column(String, default="")
    grade: Mapped[str] = mapped_column(String, default="")
    note: Mapped[str] = mapped_column(String, default="")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class SkillCategory(Base):
    """A skills-pool category (PROJECT_SPEC §2.6 — the ``allskills`` pool)."""

    __tablename__ = "skill_categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, default="")
    skills_json: Mapped[list] = mapped_column(JSON, default=list)  # ["skill", ...]
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class RequiredSkill(Base):
    """A skill that must always appear regardless of JD (PROJECT_SPEC §4)."""

    __tablename__ = "required_skills"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    skill: Mapped[str] = mapped_column(String, default="")


class CustomSection(Base):
    """An open-ended user-defined section (PROJECT_SPEC §2.7)."""

    __tablename__ = "custom_sections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String, default="")
    # [{"heading": "...", "meta": "...", "bullets": ["..."]}, ...]
    entries_json: Mapped[list] = mapped_column(JSON, default=list)
    selectable: Mapped[bool] = mapped_column(Boolean, default=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class Application(Base):
    """A tailoring run: JD in, decisions + PDF out (PROJECT_SPEC §3.1)."""

    __tablename__ = "applications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org: Mapped[str] = mapped_column(String, default="")
    role: Mapped[str] = mapped_column(String, default="")
    jd_text: Mapped[str] = mapped_column(Text, default="")
    decisions_json: Mapped[dict] = mapped_column(JSON, default=dict)
    pdf_path: Mapped[str | None] = mapped_column(String, nullable=True)
    cover_letter_path: Mapped[str | None] = mapped_column(String, nullable=True)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String, default="draft")  # draft|compiled|failed
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    # Soft-delete: when set, the application lives in the recycle bin (hidden from
    # the dashboard, restorable). NULL means active. Permanent delete removes the
    # row and its files entirely.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)
