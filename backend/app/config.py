"""Application configuration, paths, and LLM provider auto-detection.

This is a single-user, self-hosted app. By default the SQLite database and
generated PDFs are stored in ``data/`` at the project root (the dev/Docker
layout). When packaged as a desktop app, the Tauri shell sets
``RESUME_TAILOR_DATA_DIR`` to a per-user OS location (e.g. macOS "Application
Support") so all state persists across relaunches and app upgrades — see
``config.py`` / the packaging plan.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover - dotenv is a declared dependency
    load_dotenv = None

# ─── PATHS ──────────────────────────────────────────────────────────────────
# When frozen by PyInstaller, bundled resources live under ``sys._MEIPASS``;
# otherwise they sit next to the source tree. ``RESOURCE_DIR`` is where the
# read-only bundle (frontend dist, seed data, templates) is found.
_FROZEN = getattr(sys, "frozen", False)
if _FROZEN:
    RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    BACKEND_DIR = RESOURCE_DIR
    PROJECT_ROOT = RESOURCE_DIR
else:
    BACKEND_DIR = Path(__file__).resolve().parent.parent      # backend/
    PROJECT_ROOT = BACKEND_DIR.parent                         # project root
    RESOURCE_DIR = BACKEND_DIR

TEMPLATES_DIR = BACKEND_DIR / "app" / "templates"

# Writable per-user state. Honor RESUME_TAILOR_DATA_DIR (set by the desktop
# shell); otherwise fall back to the repo ``data/`` dir for dev/Docker.
_data_override = os.environ.get("RESUME_TAILOR_DATA_DIR", "").strip()
DATA_DIR = Path(_data_override).expanduser() if _data_override else PROJECT_ROOT / "data"
DB_PATH = DATA_DIR / "app.db"
APPLICATIONS_DIR = DATA_DIR / "Applications"

# Local HTTP port for the API/SPA server. The desktop shell picks a free port
# and passes it in; dev/Docker default to 8000.
PORT = int(os.environ.get("RESUME_TAILOR_PORT", "8000"))

# True when launched by the Tauri desktop shell (set via RESUME_TAILOR_DESKTOP).
# The webview can't open new tabs or trigger browser downloads, so in this mode
# the frontend asks the backend to open/save PDFs natively on the user's machine.
IS_DESKTOP = os.environ.get("RESUME_TAILOR_DESKTOP", "") == "1"

# Load environment from the project root .env (holds the LLM API key). In a
# packaged build there's no repo root, so also look beside the data dir.
if load_dotenv is not None:
    for env_path in (PROJECT_ROOT / ".env", DATA_DIR / ".env"):
        if env_path.exists():
            load_dotenv(env_path, override=False)

DATA_DIR.mkdir(parents=True, exist_ok=True)
APPLICATIONS_DIR.mkdir(parents=True, exist_ok=True)

# ─── LLM PROVIDER ─────────────────────────────────────────────────────────────
# Default models per provider. Claude is the recommended default (PROJECT_SPEC
# §3.2). The app is cross-provider: anything that speaks the Anthropic API
# (Claude) or the OpenAI Chat-Completions API (Groq, Ollama, OpenAI, OpenRouter,
# LM Studio, vLLM, …) works. Presets below seed sensible defaults; users can
# override the model, base URL, and key per-provider from the Settings UI.
ANTHROPIC_MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-opus-4-8")
GROQ_MODEL = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")

# kind: how to talk to it — "anthropic" (official SDK) or "openai" (Chat
# Completions over HTTP). env_key: the env var checked for a key fallback.
PROVIDER_PRESETS: dict[str, dict] = {
    "anthropic": {
        "label": "Claude (Anthropic)", "kind": "anthropic",
        "default_model": ANTHROPIC_MODEL, "base_url": None,
        "needs_key": True, "supports_base_url": False, "env_key": "ANTHROPIC_API_KEY",
    },
    "groq": {
        "label": "Groq", "kind": "openai",
        "default_model": GROQ_MODEL, "base_url": "https://api.groq.com/openai/v1",
        "needs_key": True, "supports_base_url": True, "env_key": "GROQ_API_KEY",
    },
    "openai": {
        "label": "OpenAI", "kind": "openai",
        "default_model": "gpt-4o-mini", "base_url": "https://api.openai.com/v1",
        "needs_key": True, "supports_base_url": True, "env_key": "OPENAI_API_KEY",
    },
    "ollama": {
        "label": "Ollama (local)", "kind": "openai",
        "default_model": "llama3.1", "base_url": "http://localhost:11434/v1",
        "needs_key": False, "supports_base_url": True, "env_key": "OLLAMA_API_KEY",
    },
    "openrouter": {
        "label": "OpenRouter", "kind": "openai",
        "default_model": "openai/gpt-4o-mini", "base_url": "https://openrouter.ai/api/v1",
        "needs_key": True, "supports_base_url": True, "env_key": "OPENROUTER_API_KEY",
    },
    "custom": {
        "label": "OpenAI-compatible (custom)", "kind": "openai",
        "default_model": "", "base_url": None,
        "needs_key": False, "supports_base_url": True, "env_key": "LLM_API_KEY",
    },
}

# Optional explicit override for env-only auto-detection: LLM_PROVIDER=anthropic|groq|…
_FORCED_PROVIDER = os.environ.get("LLM_PROVIDER", "").strip().lower() or None

_PLACEHOLDER_KEYS = {"", "gsk_your_key_here", "sk-ant-...", "your-api-key"}


def env_key_for(provider: str) -> str | None:
    """Return the API key from the environment for a preset, if set & non-placeholder."""
    preset = PROVIDER_PRESETS.get(provider)
    if not preset:
        return None
    value = os.environ.get(preset["env_key"], "").strip()
    return value if value not in _PLACEHOLDER_KEYS else None


def detect_provider() -> str | None:
    """Env-var auto-detection: explicit override, else first preset with a key."""
    if _FORCED_PROVIDER and _FORCED_PROVIDER in PROVIDER_PRESETS:
        preset = PROVIDER_PRESETS[_FORCED_PROVIDER]
        if not preset["needs_key"] or env_key_for(_FORCED_PROVIDER):
            return _FORCED_PROVIDER
    # Prefer Claude, then Groq, then any other preset that has a usable key.
    # (Keyless providers like Ollama are only auto-selected via LLM_PROVIDER above.)
    for name in ("anthropic", "groq", "openai", "openrouter"):
        if env_key_for(name):
            return name
    return None
