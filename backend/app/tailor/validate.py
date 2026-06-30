"""Server-side validation of LLM decisions (PROJECT_SPEC §4.5 invariants).

Never compile an invalid selection: enforce known ids, exact counts from the
user's profile, required skills present, and the title blocklist.
"""

from __future__ import annotations


def _as_int_list(value) -> list[int]:
    if isinstance(value, (int, str)):
        value = [value]
    out: list[int] = []
    for v in value or []:
        try:
            out.append(int(v))
        except (TypeError, ValueError):
            continue
    return out


def validate_decisions(
    decisions: dict,
    *,
    settings: dict,
    valid_experience_ids: set[int],
    valid_project_ids: set[int],
    required_skills: list[str],
) -> tuple[list[str], dict]:
    """Validate and normalize. Returns (errors, normalized_decisions).

    On success ``errors`` is empty and ``normalized`` has int-list ids.
    """
    errors: list[str] = []
    num_exp = settings.get("num_experiences", 5)
    num_proj = settings.get("num_projects", 1)
    blocklist = [w.lower() for w in settings.get("title_blocklist", [])]

    required_keys = [
        "experiences", "project", "new_title", "summary_title",
        "new_skills", "org_name", "role_name",
    ]
    for k in required_keys:
        if k not in decisions:
            errors.append(f"Missing key in response: '{k}'")

    exp_ids = _as_int_list(decisions.get("experiences"))
    proj_ids = _as_int_list(decisions.get("project"))

    if len(exp_ids) != num_exp:
        errors.append(f"Expected {num_exp} experience(s), got {len(exp_ids)}: {exp_ids}")
    for e in exp_ids:
        if e not in valid_experience_ids:
            errors.append(f"Unknown experience id {e}.")

    if len(proj_ids) != num_proj:
        errors.append(f"Expected {num_proj} project(s), got {len(proj_ids)}: {proj_ids}")
    for p in proj_ids:
        if p not in valid_project_ids:
            errors.append(f"Unknown project id {p}.")

    title = (decisions.get("new_title") or "").strip()
    if not title:
        errors.append("new_title is empty.")
    for bad in blocklist:
        if bad and bad in title.lower():
            errors.append(f"new_title contains blocklisted word '{bad}': '{title}'")

    skills = decisions.get("new_skills") or []
    if isinstance(skills, str):
        skills = skills.splitlines()
    skills = [s for s in skills if s and s.strip()]
    if not skills:
        errors.append("new_skills is empty.")
    skills_blob = " ".join(skills).lower()
    missing = [s for s in required_skills if s and s.lower() not in skills_blob]
    if missing:
        errors.append(f"new_skills is missing required skill(s): {', '.join(missing)}")

    normalized = {
        **decisions,
        "experiences": exp_ids,
        "project": proj_ids,
        "new_skills": skills,
    }
    return errors, normalized
