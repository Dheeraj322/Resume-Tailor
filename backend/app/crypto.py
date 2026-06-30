"""At-rest encryption for secrets stored in the database (e.g. LLM API keys).

Keys entered from the Settings UI land in the ``llm_settings`` table. To keep them
from leaking if the database file is shared or pushed by mistake, we encrypt them
with Fernet (AES-128-CBC + HMAC) before storing.

The encryption key is resolved in priority order:
1. The ``APP_SECRET_KEY`` environment variable (any non-empty string works — it's
   hashed to a 32-byte Fernet key). Use this for stable / shared deployments.
2. Otherwise a per-install secret auto-generated and persisted to ``data/.secret_key``
   (git-ignored), so encryption "just works" locally with zero manual setup.

Either way the secret lives outside the database, so the DB is useless on its own.

Backward/forward compatible:
- Stored ciphertext is tagged with a version prefix, so plaintext values written
  before encryption was enabled are still read correctly.
"""

from __future__ import annotations

import base64
import hashlib
import logging
import os
import secrets
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

from .config import DATA_DIR

logger = logging.getLogger(__name__)

# Marks a stored value as Fernet ciphertext produced by this module.
_PREFIX = "enc::v1::"

# Per-install fallback secret, persisted under the (git-ignored) data dir.
_LOCAL_SECRET_FILE = DATA_DIR / ".secret_key"


def secret_source() -> str | None:
    """Where the active secret comes from: 'env', 'local-file', or None if no
    secret could be resolved (e.g. data/ is not writable)."""
    if os.environ.get("APP_SECRET_KEY", "").strip():
        return "env"
    if _resolve_secret() is not None:
        return "local-file"
    return None


def _resolve_secret() -> str | None:
    """Resolve the master secret: explicit env var first, else a per-install key
    persisted under data/. Returns None only if no key exists and one cannot be
    created (data/ unwritable)."""
    secret = os.environ.get("APP_SECRET_KEY", "").strip()
    if secret:
        return secret
    try:
        if _LOCAL_SECRET_FILE.exists():
            existing = _LOCAL_SECRET_FILE.read_text(encoding="utf-8").strip()
            if existing:
                return existing
        generated = secrets.token_urlsafe(32)
        _LOCAL_SECRET_FILE.write_text(generated + "\n", encoding="utf-8")
        try:
            _LOCAL_SECRET_FILE.chmod(0o600)  # owner-only; best-effort
        except OSError:
            pass
        logger.info(
            "No APP_SECRET_KEY set — generated a local one at %s to encrypt stored "
            "API keys. Set APP_SECRET_KEY in your environment / .env for a stable, "
            "portable secret.", _LOCAL_SECRET_FILE,
        )
        return generated
    except OSError as exc:
        logger.warning("Could not create a local secret key (%s); secrets will be "
                       "stored UNENCRYPTED.", exc)
        return None


def _fernet() -> Fernet | None:
    """Build a Fernet from the resolved secret, or None if none is available."""
    secret = _resolve_secret()
    if not secret:
        return None
    # Derive a valid 32-byte urlsafe-base64 Fernet key from any passphrase.
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())
    return Fernet(key)


def encryption_enabled() -> bool:
    """True when a secret is available and secrets will be encrypted at rest."""
    return _fernet() is not None


def encrypt(plaintext: str | None) -> str | None:
    """Encrypt a secret for storage. Returns the value unchanged if empty or if
    no APP_SECRET_KEY is configured (plaintext fallback)."""
    if not plaintext:
        return plaintext
    f = _fernet()
    if f is None:
        return plaintext  # no key configured -> store as-is
    return _PREFIX + f.encrypt(plaintext.encode()).decode()


def decrypt(stored: str | None) -> str | None:
    """Decrypt a stored secret. Plaintext (legacy) values pass through unchanged.
    Returns None if a ciphertext can't be decrypted (missing/wrong key)."""
    if not stored or not stored.startswith(_PREFIX):
        return stored  # empty or legacy plaintext
    f = _fernet()
    if f is None:
        logger.warning(
            "An encrypted API key is stored, but APP_SECRET_KEY is not set — "
            "cannot decrypt it. Set APP_SECRET_KEY to the value used when saving."
        )
        return None
    try:
        return f.decrypt(stored[len(_PREFIX):].encode()).decode()
    except InvalidToken:
        logger.warning(
            "Failed to decrypt a stored API key (wrong APP_SECRET_KEY?). "
            "Re-enter the key in Settings, or restore the original APP_SECRET_KEY."
        )
        return None
