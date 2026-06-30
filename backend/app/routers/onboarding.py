"""Onboarding wizard (PROJECT_SPEC §4.1–§4.3).

Serves the questionnaire and turns the user's answers into a tailoring profile.

The questionnaire is deliberately split into themed *sections*: it first builds a
well-rounded picture of who the candidate is (their story, direction, strengths
and voice) and only then collects the mechanical formatting rules. Structured
settings are derived directly; the free-text instructions are drafted by the LLM
(with a deterministic template fallback when no key is set).

The draft can either stand alone or be *merged into* the user's existing
tailoring instructions — pass ``existing_prompt`` to append/integrate rather than
replace what they've already written.
"""

from __future__ import annotations

from fastapi import APIRouter

from ..llm.base import LLMError, get_provider
from ..schemas import OnboardingDraftRequest, OnboardingDraftResponse

router = APIRouter(prefix="/api/onboarding", tags=["onboarding"])

# The questionnaire. `key` names the answer field; `type` drives the widget;
# `section` groups questions in the wizard; `help`/`placeholder` guide the answer;
# `optional` lets the user skip without an answer.
QUESTIONS = [
    # ── 1. About you ─────────────────────────────────────────────────────────
    {"key": "field", "type": "text", "section": "About you",
     "question": "What field/industry are you in, and what roles do you target?",
     "placeholder": "e.g. Backend engineering — Senior/Staff roles at product companies",
     "help": "This anchors every tailoring decision."},
    {"key": "seniority", "type": "choice", "section": "About you", "default": "Mid-level",
     "options": ["Internship", "Entry / New-grad", "Mid-level", "Senior",
                 "Staff / Principal", "Management", "Executive"],
     "question": "What seniority level are you targeting?"},
    {"key": "years_experience", "type": "number", "section": "About you", "default": 3,
     "question": "Roughly how many years of relevant experience do you have?"},
    {"key": "location_constraints", "type": "text", "section": "About you", "optional": True,
     "question": "Any location, remote, or work-authorization details to keep in mind?",
     "placeholder": "e.g. Remote (US), open to Boston; needs visa sponsorship",
     "help": "Optional — helps the model frame relocation/remote-friendly phrasing."},

    # ── 2. Career direction ──────────────────────────────────────────────────
    {"key": "career_goals", "type": "text", "section": "Career direction", "optional": True,
     "question": "Where do you want this resume to take you — what's the next step?",
     "placeholder": "e.g. Move from IC into a team-lead role on platform/infra teams",
     "help": "The resume should pull toward this goal, not just describe the past."},
    {"key": "target_companies", "type": "text", "section": "Career direction", "optional": True,
     "question": "What kinds of companies or teams are you aiming for?",
     "placeholder": "e.g. Early-stage startups, FAANG, research labs, agencies"},
    {"key": "pivot", "type": "text", "section": "Career direction", "optional": True,
     "question": "Are you changing fields or specializations? If so, from what to what?",
     "placeholder": "e.g. Moving from data analyst → ML engineer",
     "help": "If you're pivoting, the model will bridge old experience to the new target."},

    # ── 3. Your story & strengths ────────────────────────────────────────────
    {"key": "narrative", "type": "text", "section": "Your story & strengths",
     "question": "In a sentence or two, what's the through-line of your career — "
                 "the story every resume should tell?",
     "placeholder": "e.g. I build reliable data infrastructure that lets product teams "
                    "ship faster, and I've done it at three different scales.",
     "help": "This is the spine the whole resume hangs on."},
    {"key": "signature_achievements", "type": "text", "section": "Your story & strengths",
     "optional": True,
     "question": "What 2–3 accomplishments are you proudest of? Include numbers/impact.",
     "placeholder": "e.g. Cut p99 latency 60%; led a 6-person team; grew ARR $2M→$8M",
     "help": "These are your headline wins — the model will surface them when relevant."},
    {"key": "expertise", "type": "list", "section": "Your story & strengths", "optional": True,
     "question": "What are your core areas of expertise or specialization?",
     "placeholder": "distributed systems, Postgres, payments, team leadership"},
    {"key": "emphasize", "type": "text", "section": "Your story & strengths", "optional": True,
     "question": "What should the resume always emphasize about you?",
     "placeholder": "e.g. Ownership end-to-end, measurable impact, cross-team influence"},
    {"key": "deemphasize", "type": "text", "section": "Your story & strengths", "optional": True,
     "question": "Anything to downplay or de-emphasize?",
     "placeholder": "e.g. An older support role, a non-CS degree, a short stint",
     "help": "The model won't hide facts, but it can give these less real estate."},
    {"key": "voice", "type": "choice", "section": "Your story & strengths",
     "default": "Concise & metric-driven",
     "options": ["Concise & metric-driven", "Confident & impactful", "Plain & straightforward",
                 "Warm & narrative", "Technical & precise"],
     "question": "What tone should the writing have?"},

    # ── 4. Resume mechanics ──────────────────────────────────────────────────
    {"key": "page_limit", "type": "number", "section": "Resume mechanics", "default": 1,
     "question": "How many pages should the resume be?"},
    {"key": "num_experiences", "type": "number", "section": "Resume mechanics", "default": 5,
     "question": "How many experiences should appear on one resume?"},
    {"key": "num_projects", "type": "number", "section": "Resume mechanics", "default": 1,
     "question": "How many projects should appear on one resume?"},
    {"key": "ordering", "type": "choice", "section": "Resume mechanics", "default": "newest-first",
     "options": ["newest-first", "oldest-first", "relevance"],
     "question": "What order should experiences be in?"},

    # ── 5. Titles & skills ───────────────────────────────────────────────────
    {"key": "title_policy", "type": "text", "section": "Titles & skills",
     "question": "Should the job title match the JD exactly, or be generalized? "
                 "Give examples of how you'd generalize.",
     "placeholder": "e.g. Generalize: 'Sr. Backend Eng' for most backend JDs"},
    {"key": "title_blocklist", "type": "list", "section": "Titles & skills", "optional": True,
     "question": "Are there words that must NEVER appear in your title?",
     "placeholder": "Intern, Junior, Associate"},
    {"key": "required_skills", "type": "list", "section": "Titles & skills", "optional": True,
     "question": "Which skills must ALWAYS appear, regardless of JD?",
     "placeholder": "Python, SQL, AWS"},
    {"key": "skills_format", "type": "text", "section": "Titles & skills", "optional": True,
     "question": "How should skills be grouped/labeled? Any length/line limits?",
     "placeholder": "e.g. Group by Languages / Frameworks / Tools; max 3 lines"},

    # ── 6. Output & guardrails ───────────────────────────────────────────────
    {"key": "naming_format", "type": "text", "section": "Output & guardrails",
     "default": "{name}_{org}_{role}",
     "question": "How should output files be named? (template with placeholders)"},
    {"key": "locked_sections", "type": "list", "section": "Output & guardrails", "optional": True,
     "question": "Any sections that are fixed and must never be auto-edited?",
     "placeholder": "Education, Certifications"},
    {"key": "cover_letter", "type": "text", "section": "Output & guardrails", "optional": True,
     "question": "Do you want cover letters? If so, describe the tone and any hard rules.",
     "placeholder": "e.g. Yes — warm but concise, 3 paragraphs, no clichés"},
    {"key": "extra", "type": "text", "section": "Output & guardrails", "optional": True,
     "question": "Anything else about your style or hard 'never do this' rules?",
     "placeholder": "e.g. Never claim management I didn't do; no buzzword soup"},
]

