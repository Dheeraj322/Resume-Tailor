"""Serialize database rows into LaTeX, mirroring the prototype's module formats.

The module formats described in PROJECT_SPEC §1.2 are the reference templates.
Here we reproduce them from DB rows. Bullets are stored as plain text with
``**keyword**`` emphasis, which renders to ``\\textbf{...}``.

We build a single self-contained document string (no ``\\input`` of separate
files) for robust, sandboxed compilation in a temp directory.
"""

from __future__ import annotations

import re

# ─── TEXT ESCAPING + EMPHASIS ─────────────────────────────────────────────────

_ESCAPE_MAP = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}

_EMPHASIS_RE = re.compile(r"\*\*(.+?)\*\*")


def _escape(text: str) -> str:
    """Escape LaTeX-special characters in a plain-text run."""
    return "".join(_ESCAPE_MAP.get(ch, ch) for ch in text)


def latex_text(text: str) -> str:
    """Escape text and convert ``**bold**`` markers to ``\\textbf{...}``.

    The two operations are interleaved so the markers themselves are never
    escaped and the wrapped text is.
    """
    out: list[str] = []
    pos = 0
    for m in _EMPHASIS_RE.finditer(text or ""):
        out.append(_escape(text[pos:m.start()]))
        out.append(r"\textbf{" + _escape(m.group(1)) + "}")
        pos = m.end()
    out.append(_escape((text or "")[pos:]))
    return "".join(out)


def _bullets(bullets: list[str]) -> str:
    items = "\n".join(
        rf"   \item{{\empty {latex_text(b.strip())} \empty}}"
        for b in bullets
        if b and b.strip()
    )
    return (
        r"\begin{itemize}[noitemsep, topsep=0pt, left=1.5em]" + "\n"
        + items + "\n"
        + r"\end{itemize}"
    )


# ─── SECTION RENDERERS ─────────────────────────────────────────────────────────

def render_header(contact: dict, title: str) -> str:
    """Header block (PROJECT_SPEC §2.1). ``title`` is the per-JD tailored title."""
    pipe = r" $|$ "
    contact_bits = [rf"\footnotesize{{{latex_text(contact.get('location', ''))}}}"]
    if contact.get("email"):
        contact_bits.append(latex_text(contact["email"]))
    if contact.get("phone"):
        contact_bits.append(latex_text(contact["phone"]))
    for link in contact.get("links", []):
        url = link.get("url", "")
        label = latex_text(link.get("label", "link"))
        contact_bits.append(rf"\href{{{url}}}{{{label}}}")
    contact_line = pipe.join(contact_bits)
    return (
        r"\begin{tabularx}{\linewidth}{@{} C @{}}" + "\n"
        rf"\Large{{{latex_text(contact.get('name', ''))}}} \\[0.0pt]" + "\n"
        rf"\normalsize{{{latex_text(title)}}} \\[0.0pt]" + "\n"
        rf"{contact_line} \\[0.0pt]" + "\n"
        r"\end{tabularx}"
    )


def render_summary(role_opener: str, body: str) -> str:
    """Summary paragraph (PROJECT_SPEC §2.2). Only ``role_opener`` is tailored."""
    opener = latex_text(role_opener).strip()
    body_tex = latex_text(body).strip()
    joined = f"{opener} {body_tex}".strip()
    return rf"\footnotesize{{{joined}}}"


def render_experience(exp: dict) -> str:
    """One experience module (PROJECT_SPEC §2.3)."""
    pipe = r" $|$ "
    dates = exp.get("start", "")
    if exp.get("end"):
        dates = f"{exp.get('start', '')} - {exp['end']}".strip(" -")
    header_fields = [
        rf"\textbf{{\empty {latex_text(exp.get('title', ''))}\empty}}",
        rf"\textbf{{\empty {latex_text(exp.get('company', ''))}\empty}}",
        latex_text(dates),
        latex_text(exp.get("location", "")),
    ]
    header = pipe.join(f for f in header_fields if f)
    summary = (exp.get("summary") or "").strip()
    if summary:
        # Header break, then a one-line context blurb (mirrors the sample modules).
        intro = (
            r" \\[3.75pt]" + "\n"
            + rf"\footnotesize{{\empty {latex_text(summary)} \empty}}"
        )
    else:
        intro = "\n" + r"\vspace{-0.5pt}"
    return header + intro + "\n" + _bullets(exp.get("bullets", []))


def render_project(proj: dict) -> str:
    """One project module (PROJECT_SPEC §2.4) — title + optional dates + bullets."""
    title = rf"\textbf{{\empty {latex_text(proj.get('title', ''))}\empty}}"
    start, end = proj.get("start", ""), proj.get("end", "")
    dates = f"{start} - {end}".strip(" -") if end else start
    if dates:
        head = title + r" \\[3.75pt]" + "\n" + rf"\footnotesize{{{latex_text(dates)}}}"
    else:
        head = title + "\n" + r"\vspace{-0.5pt}"
    return head + "\n" + _bullets(proj.get("bullets", []))


