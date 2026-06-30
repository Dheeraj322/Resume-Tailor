"""Pydantic request/response models for the REST API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

# ─── PROFILE ──────────────────────────────────────────────────────────────────

class ProfileSettings(BaseModel):
    field: str = ""
    target_roles: str = ""
    num_experiences: int = 5
    num_projects: int = 1
    ordering: str = "newest-first"
    page_limit: int = 1
    title_blocklist: list[str] = Field(default_factory=list)
    summary_scope: str = "opener"
    naming_format: str = "{name}_{org}_{role}"
    locked_sections: list[str] = Field(default_factory=list)

    model_config = {"extra": "allow"}


class ProfileOut(BaseModel):
    name: str
    prompt_text: str
    settings: dict[str, Any]
    onboarded: bool


class ProfileUpdate(BaseModel):
    name: str | None = None
    prompt_text: str | None = None
    settings: dict[str, Any] | None = None
    onboarded: bool | None = None


# ─── CONTACT / SUMMARY ─────────────────────────────────────────────────────────

class Link(BaseModel):
    label: str
    url: str


class ContactModel(BaseModel):
    name: str = ""
    title: str = ""
    location: str = ""
    email: str = ""
    phone: str = ""
    links: list[Link] = Field(default_factory=list)


class SummaryModel(BaseModel):
    body: str = ""
    role_opener: str = ""


# ─── LIBRARY ITEMS ─────────────────────────────────────────────────────────────

class ExperienceIn(BaseModel):
    title: str = ""
    company: str = ""
    start: str = ""
    end: str = ""
    location: str = ""
    summary: str = ""
    bullets: list[str] = Field(default_factory=list)
    sort_order: int = 0
    enabled: bool = True


class ExperienceOut(ExperienceIn):
    id: int


class ProjectIn(BaseModel):
    title: str = ""
    start: str = ""
    end: str = ""
    bullets: list[str] = Field(default_factory=list)
    sort_order: int = 0
    enabled: bool = True


class ProjectOut(ProjectIn):
    id: int


class EducationIn(BaseModel):
    degree: str = ""
    institution: str = ""
    location: str = ""
    grade: str = ""
    note: str = ""
    sort_order: int = 0
    enabled: bool = True


class EducationOut(EducationIn):
    id: int


class SkillCategoryIn(BaseModel):
    name: str = ""
    skills: list[str] = Field(default_factory=list)
    sort_order: int = 0
    enabled: bool = True


class SkillCategoryOut(SkillCategoryIn):
    id: int


class RequiredSkillsUpdate(BaseModel):
    skills: list[str] = Field(default_factory=list)


class CustomEntry(BaseModel):
    heading: str = ""
    meta: str = ""
    bullets: list[str] = Field(default_factory=list)


class CustomSectionIn(BaseModel):
    title: str = ""
    entries: list[CustomEntry] = Field(default_factory=list)
    selectable: bool = False
    enabled: bool = True
    sort_order: int = 0


class CustomSectionOut(CustomSectionIn):
    id: int


class ReorderRequest(BaseModel):
    ordered_ids: list[int]


# ─── ONBOARDING ────────────────────────────────────────────────────────────────

class OnboardingDraftRequest(BaseModel):
    answers: dict[str, Any]
    # When provided, the draft is merged into / appended onto these existing
    # instructions instead of replacing them.
    existing_prompt: str | None = None


class OnboardingDraftResponse(BaseModel):
    prompt_text: str
    settings: dict[str, Any]


# ─── TAILOR / COMPILE ──────────────────────────────────────────────────────────

class TailorRequest(BaseModel):
    jd: str
    page_limit: int | None = None
    # When True, the LLM may add role-relevant skills beyond the candidate's pool
    # to boost ATS match (skills to learn before the interview).
    optimize_skills: bool = False


class Decisions(BaseModel):
    experiences: list[int] = Field(default_factory=list)
    project: list[int] = Field(default_factory=list)
    new_title: str = ""
    summary_title: str = ""
    new_skills: list[str] = Field(default_factory=list)
    org_name: str = ""
    role_name: str = ""
    reasoning: str = ""

    model_config = {"extra": "allow"}


class TailorResponse(BaseModel):
    ok: bool
    application_id: int
    decisions: Decisions
    errors: list[str]
    provider: str


class CompileRequest(BaseModel):
    decisions: Decisions
    page_limit: int | None = None


class PreviewSaveRequest(BaseModel):
    dir: str
    filename: str = "resume.pdf"


class PreviewSaveResponse(BaseModel):
    path: str


class CompileResponse(BaseModel):
    success: bool
    application_id: int
    page_count: int | None = None
    trims_applied: list[str] = Field(default_factory=list)
    status: str
    pdf_url: str | None = None
    error: str | None = None
    log_tail: str | None = None


# ─── APPLICATIONS ──────────────────────────────────────────────────────────────

class ApplicationOut(BaseModel):
    id: int
    org: str
    role: str
    jd_text: str
    decisions: dict[str, Any]
    pdf_path: str | None
    cover_letter_path: str | None
    page_count: int | None
    status: str
    created_at: str | None
    deleted_at: str | None = None


class LLMStatus(BaseModel):
    active_provider: str | None
    active_model: str | None
    configured: bool
    latex_available: bool


# ─── LLM CONFIG (cross-provider) ───────────────────────────────────────────────

class LLMProviderPreset(BaseModel):
    id: str
    label: str
    kind: str                 # "anthropic" | "openai"
    default_model: str
    default_base_url: str | None
    needs_key: bool
    supports_base_url: bool
    env_key_present: bool      # is a key for this provider already in the env?


class LLMConfigOut(BaseModel):
    provider: str             # "" => env auto-detect
    model: str
    base_url: str | None
    api_key_present: bool      # never returns the key itself
    temperature: float | None
    # Effective resolution (after DB + env fallback):
    active_provider: str | None
    active_model: str | None
    configured: bool
    presets: list[LLMProviderPreset]


class LLMConfigUpdate(BaseModel):
    provider: str | None = None
    model: str | None = None
    base_url: str | None = None
    # api_key: omit/None = leave unchanged; "" = clear; any string = set.
    api_key: str | None = None
    temperature: float | None = None


class LLMTestResult(BaseModel):
    ok: bool
    provider: str | None
    model: str | None = None
    message: str
