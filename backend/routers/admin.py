"""Admin tools (/admin): load and fix school events and organizations. Role ADMIN only.

The data team may load through these endpoints or straight into the DB. Both follow the rules of
data/ingest/store.py:
- (source, external_id) is the key, so loading the same item again updates it instead of adding a copy.
- An event an admin hid (HIDDEN) stays hidden when it is loaded again.
- An organization that already exists is not overwritten, so admin edits survive the next load.

Bulk endpoints check every item on its own: one bad item is reported, the rest still load.
"""
import re
from typing import Any, Optional

from fastapi import APIRouter
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import func, select, tuple_
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.orm import Session, joinedload

import models
from auth import admin_dependency
from database import db_dependency
from errors import APIError
from schemas import (
    AdminBulkEventIn,
    AdminBulkIn,
    AdminBulkResult,
    AdminEventIn,
    AdminEventOut,
    AdminEventUpdate,
    AdminOrganizationIn,
    AdminOrganizationOut,
    AdminOrganizationUpdate,
)
from timeutil import to_utc_naive, utc_now

router = APIRouter(prefix="/admin", tags=["admin"])

_bulk_event = TypeAdapter(AdminBulkEventIn)
_bulk_organization = TypeAdapter(AdminOrganizationIn)

# Columns a reload overwrites. status is set separately so that HIDDEN stays HIDDEN.
_EVENT_RELOAD_COLUMNS = (
    "source_url", "title", "description", "category_id", "organization_id", "host_name", "start_at", "end_at",
    "is_all_day", "location_name", "address", "is_online", "online_url", "registration_url", "image_url",
    "is_free", "price_text", "audience_text", "last_synced_at",
)


# --- Shared helpers ---------------------------------------------------------------

def _error_message(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors():
        location = ".".join(str(part) for part in err["loc"])
        parts.append(f"{location}: {err['msg']}" if location else err["msg"])
    return "; ".join(parts)


def _validated_items(items: list[dict], adapter: TypeAdapter) -> tuple[dict, list[dict]]:
    """Check each item. Returns {(source, external_id): (index, item)} and the errors.

    When two items share a key, the later one is used and the earlier one is reported.
    """
    valid: dict[tuple[str, str], tuple[int, Any]] = {}
    errors = []
    for index, raw in enumerate(items):
        try:
            item = adapter.validate_python(raw)
        except ValidationError as exc:
            errors.append({"index": index, "message": _error_message(exc)})
            continue
        key = (item.source, item.external_id)
        if key in valid:
            earlier = valid[key][0]
            errors.append({"index": earlier, "message": f"Same source and external_id as item {index}, which is used."})
        valid[key] = (index, item)
    return valid, errors


def _existing_keys(db: Session, model, keys: list[tuple[str, str]]) -> set[tuple[str, str]]:
    if not keys:
        return set()
    rows = db.execute(select(model.source, model.external_id).where(tuple_(model.source, model.external_id).in_(keys)))
    return {tuple(row) for row in rows}


def _bulk_result(created: int, updated: int, unchanged: int, errors: list[dict]) -> dict:
    return {
        "created": created, "updated": updated, "unchanged": unchanged,
        "failed": len(errors), "errors": sorted(errors, key=lambda error: error["index"]),
    }


# --- Events -----------------------------------------------------------------------

def _category_ids(db: Session) -> dict[str, int]:
    return dict(db.execute(select(models.EventCategory.code, models.EventCategory.id)).all())


def _category_id(db: Session, code: str) -> int:
    category_id = db.scalar(select(models.EventCategory.id).where(models.EventCategory.code == code))
    if category_id is None:
        raise APIError(400, "INVALID_CATEGORY", f"Unknown category: {code}")
    return category_id


def _check_organization(db: Session, organization_id: Optional[int]) -> None:
    if organization_id is not None and db.get(models.Organization, organization_id) is None:
        raise APIError(400, "INVALID_ORGANIZATION", f"No organization with id {organization_id}.")


def _event_values(item: AdminEventIn, category_id: int) -> dict[str, Any]:
    """An input event as events columns: times resolved to naive UTC, category code to id."""
    start_at, end_at = item.utc_times()
    values = item.model_dump(exclude={"category", "start_date", "end_date", "start_at", "end_at"})
    return {**values, "category_id": category_id, "start_at": start_at, "end_at": end_at}


def _admin_event(db: Session, event_id: int) -> models.Event:
    """Any event, hidden ones included."""
    event = db.scalar(
        select(models.Event)
        .options(joinedload(models.Event.category), joinedload(models.Event.organization))
        .where(models.Event.id == event_id)
    )
    if event is None:
        raise APIError(404, "EVENT_NOT_FOUND", "Event not found.")
    return event


@router.post("/events/bulk-upsert", response_model=AdminBulkResult)
def bulk_upsert_events(body: AdminBulkIn, db: db_dependency, admin: admin_dependency):
    """Load up to 500 events. Four queries whatever the batch size."""
    valid, errors = _validated_items(body.items, _bulk_event)
    category_ids = _category_ids(db)
    Organization, Event = models.Organization, models.Event
    organization_ids = {item.organization_id for _, item in valid.values() if item.organization_id is not None}
    known_organizations = (
        set(db.scalars(select(Organization.id).where(Organization.id.in_(organization_ids))))
        if organization_ids else set()
    )

    synced_at = utc_now().replace(microsecond=0)
    rows: dict[tuple[str, str], dict] = {}
    for key, (index, item) in valid.items():
        if item.category not in category_ids:
            errors.append({"index": index, "message": f"category: unknown category {item.category}"})
        elif item.organization_id is not None and item.organization_id not in known_organizations:
            errors.append({"index": index, "message": f"organization_id: no organization with id {item.organization_id}"})
        else:
            rows[key] = {**_event_values(item, category_ids[item.category]), "last_synced_at": synced_at}

    existing = _existing_keys(db, Event, list(rows))
    if rows:
        insert = mysql_insert(Event).values(list(rows.values()))
        db.execute(insert.on_duplicate_key_update({
            **{column: insert.inserted[column] for column in _EVENT_RELOAD_COLUMNS},
            "status": func.IF(Event.status == "HIDDEN", "HIDDEN", insert.inserted.status),
        }))
        db.commit()
    return _bulk_result(created=len(rows) - len(existing), updated=len(existing), unchanged=0, errors=errors)


@router.post("/events", response_model=AdminEventOut, status_code=201)
def create_event(body: AdminEventIn, db: db_dependency, admin: admin_dependency):
    """Add an event by hand. It gets source MANUAL and no external_id."""
    category_id = _category_id(db, body.category)
    _check_organization(db, body.organization_id)
    event = models.Event(source="MANUAL", external_id=None, **_event_values(body, category_id))
    db.add(event)
    db.commit()
    return _admin_event(db, event.id)


@router.patch("/events/{event_id}", response_model=AdminEventOut)
def update_event(event_id: int, body: AdminEventUpdate, db: db_dependency, admin: admin_dependency):
    event = _admin_event(db, event_id)
    changes = body.model_dump(exclude_unset=True)
    if "category" in changes:
        changes["category_id"] = _category_id(db, changes.pop("category"))
    _check_organization(db, changes.get("organization_id"))
    for field in ("start_at", "end_at"):
        if field in changes:
            changes[field] = to_utc_naive(changes[field])
    if changes.get("end_at", event.end_at) < changes.get("start_at", event.start_at):
        raise APIError(400, "INVALID_RANGE", "end_at cannot be before start_at.")

    for field, value in changes.items():
        setattr(event, field, value)
    db.commit()
    return _admin_event(db, event_id)


@router.delete("/events/{event_id}", status_code=204)
def hide_event(event_id: int, db: db_dependency, admin: admin_dependency):
    """Hide the event everywhere (status HIDDEN). Saves are kept; PATCH status ACTIVE shows it again."""
    event = db.get(models.Event, event_id)
    if event is None:
        raise APIError(404, "EVENT_NOT_FOUND", "Event not found.")
    event.status = "HIDDEN"
    db.commit()


# --- Organizations ----------------------------------------------------------------

def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:200].strip("-")
    return slug or "org"


