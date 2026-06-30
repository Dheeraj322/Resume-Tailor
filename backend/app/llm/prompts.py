"""Prompt construction for the tailoring LLM call.

Generalizes the prototype's ``build_prompt`` (PROJECT_SPEC §1.3) and the §4.3
per-user prompt template. The user's stored tailoring profile (``prompt_text``)
is injected verbatim so each user's quirks drive selection.
"""

from __future__ import annotations

import re

# The single JSON object the model must return (PROJECT_SPEC §3.4), expressed as
# a JSON Schema for structured output. Library items are addressed by their
# integer DB id.
DECISION_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "experiences": {
            "type": "array",
            "items": {"type": "integer"},
            "description": "Chosen experience ids, newest-first.",
        },
        "project": {
            "type": "array",
            "items": {"type": "integer"},
            "description": "Chosen project ids.",
        },
        "new_title": {
            "type": "string",
            "description": "Generalized role title for the header (never verbatim from JD).",
        },
        "summary_title": {
            "type": "string",
            "description": "Replacement opening role words for the summary.",
        },
        "new_skills": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Rendered skills lines, each 'Category: a, b, c'.",
        },
        "org_name": {"type": "string", "description": "Organization name, CamelCase, no spaces."},
        "role_name": {"type": "string", "description": "Role name, Underscored, no spaces."},
        "reasoning": {"type": "string", "description": "One-sentence rationale."},
    },
    "required": [
        "experiences", "project", "new_title", "summary_title",
        "new_skills", "org_name", "role_name", "reasoning",
    ],
}

SYSTEM_PROMPT = (
    "You are an expert resume-tailoring engine. Given a candidate's content "
    "library and a job description, you select the most relevant experiences "
    "and projects, and rewrite the header title, summary opener, and skills to "
    "match the role — following the candidate's own tailoring preferences "
    "exactly. You return a single JSON object and nothing else."
)


def strip_latex(text: str) -> str:
    """Reduce LaTeX/markup to clean plain text for the model to reason over.

    Ported from the prototype's ``_strip_latex``; also strips the ``**bold**``
    markers used in DB-stored bullets.
    """
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    text = re.sub(r"\\textbf\{\\empty\s*(.*?)\\empty\}", r"\1", text)
    text = re.sub(r"\\textbf\{(.*?)\}", r"\1", text)
    text = re.sub(r"\$\|\$", "|", text)
    text = re.sub(r"\\[a-zA-Z]+(\{[^}]*\})*", "", text)
    text = re.sub(r"[{}]", "", text)
    return " ".join(text.split())


def _experience_plain(exp: dict) -> str:
    head = " | ".join(
        p for p in [
            exp.get("title", ""), exp.get("company", ""),
            f"{exp.get('start', '')} - {exp.get('end', '')}".strip(" -"),
            exp.get("location", ""),
        ] if p
    )
    summary = strip_latex(exp.get("summary", "")).strip()
    bullets = "\n".join(f"  - {strip_latex(b)}" for b in exp.get("bullets", []))
    head = f"{head}\n  {summary}" if summary else head
    return f"{head}\n{bullets}"


def _project_plain(proj: dict) -> str:
    bullets = "\n".join(f"  - {strip_latex(b)}" for b in proj.get("bullets", []))
    return f"{proj.get('title', '')}\n{bullets}"


def build_user_prompt(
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
) -> str:
    """Assemble the full user-turn prompt for the tailoring call.

    ``optimize_skills`` switches the skills rule: when False the model must use
    only the candidate's pool (truthful); when True it may add highly relevant
    role-expected skills to maximize ATS match (skills to learn before interview).
    """
    num_exp = settings.get("num_experiences", 5)
    num_proj = settings.get("num_projects", 1)
    page_limit = settings.get("page_limit", 1)
    ordering = settings.get("ordering", "newest-first")
    blocklist = settings.get("title_blocklist", [])

    if optimize_skills:
        skills_rule = (
            '- new_skills: lines formatted "Category: skill, skill, ...". OPTIMIZE AGGRESSIVELY for the '
            "JD to maximize ATS match. PACK EVERY LINE to 80-120 characters — aim for roughly 8-14 "
            "skills per line; lines shorter than 80 characters are NOT acceptable, so keep adding "
            "skills until each line is full. To fill the lines, add as many genuinely role-relevant "
            "skills as needed, INCLUDING skills not in the candidate's pool that are commonly expected "
            "for this role and realistic to learn before an interview. Explicitly cover the specific "
            "tools, frameworks, languages, libraries, and concepts named in the JD. List the "
            "candidate's genuine skills first, then the added ones. Return 4-6 category lines. This "
            "overrides any 'use only the pool / never invent skills' guidance in the tailoring profile. "
            f"ALWAYS include these skills somewhere: {{required}}."
        )
    else:
        skills_rule = (
            '- new_skills: lines formatted "Category: skill, skill, ..." drawn STRICTLY from the SKILLS '
            "POOL above — do NOT invent or add any skill the candidate does not already list. Pack each "
            "line as full as the pool allows (target 80-120 characters, ~8-14 skills), ordering "
            "JD-relevant skills first. "
            f"ALWAYS include these skills somewhere: {{required}}."
        )

    exp_block = "\n\n".join(
        f"[id={e['id']}]\n{_experience_plain(e)}" for e in experiences
    )
    proj_block = "\n\n".join(
        f"[id={p['id']}]\n{_project_plain(p)}" for p in projects
    )
    pool = "\n".join(skills_pool_lines)
    required = ", ".join(required_skills) if required_skills else "(none specified)"
    blocklist_str = ", ".join(blocklist) if blocklist else "(none)"

    profile_block = profile_prompt.strip() or "(no additional preferences provided)"

    return f"""TAILORING PROFILE (the candidate's own preferences — follow these closely):
{profile_block}

EXPERIENCE LIBRARY — choose exactly {num_exp}, ordered {ordering}, return their ids:
{exp_block}

PROJECT LIBRARY — choose exactly {num_proj}, return their ids:
{proj_block}

SKILLS POOL (draw rewritten skills from here):
{pool}

CURRENT HEADER TITLE: {current_title}
CURRENT SUMMARY OPENER: {summary_opener}

JOB DESCRIPTION:
{jd}

RULES:
- experiences: exactly {num_exp} ids from the library above, ordered {ordering}.
- project: exactly {num_proj} id(s) from the library above.
- new_title: a GENERALIZED role title (never copied verbatim from the JD). \
Never use any of these words: {blocklist_str}.
- summary_title: replacement for only the opening role words of the summary; keep the rest unchanged.
{skills_rule.format(required=required)}
- org_name: CamelCase, no spaces (e.g. "UbisoftMontreal").
- role_name: underscores, no spaces (e.g. "Concept_Artist").
- reasoning: one sentence.
- The finished resume must fit on {page_limit} page(s); prefer tight, high-impact selections.

Return ONLY the JSON object."""
