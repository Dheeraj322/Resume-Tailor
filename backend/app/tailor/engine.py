"""Tailoring orchestrator — ports the prototype loop (PROJECT_SPEC §1.3, §3.4).

Pure-dict in / pure-dict out so it is decoupled from the ORM. Routers gather DB
rows into plain dicts, call :func:`run_tailor` (JD → decisions), then
:func:`assemble_document_params` (decisions → LaTeX build kwargs) before compile.
"""

from __future__ import annotations

from ..llm import prompts
from ..llm.base import get_provider
from . import validate


def run_tailor(
    *,
    profile_prompt: str,
    settings: dict,
    experiences: list[dict],
    projects: list[dict],
    skills_pool_lines: list[str],
    required_skills: list[str],
    current_title: str,
    summary_opener: str,
    jd: str,
    optimize_skills: bool = False,
) -> dict:
    """Build the prompt, call the LLM, validate. Returns a result dict.

    Result: ``{"ok": bool, "decisions": {...}, "errors": [...], "provider": str}``.
    """
    provider = get_provider()
    user_prompt = prompts.build_user_prompt(
        profile_prompt=profile_prompt,
        settings=settings,
        experiences=experiences,
        projects=projects,
        skills_pool_lines=skills_pool_lines,
        required_skills=required_skills,
        current_title=current_title,
        summary_opener=summary_opener,
        jd=jd,
        optimize_skills=optimize_skills,
    )

    raw = provider.complete_json(prompts.SYSTEM_PROMPT, user_prompt, prompts.DECISION_SCHEMA)

    if not optimize_skills:
        # Strict mode: render the candidate's skills EXACTLY as they appear in the
        # library — no LLM editing, reordering, trimming, or additions. We discard
        # whatever the model produced for skills and use the verbatim pool lines.
        raw["new_skills"] = list(skills_pool_lines)

    errors, normalized = validate.validate_decisions(
        raw,
        settings=settings,
        valid_experience_ids={e["id"] for e in experiences},
        valid_project_ids={p["id"] for p in projects},
        required_skills=required_skills,
    )
    return {
        "ok": not errors,
        "decisions": normalized,
        "errors": errors,
        "provider": provider.name,
    }


def assemble_document_params(
    *,
    decisions: dict,
    contact: dict,
    summary_body: str,
    experiences_by_id: dict[int, dict],
    projects_by_id: dict[int, dict],
    education: list[dict],
    custom_sections: list[dict],
) -> dict:
    """Map validated decisions + library into :func:`latex.build_document` kwargs."""
    ordered_exp = [
        experiences_by_id[i] for i in decisions.get("experiences", [])
        if i in experiences_by_id
    ]
    ordered_proj = [
        projects_by_id[i] for i in decisions.get("project", [])
        if i in projects_by_id
    ]
    return {
        "contact": contact,
        "title": decisions.get("new_title", contact.get("title", "")),
        # role_opener is retired — the summary renders as a single paragraph.
        "role_opener": "",
        "summary_body": summary_body,
        "experiences": ordered_exp,
        "projects": ordered_proj,
        "education": education,
        "skills_lines": decisions.get("new_skills", []),
        "custom_sections": [c for c in custom_sections if c.get("enabled", True)],
    }
