"""Sandboxed LaTeX compilation + fit-to-N-pages loop (PROJECT_SPEC §3.5).

We render a self-contained document in a temp directory and run ``latexmk`` with
``-no-shell-escape`` so user content can never trigger shell execution. After a
successful compile we count pages with ``pypdf`` and, if the result exceeds the
page limit, apply progressively cheaper-to-costlier trims and recompile, capped
at a small number of attempts.
"""

from __future__ import annotations

import copy
import logging
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from . import latex

log = logging.getLogger("uvicorn.error")

# Packages the generated document (see latex.py) always needs. Pre-installed on
# first run so the first real compile is fast and works offline thereafter.
BASE_PACKAGES = [
    "latexmk", "geometry", "tabularx", "enumitem", "supertabular", "titlesec",
    "multirow", "hyperref", "setspace", "xcolor", "parskip", "url", "graphics",
    "tools",  # provides multicol, etc.
]

# Max times we'll try to auto-install missing packages and recompile one doc.
_MAX_AUTOGROW_ATTEMPTS = 6


class LatexNotInstalled(RuntimeError):
    pass


@dataclass
class CompileResult:
    success: bool
    pdf_bytes: bytes | None = None
    page_count: int | None = None
    log_tail: str = ""
    trims_applied: list[str] = field(default_factory=list)
    error: str | None = None


def latexmk_available() -> bool:
    return shutil.which("latexmk") is not None


def tlmgr_available() -> bool:
    """True when a TeX Live package manager is on PATH (TinyTeX / TeX Live)."""
    return shutil.which("tlmgr") is not None


# Patterns LaTeX/kpathsea emit when a file from an uninstalled package is needed.
_MISSING_FILE_RES = [
    re.compile(r"! LaTeX Error: File [`'\"]([^`'\"]+)[`'\"] not found"),
    re.compile(r"! I can't find file [`'\"]([^`'\"]+)[`'\"]"),
    re.compile(r"! Font \S+=([\w-]+) .* not loadable"),
    re.compile(r"kpathsea: Running mktex\S+\s+(\S+)"),
    re.compile(r"Package .* Error: .* file [`'\"]([^`'\"]+)[`'\"]"),
]


def _missing_files_from_log(log_text: str) -> list[str]:
    """Extract the file names (e.g. ``xcolor.sty``) LaTeX couldn't find."""
    found: list[str] = []
    for line in log_text.splitlines():
        for rx in _MISSING_FILE_RES:
            m = rx.search(line)
            if m:
                name = m.group(1).strip()
                if name and name not in found:
                    found.append(name)
    return found


def _tlmgr_package_for_file(filename: str) -> str | None:
    """Map a missing file (``foo.sty``) to its containing TeX Live package.

    Prefers the remote DB (``--global``) so it can find packages not yet
    installed; falls back to the local DB if the remote is unavailable."""
    # A bare name without extension (e.g. a font) — search as-is too.
    query = f"/{filename}" if "." in filename else filename
    for args in (["--global", "--file", query], ["--file", query]):
        try:
            proc = subprocess.run(
                ["tlmgr", "search", *args],
                capture_output=True, text=True, timeout=60,
            )
        except (subprocess.TimeoutExpired, OSError):
            continue
        # Output groups files under a "pkgname:" header line. Take the first.
        for line in proc.stdout.splitlines():
            line = line.rstrip()
            if line.endswith(":") and not line.startswith(" ") and "\t" not in line:
                return line[:-1].strip()
    return None