_DRAFT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {"prompt_text": {"type": "string"}},
    "required": ["prompt_text"],
}


@router.get("/questions")
def get_questions():
    return {"questions": QUESTIONS}


def _int(value, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _list(value) -> list[str]:
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    if isinstance(value, str):
        return [s.strip() for s in value.split(",") if s.strip()]
    return []


def _settings_from_answers(a: dict) -> dict:
    return {
        "field": str(a.get("field", "")),
        "target_roles": str(a.get("field", "")),
        "seniority": str(a.get("seniority", "")),
        "years_experience": _int(a.get("years_experience"), 0),
        "num_experiences": _int(a.get("num_experiences"), 5),
        "num_projects": _int(a.get("num_projects"), 1),
        "ordering": str(a.get("ordering", "newest-first")),
        "page_limit": _int(a.get("page_limit"), 1),
        "title_blocklist": _list(a.get("title_blocklist")),
        "naming_format": str(a.get("naming_format", "{name}_{org}_{role}")),
        "locked_sections": _list(a.get("locked_sections")),
    }


def _line(label: str, value) -> str:
    """A bullet line, or '' when the user left the answer blank."""
    if isinstance(value, list):
        value = ", ".join(value)
    value = str(value or "").strip()
    return f"- {label}: {value}\n" if value else ""


def _context_block(a: dict, settings: dict) -> str:
    """The 'who is this candidate' narrative — the part worth appending."""
    yrs = settings["years_experience"]
    yrs_str = f"{yrs} years" if yrs else "(unspecified)"
    lines = [
        _line("Field & target roles", a.get("field")),
        _line("Seniority target", a.get("seniority")),
        _line("Experience", yrs_str if yrs else ""),
        _line("Career goal / next step", a.get("career_goals")),
        _line("Target companies / teams", a.get("target_companies")),
        _line("Pivot", a.get("pivot")),
        _line("Career through-line", a.get("narrative")),
        _line("Signature achievements", a.get("signature_achievements")),
        _line("Core expertise", _list(a.get("expertise"))),
        _line("Always emphasize", a.get("emphasize")),
        _line("De-emphasize", a.get("deemphasize")),
        _line("Writing tone", a.get("voice")),
        _line("Location / work authorization", a.get("location_constraints")),
    ]
    body = "".join(l for l in lines if l) or "- (no additional context provided)\n"
    return "CANDIDATE CONTEXT\n" + body


def _rules_block(a: dict, settings: dict) -> str:
    """The mechanical tailoring rules derived from the structured answers."""
    return f"""LENGTH
- The finished resume MUST fit on {settings['page_limit']} page(s). Treat this as a hard constraint.

SELECTION
- Choose the best {settings['num_experiences']} experiences and {settings['num_projects']} project(s).
- Order experiences {settings['ordering']}.
- Bias selection toward what advances the candidate's stated goal and through-line above.

TITLE
- {a.get('title_policy', 'Generalize the role; do not copy the JD title verbatim.')}
- Never use these words in the title: {', '.join(settings['title_blocklist']) or '(none)'}.

SUMMARY
- Mirror the JD's language where the candidate genuinely fits; never fabricate experience.
- Write in this tone: {a.get('voice', 'concise & metric-driven')}.

SKILLS
- Always include: {', '.join(_list(a.get('required_skills'))) or '(none)'}.
- Grouping/format: {a.get('skills_format') or 'group into clear category lines; surface JD-relevant skills first.'}

LOCKED SECTIONS
- Never auto-edit: {', '.join(settings['locked_sections']) or '(none)'}.

OUTPUT
- File name format: {settings['naming_format']}.

COVER LETTER (only on request)
- {a.get('cover_letter') or '(not requested)'}

EXTRA PREFERENCES
- {a.get('extra') or '(none)'}"""


def _template_prompt(a: dict, settings: dict) -> str:
    """Full standalone profile: candidate context followed by tailoring rules."""
    return (
        "You are tailoring this candidate's resume for each job description. "
        "Use the context below to make every choice serve who they are and where "
        "they're headed.\n\n"
        + _context_block(a, settings)
        + "\n"
        + _rules_block(a, settings)
    )


def _append_template(existing: str, a: dict, settings: dict) -> str:
    """Deterministic fallback: append a delimited profile block to existing text."""
    addition = _template_prompt(a, settings)
    return (
        existing.rstrip()
        + "\n\n"
        + "── ADDED BY GUIDED WIZARD ──\n"
        + addition
    )


@router.post("/draft", response_model=OnboardingDraftResponse)
def draft_profile(payload: OnboardingDraftRequest):
    a = payload.answers
    settings = _settings_from_answers(a)
    existing = (payload.existing_prompt or "").strip()

    if existing:
        baseline = _append_template(existing, a, settings)
        system = (
            "You help users maintain a single, coherent set of resume-tailoring "
            "instructions."
        )
        user = (
            "Below are the user's EXISTING tailoring instructions, followed by NEW "
            "context and preferences they just provided in a guided wizard.\n\n"
            "Produce ONE merged set of instructions that:\n"
            "- preserves every concrete rule already in the existing instructions "
            "(counts, blocked words, required skills, naming, locked sections);\n"
            "- integrates the new candidate context (story, goals, strengths, tone) "
            "naturally, adding a clear CANDIDATE CONTEXT section if one is missing;\n"
            "- removes duplicates and contradictions, preferring the newer answer;\n"
            "- invents no facts the user did not provide.\n\n"
            "=== EXISTING INSTRUCTIONS ===\n" + existing + "\n\n"
            "=== NEW CONTEXT & PREFERENCES ===\n" + _template_prompt(a, settings)
        )
    else:
        baseline = _template_prompt(a, settings)
        system = "You help users author clear resume-tailoring instructions."
        user = (
            "Rewrite the following resume-tailoring instructions into a clear, "
            "consistent set of preferences in the same structure. Keep the "
            "CANDIDATE CONTEXT section and all concrete rules (counts, blocked "
            "words, required skills, naming, locked sections). Do not invent facts "
            "the user did not provide.\n\n" + baseline
        )

    # Try to polish/merge with the LLM; fall back to the deterministic text.
    try:
        provider = get_provider()
        result = provider.complete_json(system, user, _DRAFT_SCHEMA)
        prompt_text = result.get("prompt_text", "").strip() or baseline
    except (LLMError, Exception):
        prompt_text = baseline

    return OnboardingDraftResponse(prompt_text=prompt_text, settings=settings)
