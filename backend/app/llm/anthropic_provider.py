"""Anthropic Claude provider — the recommended default (PROJECT_SPEC §3.2).

Uses the official ``anthropic`` SDK with structured output via
``output_config.format`` (json_schema) on Claude Opus 4.8. Note: Opus 4.8 does
not accept ``temperature`` (it 400s), so determinism is steered by the prompt
and the low-variance nature of the task.
"""

from __future__ import annotations

import json

from .base import LLMError, ResolvedConfig


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, cfg: ResolvedConfig) -> None:
        try:
            import anthropic
        except ImportError as e:  # pragma: no cover
            raise LLMError(
                "The 'anthropic' package is not installed. Run: pip install anthropic"
            ) from e
        # An explicit base_url lets advanced users point at a proxy/gateway.
        kwargs: dict = {}
        if cfg.api_key:
            kwargs["api_key"] = cfg.api_key
        if cfg.base_url:
            kwargs["base_url"] = cfg.base_url
        self._client = anthropic.Anthropic(**kwargs)
        self._model = cfg.model

    def complete_json(
        self, system: str, user: str, schema: dict, max_tokens: int | None = None
    ) -> dict:
        try:
            response = self._client.messages.create(
                model=self._model,
                max_tokens=max_tokens or 4096,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config={"format": {"type": "json_schema", "schema": schema}},
            )
        except Exception as e:  # surface a clean error to the API layer
            raise LLMError(f"Anthropic request failed: {e}") from e

        if getattr(response, "stop_reason", None) == "refusal":
            raise LLMError("The model declined to produce a tailored resume for this input.")

        text = next((b.text for b in response.content if getattr(b, "type", None) == "text"), "")
        if not text:
            raise LLMError("Empty response from Anthropic.")
        try:
            return json.loads(text)
        except json.JSONDecodeError as e:
            raise LLMError(f"Anthropic returned non-JSON output: {e}") from e
