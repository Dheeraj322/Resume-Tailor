"""Generic OpenAI-compatible provider (cross-provider).

Talks to any endpoint that implements the OpenAI ``/chat/completions`` API:
Groq, Ollama, OpenAI, OpenRouter, LM Studio, vLLM, or a custom gateway. Uses
plain HTTP via ``httpx`` so no per-vendor SDK is required — only a base URL, a
model, and (usually) an API key.

These backends don't enforce a JSON *schema*, so we request JSON-object mode and
fold a compact schema hint into the prompt; the engine validates the result
server-side (PROJECT_SPEC §3.4, §4.5).
"""

from __future__ import annotations

import json

import httpx

from .base import LLMError, ResolvedConfig


class OpenAICompatibleProvider:
    def __init__(self, cfg: ResolvedConfig) -> None:
        if not cfg.base_url:
            raise LLMError(
                f"Provider '{cfg.provider}' needs a base URL "
                "(e.g. http://localhost:11434/v1 for Ollama). Set it in Settings."
            )
        if not cfg.model:
            raise LLMError(f"Provider '{cfg.provider}' needs a model name. Set it in Settings.")
        self.name = cfg.provider
        self._url = cfg.base_url.rstrip("/") + "/chat/completions"
        self._model = cfg.model
        self._api_key = cfg.api_key
        self._temperature = 0.2 if cfg.temperature is None else cfg.temperature

    def complete_json(
        self, system: str, user: str, schema: dict, max_tokens: int | None = None
    ) -> dict:
        # Fold a compact schema hint into the system prompt so schema-less
        # backends still aim for the right shape.
        system_with_hint = (
            f"{system}\n\nReturn ONLY a single JSON object matching this shape "
            f"(no markdown, no prose):\n{json.dumps(schema)}"
        )
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        payload = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": system_with_hint},
                {"role": "user", "content": user},
            ],
            "temperature": self._temperature,
            "response_format": {"type": "json_object"},
        }
        if max_tokens is not None:
            payload["max_tokens"] = max_tokens

        try:
            resp = httpx.post(self._url, headers=headers, json=payload, timeout=120.0)
        except httpx.HTTPError as e:
            raise LLMError(f"{self.name} request failed: {e}") from e

        if resp.status_code >= 400:
            # Some servers reject response_format; retry once without it.
            if "response_format" in resp.text or resp.status_code == 400:
                payload.pop("response_format", None)
                try:
                    resp = httpx.post(self._url, headers=headers, json=payload, timeout=120.0)
                except httpx.HTTPError as e:
                    raise LLMError(f"{self.name} request failed: {e}") from e
            if resp.status_code >= 400:
                raise LLMError(f"{self.name} returned HTTP {resp.status_code}: {resp.text[:300]}")

        try:
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
        except (json.JSONDecodeError, KeyError, IndexError, TypeError) as e:
            raise LLMError(f"{self.name} returned an unexpected response: {e}") from e

        return _extract_json(content, self.name)


def _extract_json(content: str, name: str) -> dict:
    """Parse a JSON object from the model's text, tolerating ```json fences."""
    if content is None:
        raise LLMError(f"{name} returned empty content.")
    text = content.strip()
    if text.startswith("```"):
        text = text.split("```", 2)[1] if "```" in text[3:] else text.strip("`")
        text = text.removeprefix("json").strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if 0 <= start < end:
            try:
                return json.loads(text[start : end + 1])
            except json.JSONDecodeError:
                pass
        raise LLMError(f"{name} returned non-JSON output: {content[:300]}")
