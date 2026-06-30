"""CRUD for all library sections (PROJECT_SPEC §2): experiences, projects,
education, skills pool, required skills, and custom sections."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, serialize
from ..database import get_db
from ..schemas import (
    CustomSectionIn, CustomSectionOut, EducationIn, EducationOut,
    ExperienceIn, ExperienceOut, ProjectIn, ProjectOut, ReorderRequest,
    RequiredSkillsUpdate, SkillCategoryIn, SkillCategoryOut,
)

router = APIRouter(prefix="/api", tags=["library"])


def _get_or_404(db: Session, model, item_id: int):
    obj = db.get(model, item_id)
    if obj is None:
        raise HTTPException(404, f"{model.__name__} {item_id} not found")
    return obj


def _next_order(db: Session, model) -> int:
    rows = db.query(model).all()
    return (max((r.sort_order for r in rows), default=-1)) + 1


# ─── EXPERIENCES ───────────────────────────────────────────────────────────────

@router.get("/experiences", response_model=list[ExperienceOut])
def list_experiences(db: Session = Depends(get_db)):
    rows = db.query(models.ExperienceItem).order_by(models.ExperienceItem.sort_order).all()
    return [serialize.experience_dict(r) for r in rows]


@router.post("/experiences", response_model=ExperienceOut, status_code=201)
def create_experience(payload: ExperienceIn, db: Session = Depends(get_db)):
    row = models.ExperienceItem(
        title=payload.title, company=payload.company, start=payload.start,
        end=payload.end, location=payload.location, summary=payload.summary,
        bullets_json=payload.bullets,
        sort_order=payload.sort_order or _next_order(db, models.ExperienceItem),
        enabled=payload.enabled,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize.experience_dict(row)


@router.put("/experiences/{item_id}", response_model=ExperienceOut)
def update_experience(item_id: int, payload: ExperienceIn, db: Session = Depends(get_db)):
    row = _get_or_404(db, models.ExperienceItem, item_id)
    row.title, row.company = payload.title, payload.company
    row.start, row.end, row.location = payload.start, payload.end, payload.location
    row.summary = payload.summary
    row.bullets_json = payload.bullets
    row.sort_order = payload.sort_order
    row.enabled = payload.enabled
    db.commit()
    db.refresh(row)
    return serialize.experience_dict(row)


@router.delete("/experiences/{item_id}", status_code=204)
def delete_experience(item_id: int, db: Session = Depends(get_db)):
    db.delete(_get_or_404(db, models.ExperienceItem, item_id))
    db.commit()


# ─── PROJECTS ──────────────────────────────────────────────────────────────────

@router.get("/projects", response_model=list[ProjectOut])
def list_projects(db: Session = Depends(get_db)):
    rows = db.query(models.ProjectItem).order_by(models.ProjectItem.sort_order).all()
    return [serialize.project_dict(r) for r in rows]


@router.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(payload: ProjectIn, db: Session = Depends(get_db)):
    row = models.ProjectItem(
        title=payload.title, start=payload.start, end=payload.end,
        bullets_json=payload.bullets,
        sort_order=payload.sort_order or _next_order(db, models.ProjectItem),
        enabled=payload.enabled,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize.project_dict(row)


@router.put("/projects/{item_id}", response_model=ProjectOut)
def update_project(item_id: int, payload: ProjectIn, db: Session = Depends(get_db)):
    row = _get_or_404(db, models.ProjectItem, item_id)
    row.title = payload.title
    row.start, row.end = payload.start, payload.end
    row.bullets_json = payload.bullets
    row.sort_order = payload.sort_order
    row.enabled = payload.enabled
    db.commit()
    db.refresh(row)
    return serialize.project_dict(row)


@router.delete("/projects/{item_id}", status_code=204)
def delete_project(item_id: int, db: Session = Depends(get_db)):
    db.delete(_get_or_404(db, models.ProjectItem, item_id))
    db.commit()


# ─── EDUCATION ─────────────────────────────────────────────────────────────────

@router.get("/education", response_model=list[EducationOut])
def list_education(db: Session = Depends(get_db)):
    rows = db.query(models.EducationItem).order_by(models.EducationItem.sort_order).all()
    return [serialize.education_dict(r) for r in rows]


@router.post("/education", response_model=EducationOut, status_code=201)
def create_education(payload: EducationIn, db: Session = Depends(get_db)):
    row = models.EducationItem(
        degree=payload.degree, institution=payload.institution,
        location=payload.location, grade=payload.grade, note=payload.note,
        sort_order=payload.sort_order or _next_order(db, models.EducationItem),
        enabled=payload.enabled,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize.education_dict(row)


@router.put("/education/{item_id}", response_model=EducationOut)
def update_education(item_id: int, payload: EducationIn, db: Session = Depends(get_db)):
    row = _get_or_404(db, models.EducationItem, item_id)
    row.degree, row.institution = payload.degree, payload.institution
    row.location, row.grade, row.note = payload.location, payload.grade, payload.note
    row.sort_order = payload.sort_order
    row.enabled = payload.enabled
    db.commit()
    db.refresh(row)
    return serialize.education_dict(row)


@router.delete("/education/{item_id}", status_code=204)
def delete_education(item_id: int, db: Session = Depends(get_db)):
    db.delete(_get_or_404(db, models.EducationItem, item_id))
    db.commit()


# ─── SKILLS POOL ───────────────────────────────────────────────────────────────

@router.get("/skill-categories", response_model=list[SkillCategoryOut])
def list_skill_categories(db: Session = Depends(get_db)):
    rows = db.query(models.SkillCategory).order_by(models.SkillCategory.sort_order).all()
    return [serialize.skill_category_dict(r) for r in rows]


@router.post("/skill-categories", response_model=SkillCategoryOut, status_code=201)
def create_skill_category(payload: SkillCategoryIn, db: Session = Depends(get_db)):
    row = models.SkillCategory(
        name=payload.name, skills_json=payload.skills,
        sort_order=payload.sort_order or _next_order(db, models.SkillCategory),
        enabled=payload.enabled,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize.skill_category_dict(row)


@router.put("/skill-categories/{item_id}", response_model=SkillCategoryOut)
def update_skill_category(item_id: int, payload: SkillCategoryIn, db: Session = Depends(get_db)):
    row = _get_or_404(db, models.SkillCategory, item_id)
    row.name = payload.name
    row.skills_json = payload.skills
    row.sort_order = payload.sort_order
    row.enabled = payload.enabled
    db.commit()
    db.refresh(row)
    return serialize.skill_category_dict(row)


@router.delete("/skill-categories/{item_id}", status_code=204)
def delete_skill_category(item_id: int, db: Session = Depends(get_db)):
    db.delete(_get_or_404(db, models.SkillCategory, item_id))
    db.commit()


# ─── REQUIRED SKILLS (replace-list semantics) ──────────────────────────────────

@router.get("/required-skills", response_model=list[str])
def list_required_skills(db: Session = Depends(get_db)):
    return [r.skill for r in db.query(models.RequiredSkill).all()]


@router.put("/required-skills", response_model=list[str])
def set_required_skills(payload: RequiredSkillsUpdate, db: Session = Depends(get_db)):
    db.query(models.RequiredSkill).delete()
    for skill in payload.skills:
        if skill.strip():
            db.add(models.RequiredSkill(skill=skill.strip()))
    db.commit()
    return [r.skill for r in db.query(models.RequiredSkill).all()]


# ─── CUSTOM SECTIONS ───────────────────────────────────────────────────────────

@router.get("/custom-sections", response_model=list[CustomSectionOut])
def list_custom_sections(db: Session = Depends(get_db)):
    rows = db.query(models.CustomSection).order_by(models.CustomSection.sort_order).all()
    return [serialize.custom_section_dict(r) for r in rows]


@router.post("/custom-sections", response_model=CustomSectionOut, status_code=201)
def create_custom_section(payload: CustomSectionIn, db: Session = Depends(get_db)):
    row = models.CustomSection(
        title=payload.title,
        entries_json=[e.model_dump() for e in payload.entries],
        selectable=payload.selectable, enabled=payload.enabled,
        sort_order=payload.sort_order or _next_order(db, models.CustomSection),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize.custom_section_dict(row)


@router.put("/custom-sections/{item_id}", response_model=CustomSectionOut)
def update_custom_section(item_id: int, payload: CustomSectionIn, db: Session = Depends(get_db)):
    row = _get_or_404(db, models.CustomSection, item_id)
    row.title = payload.title
    row.entries_json = [e.model_dump() for e in payload.entries]
    row.selectable = payload.selectable
    row.enabled = payload.enabled
    row.sort_order = payload.sort_order
    db.commit()
    db.refresh(row)
    return serialize.custom_section_dict(row)


@router.delete("/custom-sections/{item_id}", status_code=204)
def delete_custom_section(item_id: int, db: Session = Depends(get_db)):
    db.delete(_get_or_404(db, models.CustomSection, item_id))
    db.commit()


# ─── REORDER (shared) ──────────────────────────────────────────────────────────

_REORDER_MODELS = {
    "experiences": models.ExperienceItem,
    "projects": models.ProjectItem,
    "education": models.EducationItem,
    "skill-categories": models.SkillCategory,
    "custom-sections": models.CustomSection,
}


@router.post("/{resource}/reorder", status_code=204)
def reorder(resource: str, payload: ReorderRequest, db: Session = Depends(get_db)):
    model = _REORDER_MODELS.get(resource)
    if model is None:
        raise HTTPException(404, f"Unknown reorderable resource '{resource}'")
    for order, item_id in enumerate(payload.ordered_ids):
        row = db.get(model, item_id)
        if row is not None:
            row.sort_order = order
    db.commit()