def render_education(items: list[dict]) -> str:
    """Education entries (PROJECT_SPEC §2.5)."""
    blocks: list[str] = []
    for it in items:
        line1_parts = [rf"\textbf{{{latex_text(it.get('degree', ''))}}}"]
        inst = " ".join(
            p for p in [it.get("institution", ""), it.get("location", "")] if p
        ).strip()
        if it.get("location"):
            inst = f"{it.get('institution', '')}, {it['location']}"
        else:
            inst = it.get("institution", "")
        if inst:
            line1_parts.append(rf"{{{latex_text(inst)}}}")
        line1 = r" $|$ ".join(line1_parts) + r"  \\[3.75pt]"
        line2_parts = []
        if it.get("grade"):
            line2_parts.append(rf"{{{latex_text(it['grade'])}}}")
        if it.get("note"):
            line2_parts.append(rf"{{{latex_text(it['note'])}}}")
        line2 = r" $|$ ".join(line2_parts)
        block = line1 + ("\n" + line2 if line2 else "")
        blocks.append(block)
    return "\n\\\\[4pt]\n".join(blocks)


def render_skills(lines: list[str]) -> str:
    """Skills block (PROJECT_SPEC §2.6) — ``Category: a, b`` lines joined by ``\\``."""
    cleaned = [ln.strip().rstrip("\\").strip() for ln in lines if ln and ln.strip()]
    return "\\\\\n".join(latex_text(ln) for ln in cleaned)


def render_custom_section(section: dict) -> str:
    """An open-ended custom section (PROJECT_SPEC §2.7)."""
    blocks: list[str] = []
    for entry in section.get("entries", []):
        parts = []
        if entry.get("heading"):
            parts.append(rf"\textbf{{{latex_text(entry['heading'])}}}\\")
        if entry.get("meta"):
            parts.append(latex_text(entry["meta"]))
        if entry.get("bullets"):
            parts.append(_bullets(entry["bullets"]))
        blocks.append("\n".join(parts))
    return "\n\\\\[4pt]\n".join(blocks)


# ─── DOCUMENT ASSEMBLY ─────────────────────────────────────────────────────────

PREAMBLE_TEMPLATE = r"""\documentclass[a4paper,12pt]{article}

\usepackage{url}
\usepackage{parskip}
\RequirePackage{color}
\RequirePackage{graphicx}
\usepackage[usenames,dvipsnames]{xcolor}
\usepackage[top=%(top)s, bottom=%(bottom)s, scale=%(scale)s, left=%(left)s, right=%(right)s]{geometry}
\usepackage{tabularx}
\usepackage{enumitem}
\newcolumntype{C}{>{\centering\arraybackslash}X}
\usepackage{supertabular}
\newlength{\fullcollw}
\setlength{\fullcollw}{0.47\textwidth}
\usepackage{titlesec}
\usepackage{multicol}
\usepackage{multirow}
\usepackage[unicode, draft=false]{hyperref}
\definecolor{linkcolour}{rgb}{0,0.2,0.6}
\hypersetup{colorlinks,breaklinks,urlcolor=linkcolour,linkcolor=linkcolour}
\titleformat{\section}{\normalsize\scshape\raggedright}{}{0em}{}[\titlerule]
\titlespacing{\section}{0pt}{5pt}{5pt}
\usepackage{setspace}
\setstretch{%(stretch)s}
"""


def _section(title: str, body: str) -> str:
    return rf"\section{{{title}}}" + "\n" + body


# The standard sections (besides the fixed header + summary) and their default
# top-to-bottom order. The caller may pass a different order and omit keys to
# hide whole sections.
DEFAULT_SECTION_ORDER = ["experience", "projects", "education", "skills", "custom"]


def build_document(
    *,
    contact: dict,
    title: str,
    role_opener: str,
    summary_body: str,
    experiences: list[dict],
    projects: list[dict],
    education: list[dict],
    skills_lines: list[str],
    custom_sections: list[dict] | None = None,
    geometry: dict | None = None,
    stretch: float = 0.8,
    section_order: list[str] | None = None,
) -> str:
    """Assemble a complete, self-contained LaTeX document string."""
    geo = {
        "top": "0.4cm", "bottom": "0.1cm", "scale": "0.8",
        "left": "0.5cm", "right": "0.5cm",
    }
    if geometry:
        geo.update(geometry)
    geo["stretch"] = stretch

    parts: list[str] = [PREAMBLE_TEMPLATE % geo, r"\begin{document}", r"\pagestyle{empty}"]

    parts.append(render_header(contact, title))
    parts.append(render_summary(role_opener, summary_body))

    # Each standard section renders only if it has content; the order (and which
    # keys are present at all) is driven by ``section_order``.
    def _experience_block() -> str | None:
        if not experiences:
            return None
        return _section("Work Experience", "\n\n".join(render_experience(e) for e in experiences))

    def _projects_block() -> str | None:
        if not projects:
            return None
        return _section("Projects", "\n\n".join(render_project(p) for p in projects))

    def _education_block() -> str | None:
        return _section("Education", render_education(education)) if education else None

    def _skills_block() -> str | None:
        return _section("Skills", render_skills(skills_lines)) if skills_lines else None

    def _custom_block() -> str | None:
        blocks = [
            _section(cs.get("title", "Additional"), render_custom_section(cs))
            for cs in (custom_sections or [])
        ]
        return "\n\n".join(blocks) if blocks else None

    renderers = {
        "experience": _experience_block,
        "projects": _projects_block,
        "education": _education_block,
        "skills": _skills_block,
        "custom": _custom_block,
    }
    for key in section_order or DEFAULT_SECTION_ORDER:
        render = renderers.get(key)
        block = render() if render else None
        if block:
            parts.append(block)

    parts.append(r"\end{document}")
    return "\n\n".join(parts) + "\n"