def _tlmgr_install(packages: list[str]) -> bool:
    """Install packages via tlmgr. Returns True if the command succeeded."""
    if not packages:
        return False
    try:
        proc = subprocess.run(
            ["tlmgr", "install", *packages],
            capture_output=True, text=True, timeout=300,
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        log.warning("tlmgr install %s failed to run: %s", packages, exc)
        return False
    if proc.returncode != 0:
        log.warning("tlmgr install %s exited %s: %s", packages, proc.returncode,
                    (proc.stderr or proc.stdout)[-400:])
    else:
        log.info("Auto-installed LaTeX package(s): %s", ", ".join(packages))
    return proc.returncode == 0


def ensure_base_packages(sentinel_dir: Path | None = None) -> None:
    """Pre-install the document's known package set once (first-run warm-up).

    Guarded by a sentinel file under ``sentinel_dir`` (the data dir) so it runs
    at most once per install. No-op when tlmgr isn't available (e.g. the Docker
    image already ships full TeX Live, or the host TeX install is managed
    elsewhere)."""
    if not tlmgr_available():
        return
    sentinel = None
    if sentinel_dir is not None:
        sentinel = sentinel_dir / ".tex_packages_ready"
        if sentinel.exists():
            return
    if _tlmgr_install(BASE_PACKAGES) and sentinel is not None:
        try:
            sentinel.write_text("ok", encoding="utf-8")
        except OSError:
            pass


def _run_latexmk(tmpdir: Path) -> tuple[subprocess.CompletedProcess, str]:
    """Invoke latexmk once in ``tmpdir`` and return (proc, log_tail)."""
    proc = subprocess.run(
        [
            "latexmk", "-pdf", "-no-shell-escape",
            "-interaction=nonstopmode", "-halt-on-error",
            "resume.tex",
        ],
        cwd=tmpdir,
        capture_output=True,
        text=True,
        timeout=120,
    )
    log_path = tmpdir / "resume.log"
    if log_path.exists():
        full_log = log_path.read_text(errors="replace")
    else:
        full_log = (proc.stdout or "") + (proc.stderr or "")
    return proc, full_log


def _compile_once(tex: str) -> tuple[bool, bytes | None, str]:
    """Compile a single document string. Returns (success, pdf_bytes, log_tail).

    On a missing-package failure, resolve the file to a TeX Live package, install
    it with tlmgr, and recompile — the "auto-grow" behavior that lets a small
    bundled TinyTeX fetch what a given résumé needs on demand."""
    with tempfile.TemporaryDirectory(prefix="resume_") as tmp:
        tmpdir = Path(tmp)
        (tmpdir / "resume.tex").write_text(tex, encoding="utf-8")
        pdf_path = tmpdir / "resume.pdf"

        installed: set[str] = set()
        full_log = ""
        for _ in range(_MAX_AUTOGROW_ATTEMPTS):
            proc, full_log = _run_latexmk(tmpdir)
            if proc.returncode == 0 and pdf_path.exists():
                return True, pdf_path.read_bytes(), _tail(full_log)

            # Try to auto-grow: only if a package manager is present and the log
            # points at specific missing files we haven't already installed.
            if not tlmgr_available():
                break
            missing = _missing_files_from_log(full_log)
            pkgs: list[str] = []
            for fname in missing:
                pkg = _tlmgr_package_for_file(fname)
                if pkg and pkg not in installed:
                    pkgs.append(pkg)
                    installed.add(pkg)
            if not pkgs or not _tlmgr_install(pkgs):
                break
            # Clear latexmk's stale aux/fdb so it fully recompiles.
            for stale in tmpdir.glob("resume.*"):
                if stale.suffix not in (".tex",):
                    stale.unlink(missing_ok=True)

        return False, None, _tail(full_log)


def _tail(log_text: str, lines: int = 40) -> str:
    return "\n".join(log_text.splitlines()[-lines:])


# ─── TRIM LEVERS (applied cumulatively across recompile attempts) ──────────────

def _trim_bullets(params: dict, max_bullets: int) -> dict:
    p = copy.deepcopy(params)
    for exp in p.get("experiences", []):
        exp["bullets"] = exp.get("bullets", [])[:max_bullets]
    for proj in p.get("projects", []):
        proj["bullets"] = proj.get("bullets", [])[:max_bullets]
    return p


def _drop_last_experience(params: dict) -> dict:
    p = copy.deepcopy(params)
    if len(p.get("experiences", [])) > 1:
        p["experiences"] = p["experiences"][:-1]
    return p


def _tighten_spacing(params: dict) -> dict:
    p = copy.deepcopy(params)
    p["stretch"] = 0.72
    p["geometry"] = {"top": "0.3cm", "bottom": "0.1cm", "left": "0.4cm", "right": "0.4cm"}
    return p


def compile_resume(
    params: dict,
    *,
    page_limit: int = 1,
    max_recompiles: int = 3,
) -> CompileResult:
    """Build → compile → enforce page limit via a bounded trim loop.

    ``params`` are the kwargs for :func:`latex.build_document`.
    """
    if not latexmk_available():
        raise LatexNotInstalled(
            "latexmk not found. Install MacTeX (macOS) or TeX Live (Linux/Windows)."
        )

    # Each stage is (label, transform). Stage 0 is the untouched document.
    stages = [
        ("original", lambda p: p),
        ("reduced bullets to 2 per entry", lambda p: _trim_bullets(p, 2)),
        ("dropped lowest-ranked experience", _drop_last_experience),
        ("tightened spacing/margins", _tighten_spacing),
    ]
    stages = stages[: max_recompiles + 1]

    last_result: CompileResult | None = None
    applied: list[str] = []
    current = params

    for i, (label, transform) in enumerate(stages):
        current = transform(current)
        if i > 0:
            applied.append(label)

        tex = latex.build_document(**current)
        ok, pdf, log_tail = _compile_once(tex)

        if not ok:
            # A failed compile is terminal — surface the log.
            return CompileResult(
                success=False, log_tail=log_tail,
                trims_applied=applied[:-1] if i > 0 else [],
                error="LaTeX compilation failed.",
            )

        pages = _count_pages_bytes(pdf)
        last_result = CompileResult(
            success=True, pdf_bytes=pdf, page_count=pages,
            log_tail=log_tail, trims_applied=list(applied),
        )

        if pages <= page_limit:
            return last_result

    # Exhausted attempts — return the best (smallest) we produced anyway.
    return last_result or CompileResult(success=False, error="No output produced.")


def _count_pages_bytes(pdf_bytes: bytes) -> int:
    import io

    from pypdf import PdfReader

    return len(PdfReader(io.BytesIO(pdf_bytes)).pages)
