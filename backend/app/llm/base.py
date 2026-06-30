"""Provider-agnostic LLM interface (PROJECT_SPEC §3.2) — cross-provider.

The app supports any provider that speaks either the Anthropic API (Claude) or
the OpenAI Chat-Completions API (Groq, Ollama, OpenAI, OpenRouter, LM Studio,
vLLM, or a custom endpoint). Configuration is resolved in this order:

1. The DB-backed ``LLMSettings`` row (set from the Settings UI).
2. Environment variables (``LLM_PROVIDER`` + per-provider API keys).

``get_provider()`` returns a provider whose ``complete_json`` yields the §3.4
decision JSON as a validated dict.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from .. import config, crypto


class LLMError(RuntimeError):
    pass


class LLMNotConfigured(LLMError):
    pass


@dataclass
class ResolvedConfig:
    """The concrete settings used to build a provider for one request."""

    provider: str          # preset key, e.g. "anthropic", "groq", "ollama"
    kind: str              # "anthropic" | "openai"
    model: str
    base_url: str | None
    api_key: str | None
    temperature: float | None


class Provider(Protocol):
    name: str

    def complete_json(
        self, system: str, user: str, schema: dict, max_tokens: int | None = None
    ) -> dict:
        """Return a JSON object matching ``schema`` for the given prompt.

        ``max_tokens`` caps the generation length; pass a small value for cheap
        connectivity probes (see the Settings "Test connection" endpoint).
        """
        ...


def _db_settings():
    """Read the singleton LLMSettings row, or None if the table/row is absent."""
    try:
        from ..database import SessionLocal
        from ..models import LLMSettings
    except Exception:  # pragma: no cover - import-time safety
        return None
    db = SessionLocal()
    try:
        return db.get(LLMSettings, 1)
    except Exception:
        return None
    finally:
        db.close()


def resolve_config() -> ResolvedConfig | None:
    """Resolve the active provider config from DB settings, then env fallback."""
    row = _db_settings()
    provider = (row.provider if row and row.provider else "") or config.detect_provider() or ""
    if not provider or provider not in config.PROVIDER_PRESETS:
        return None

    preset = config.PROVIDER_PRESETS[provider]
    # Per-field precedence: explicit DB value → preset default.
    use_db = bool(row and row.provider == provider)
    model = (row.model if use_db and row.model else "") or preset["default_model"]
    base_url = (row.base_url if use_db and row.base_url else None) or preset["base_url"]
    api_key = (crypto.decrypt(row.api_key) if use_db and row.api_key else None) or config.env_key_for(provider)
    temperature = row.temperature if use_db and row.temperature is not None else None

    if preset["needs_key"] and not api_key:
        return None
    return ResolvedConfig(
        provider=provider, kind=preset["kind"], model=model,
        base_url=base_url, api_key=api_key, temperature=temperature,
    )


def get_provider() -> Provider:
    """Return the configured provider, or raise if none is usable."""
    cfg = resolve_config()
    if cfg is None:
        raise LLMNotConfigured(
            "No LLM provider configured. Pick a provider and add a key in Settings, "
            "or set an API key (e.g. ANTHROPIC_API_KEY) in your environment / .env file."
        )
    if cfg.kind == "anthropic":
        from .anthropic_provider import AnthropicProvider

        return AnthropicProvider(cfg)
    if cfg.kind == "openai":
        from .openai_provider import OpenAICompatibleProvider

        return OpenAICompatibleProvider(cfg)
    raise LLMNotConfigured(f"Unknown provider kind: {cfg.kind}")


def status_summary() -> dict:
    """A summary of the active LLM configuration for the API/UI."""
    cfg = resolve_config()
    return {
        "active_provider": cfg.provider if cfg else None,
        "active_model": cfg.model if cfg else None,
        "configured": cfg is not None,
    }