def _slug_choices(item: AdminOrganizationIn) -> tuple[str, str]:
    """The wanted slug, and the fallback when it is taken: the data team's rule (wanted + -external_id)."""
    wanted = item.slug or _slugify(item.name)
    suffix = "-" + "".join(ch for ch in item.external_id.lower() if ch.isalnum())[:30]
    return wanted, wanted[: 200 - len(suffix)] + suffix


@router.post("/organizations/bulk-upsert", response_model=AdminBulkResult)
def bulk_upsert_organizations(body: AdminBulkIn, db: db_dependency, admin: admin_dependency):
    """Add the organizations that are new. Ones that exist are left alone, so admin edits survive."""
    valid, errors = _validated_items(body.items, _bulk_organization)
    Organization = models.Organization
    existing = _existing_keys(db, Organization, list(valid))
    new_items = sorted((entry for key, entry in valid.items() if key not in existing), key=lambda entry: entry[0])

    candidates = {slug for _, item in new_items for slug in _slug_choices(item)}
    taken = set(db.scalars(select(Organization.slug).where(Organization.slug.in_(candidates)))) if candidates else set()
    rows = []
    for index, item in new_items:
        slug = next((choice for choice in _slug_choices(item) if choice not in taken), None)
        if slug is None:
            errors.append({"index": index, "message": f"slug: {_slug_choices(item)[0]} and its fallback are taken"})
            continue
        taken.add(slug)
        rows.append({**item.model_dump(exclude={"slug"}), "slug": slug})

    if rows:
        db.execute(mysql_insert(Organization).values(rows))
        db.commit()
    return _bulk_result(created=len(rows), updated=0, unchanged=len(existing), errors=errors)


@router.patch("/organizations/{org_id}", response_model=AdminOrganizationOut)
def update_organization(org_id: int, body: AdminOrganizationUpdate, db: db_dependency, admin: admin_dependency):
    """Fix or fill in an organization, e.g. its description or logo, which loading leaves empty."""
    Organization = models.Organization
    organization = db.get(Organization, org_id)
    if organization is None:
        raise APIError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.")
    changes = body.model_dump(exclude_unset=True)
    new_slug = changes.get("slug")
    if new_slug is not None and new_slug != organization.slug:
        if db.scalar(select(Organization.id).where(Organization.slug == new_slug)) is not None:
            raise APIError(409, "SLUG_TAKEN", f"Another organization already uses the slug {new_slug}.")
    for field, value in changes.items():
        setattr(organization, field, value)
    db.commit()
    return organization
