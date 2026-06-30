"""LLM provider configuration endpoints (cross-provider).

Lets the user pick and customize the LLM backend from the Settings UI: provider
preset (Claude, Groq, Ollama, OpenAI, OpenRouter, or a custom OpenAI-compatible
endpoint), model, base URL, and API key. Settings are stored in the singleton
``LLMSettings`` row; env vars remain the fallback.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import config, crypto, models
from ..database import get_db
from ..llm import base as llm_base
from ..schemas import (
    LLMConfigOut, LLMConfigUpdate, LLMProviderPreset, LLMStatus, LLMTestResult,
)
from ..tailor import compile as comp

router = APIRouter(prefix="/api", tags=["llm"])


def _settings(db: Session) -> models.LLMSettings:
    row = db.get(models.LLMSettings, 1)
    if row is None:
        row = models.LLMSettings(id=1, provider="", model="", base_url=None, api_key=None)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _presets() -> list[LLMProviderPreset]:
    return [
        LLMProviderPreset(
            id=key, label=p["label"], kind=p["kind"],
            default_model=p["default_model"], default_base_url=p["base_url"],
            needs_key=p["needs_key"], supports_base_url=p["supports_base_url"],
            env_key_present=config.env_key_for(key) is not None,
        )
        for key, p in config.PROVIDER_PRESETS.items()
    ]


def _config_out(row: models.LLMSettings) -> LLMConfigOut:
    summary = llm_base.status_summary()
    return LLMConfigOut(
        provider=row.provider or "",
        model=row.model or "",
        base_url=row.base_url,
        api_key_present=bool(row.api_key),
        temperature=row.temperature,
        active_provider=summary["active_provider"],
        active_model=summary["active_model"],
        configured=summary["configured"],
        presets=_presets(),
    )


@router.get("/llm-status", response_model=LLMStatus)
def llm_status():
    summary = llm_base.status_summary()
    return LLMStatus(
        active_provider=summary["active_provider"],
        active_model=summary["active_model"],
        configured=summary["configured"],
        latex_available=comp.latexmk_available(),
    )


@router.get("/llm-config", response_model=LLMConfigOut)
def get_llm_config(db: Session = Depends(get_db)):
    return _config_out(_settings(db))


@router.put("/llm-config", response_model=LLMConfigOut)
def update_llm_config(payload: LLMConfigUpdate, db: Session = Depends(get_db)):
    row = _settings(db)
    if payload.provider is not None:
        row.provider = payload.provider.strip()
    if payload.model is not None:
        row.model = payload.model.strip()
    if payload.base_url is not None:
        row.base_url = payload.base_url.strip() or None
    if payload.temperature is not None:
        row.temperature = payload.temperature
    # api_key: None = leave; "" = clear; otherwise set (encrypted at rest).
    if payload.api_key is not None:
        row.api_key = crypto.encrypt(payload.api_key.strip() or None)
    db.commit()
    db.refresh(row)
    return _config_out(row)


@router.post("/llm-config/test", response_model=LLMTestResult)
def test_llm_config():
    """Probe the active provider with a tiny request and report success/failure."""
    cfg = llm_base.resolve_config()
    if cfg is None:
        return LLMTestResult(
            ok=False, provider=None,
            message="No provider configured. Pick one and add a key, then save.",
        )
    schema = {
        "type": "object",
        "properties": {"ok": {"type": "boolean"}},
        "required": ["ok"],
        "additionalProperties": False,
    }
    try:
        provider = llm_base.get_provider()
        # Cap the probe hard: this validates connectivity + key + that the model
        # loads, without paying for a full generation (matters for local models
        # like Ollama, where generation length dominates after model load).
        provider.complete_json(
            "You are a connectivity probe. Reply with JSON only.",
            'Return {"ok": true}.',
            schema,
            max_tokens=16,
        )
        return LLMTestResult(
            ok=True, provider=cfg.provider, model=cfg.model,
            message=f"Connected to {cfg.provider} ({cfg.model}).",
        )
    except llm_base.LLMError as e:
        return LLMTestResult(ok=False, provider=cfg.provider, model=cfg.model, message=str(e))
    except Exception as e:  # pragma: no cover - defensive
        return LLMTestResult(ok=False, provider=cfg.provider, model=cfg.model, message=str(e))
