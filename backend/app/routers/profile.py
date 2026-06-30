"""Profile, contact, and summary endpoints (singletons, id=1)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import models, serialize
from ..database import get_db
from ..schemas import ContactModel, ProfileOut, ProfileUpdate, SummaryModel
from ..seed import default_prompt

router = APIRouter(prefix="/api", tags=["profile"])


# ─── DEFAULTS ─────────────────────────────────────────────────────────────────

@router.get("/profile/default-prompt")
def get_default_prompt():
    """The built-in starter tailoring instructions, used by 'Reset to defaults'."""
    return {"prompt_text": default_prompt()}


def _get_or_create(db: Session, model, **defaults):
    obj = db.get(model, 1)
    if obj is None:
        obj = model(id=1, **defaults)
        db.add(obj)
        db.commit()
        db.refresh(obj)
    return obj


# ─── PROFILE ──────────────────────────────────────────────────────────────────

@router.get("/profile", response_model=ProfileOut)
def get_profile(db: Session = Depends(get_db)):
    p = _get_or_create(db, models.Profile, name="", prompt_text="", settings_json={})
    return ProfileOut(
        name=p.name, prompt_text=p.prompt_text,
        settings=p.settings_json or {}, onboarded=p.onboarded,
    )


@router.put("/profile", response_model=ProfileOut)
def update_profile(payload: ProfileUpdate, db: Session = Depends(get_db)):
    p = _get_or_create(db, models.Profile, name="", prompt_text="", settings_json={})
    if payload.name is not None:
        p.name = payload.name
    if payload.prompt_text is not None:
        p.prompt_text = payload.prompt_text
    if payload.settings is not None:
        p.settings_json = payload.settings
    if payload.onboarded is not None:
        p.onboarded = payload.onboarded
    db.commit()
    db.refresh(p)
    return ProfileOut(
        name=p.name, prompt_text=p.prompt_text,
        settings=p.settings_json or {}, onboarded=p.onboarded,
    )


# ─── CONTACT ──────────────────────────────────────────────────────────────────

@router.get("/contact", response_model=ContactModel)
def get_contact(db: Session = Depends(get_db)):
    c = _get_or_create(db, models.ContactInfo)
    return ContactModel(**serialize.contact_dict(c))


@router.put("/contact", response_model=ContactModel)
def update_contact(payload: ContactModel, db: Session = Depends(get_db)):
    c = _get_or_create(db, models.ContactInfo)
    c.name = payload.name
    c.title = payload.title
    c.location = payload.location
    c.email = payload.email
    c.phone = payload.phone
    c.links_json = [link.model_dump() for link in payload.links]
    db.commit()
    db.refresh(c)
    return ContactModel(**serialize.contact_dict(c))


# ─── SUMMARY ──────────────────────────────────────────────────────────────────

@router.get("/summary", response_model=SummaryModel)
def get_summary(db: Session = Depends(get_db)):
    s = _get_or_create(db, models.SummaryParagraph)
    return SummaryModel(**serialize.summary_dict(s))


@router.put("/summary", response_model=SummaryModel)
def update_summary(payload: SummaryModel, db: Session = Depends(get_db)):
    s = _get_or_create(db, models.SummaryParagraph)
    s.body = payload.body
    s.role_opener = payload.role_opener
    db.commit()
    db.refresh(s)
    return SummaryModel(**serialize.summary_dict(s))
