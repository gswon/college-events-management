import uuid
from datetime import datetime

import pytest
from sqlalchemy import select

import models
from tests.conftest import TEST_SOURCE, as_user, assert_error, at, make_event, make_org, make_save, make_user

ADMIN = "/api/v1/admin"


@pytest.fixture
def admin(db):
    return make_user(db, role="ADMIN")


def ext() -> str:
    return "pytest-" + uuid.uuid4().hex[:12]


def event_item(**fields) -> dict:
    item = {
        "source": TEST_SOURCE, "external_id": ext(), "title": "Loaded Event", "category": "CAREER",
        "start_at": "2099-01-10T18:00:00Z",
    }
    item.update(fields)
    return item


def find_event(db, external_id) -> models.Event:
    db.expire_all()
    return db.scalar(select(models.Event).where(
        models.Event.source == TEST_SOURCE, models.Event.external_id == external_id
    ))


# --- Who may call it ------------------------------------------------------------------

@pytest.mark.parametrize("method, path", [
    ("POST", "/events/bulk-upsert"), ("POST", "/events"), ("PATCH", "/events/1"), ("DELETE", "/events/1"),
    ("POST", "/organizations/bulk-upsert"), ("PATCH", "/organizations/1"),
])
def test_admin_only(client, db, method, path):
    user = make_user(db)  # role USER
    assert_error(client.request(method, ADMIN + path, headers=as_user(user), json={}), 403, "FORBIDDEN")
    assert_error(client.request(method, ADMIN + path, json={}), 401, "AUTH_REQUIRED")


# --- Bulk events --------------------------------------------------------------------------

def test_bulk_events_create_update_and_report_failures(client, db, admin):
    org = make_org(db)
    existing = make_event(db, at(10, 9), at(10, 10), title="Old Title")
    items = [
        event_item(external_id=existing.external_id, title="New Title"),        # 0: update
        event_item(organization_id=org.id, end_at="2099-01-10T20:30:00Z"),     # 1: create
        event_item(category="NOPE"),                                            # 2: unknown category
        event_item(start_at=None),                                              # 3: no start
        event_item(organization_id=999999999),                                  # 4: unknown organization
        event_item(source="MANUAL"),                                            # 5: reserved source
    ]
    response = client.post(f"{ADMIN}/events/bulk-upsert", headers=as_user(admin), json={"items": items})
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["created"], body["updated"], body["unchanged"], body["failed"]) == (1, 1, 0, 4)
    assert [e["index"] for e in body["errors"]] == [2, 3, 4, 5]
    assert "category" in body["errors"][0]["message"]

    assert find_event(db, existing.external_id).title == "New Title"
    created = find_event(db, items[1]["external_id"])
    assert (created.organization_id, created.end_at, created.last_synced_at is not None) == (
        org.id, datetime(2099, 1, 10, 20, 30), True,
    )


def test_bulk_events_end_defaults_to_one_hour_and_all_day_uses_new_york_dates(client, db, admin):
    timed = event_item()
    all_day = event_item(start_at=None, is_all_day=True, start_date="2099-11-03", end_date="2099-11-04")
    client.post(f"{ADMIN}/events/bulk-upsert", headers=as_user(admin), json={"items": [timed, all_day]})
    assert find_event(db, timed["external_id"]).end_at == datetime(2099, 1, 10, 19, 0)
    day = find_event(db, all_day["external_id"])
    # New York midnight is 05:00 UTC in November (EST); end_date is included.
    assert (day.start_at, day.end_at, day.is_all_day) == (datetime(2099, 11, 3, 5), datetime(2099, 11, 5, 5), True)


def test_bulk_events_keep_hidden_events_hidden(client, db, admin):
    hidden = make_event(db, at(10, 9), at(10, 10), status="HIDDEN")
    item = event_item(external_id=hidden.external_id, title="Reloaded", status="ACTIVE")
    client.post(f"{ADMIN}/events/bulk-upsert", headers=as_user(admin), json={"items": [item]})
    reloaded = find_event(db, hidden.external_id)
    assert (reloaded.title, reloaded.status) == ("Reloaded", "HIDDEN")


def test_bulk_events_same_key_twice_uses_the_later_item(client, db, admin):
    key = ext()
    items = [event_item(external_id=key, title="First"), event_item(external_id=key, title="Second")]
    body = client.post(f"{ADMIN}/events/bulk-upsert", headers=as_user(admin), json={"items": items}).json()
    assert (body["created"], body["failed"], body["errors"][0]["index"]) == (1, 1, 0)
    assert find_event(db, key).title == "Second"


def test_bulk_events_limits(client, db, admin):
    headers = as_user(admin)
    assert_error(client.post(f"{ADMIN}/events/bulk-upsert", headers=headers, json={"items": []}), 422, "VALIDATION_ERROR")
    too_many = [event_item() for _ in range(501)]
    assert_error(client.post(f"{ADMIN}/events/bulk-upsert", headers=headers, json={"items": too_many}),
                 422, "VALIDATION_ERROR")


# --- One event -------------------------------------------------------------------------

def test_create_manual_event(client, db, admin):
    response = client.post(f"{ADMIN}/events", headers=as_user(admin), json={
        "title": "  Town Hall ", "category": "OTHER", "start_at": "2099-01-10T09:00:00-05:00",
    })
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["title"], body["source"], body["external_id"], body["status"]) == ("Town Hall", "MANUAL", None, "ACTIVE")
    assert (body["start_at"], body["end_at"]) == ("2099-01-10T14:00:00Z", "2099-01-10T15:00:00Z")


def test_create_event_errors(client, db, admin):
    headers = as_user(admin)
    base = {"title": "X", "category": "OTHER", "start_at": "2099-01-10T09:00:00Z"}
    assert_error(client.post(f"{ADMIN}/events", headers=headers, json={**base, "category": "NOPE"}), 400, "INVALID_CATEGORY")
    assert_error(client.post(f"{ADMIN}/events", headers=headers, json={**base, "organization_id": 999999999}),
                 400, "INVALID_ORGANIZATION")
    assert_error(client.post(f"{ADMIN}/events", headers=headers, json={**base, "end_at": "2099-01-10T08:00:00Z"}),
                 422, "VALIDATION_ERROR")


def test_update_event(client, db, admin):
    event = make_event(db, at(10, 9), at(10, 10), title="Before")
    response = client.patch(f"{ADMIN}/events/{event.id}", headers=as_user(admin), json={
        "title": "After", "category": "SPORTS", "end_at": "2099-01-10T11:00:00Z", "description": "Now with details",
    })
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["title"], body["category"]["code"], body["end_at"], body["description"]) == (
        "After", "SPORTS", "2099-01-10T11:00:00Z", "Now with details",
    )


def test_update_event_errors(client, db, admin):
    headers = as_user(admin)
    event = make_event(db, at(10, 9), at(10, 10))
    assert_error(client.patch(f"{ADMIN}/events/{event.id}", headers=headers, json={"end_at": "2099-01-10T08:00:00Z"}),
                 400, "INVALID_RANGE")
    assert_error(client.patch(f"{ADMIN}/events/{event.id}", headers=headers, json={"title": None}),
                 422, "VALIDATION_ERROR")
    assert_error(client.patch(f"{ADMIN}/events/999999999", headers=headers, json={"title": "X"}), 404, "EVENT_NOT_FOUND")


def test_hide_and_show_again(client, db, admin):
    fan, event = make_user(db), make_event(db, at(10, 9), at(10, 10))
    make_save(db, fan, event)
    headers = as_user(admin)

    assert client.delete(f"{ADMIN}/events/{event.id}", headers=headers).status_code == 204
    assert_error(client.get(f"/api/v1/events/{event.id}"), 404, "EVENT_NOT_FOUND")
    db.expire_all()
    assert db.get(models.EventSave, (fan.id, event.id)) is not None  # the save is kept

    shown = client.patch(f"{ADMIN}/events/{event.id}", headers=headers, json={"status": "ACTIVE"})
    assert shown.json()["status"] == "ACTIVE"
    assert client.get(f"/api/v1/events/{event.id}").status_code == 200
    assert_error(client.delete(f"{ADMIN}/events/999999999", headers=headers), 404, "EVENT_NOT_FOUND")


# --- Organizations -------------------------------------------------------------------

def org_item(**fields) -> dict:
    item = {"source": TEST_SOURCE, "external_id": ext(), "name": "Loaded Club"}
    item.update(fields)
    return item


def find_org(db, external_id) -> models.Organization:
    db.expire_all()
    return db.scalar(select(models.Organization).where(
        models.Organization.source == TEST_SOURCE, models.Organization.external_id == external_id
    ))


def test_bulk_organizations_create_new_and_leave_existing(client, db, admin):
    existing = make_org(db, name="Admin Edited Name")
    tag = uuid.uuid4().hex[:8]
    items = [
        org_item(external_id=existing.external_id, name="Loader Name"),     # 0: exists, left alone
        org_item(name=f"Chess & Go Club {tag}", website_url="https://example.com"),  # 1: new, slug from name
        org_item(name=""),                                                  # 2: invalid
    ]
    response = client.post(f"{ADMIN}/organizations/bulk-upsert", headers=as_user(admin), json={"items": items})
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["created"], body["updated"], body["unchanged"], body["failed"]) == (1, 0, 1, 1)
    assert find_org(db, existing.external_id).name == "Admin Edited Name"
    created = find_org(db, items[1]["external_id"])
    assert (created.slug, created.website_url) == (f"chess-go-club-{tag}", "https://example.com")


def test_bulk_organizations_taken_slug_gets_external_id_suffix(client, db, admin):
    taken = make_org(db)
    item = org_item(slug=taken.slug, external_id="ABC-123")
    client.post(f"{ADMIN}/organizations/bulk-upsert", headers=as_user(admin), json={"items": [item]})
    assert find_org(db, "ABC-123").slug == f"{taken.slug}-abc123"


def test_update_organization(client, db, admin):
    org = make_org(db)
    new_slug = f"renamed-{uuid.uuid4().hex[:8]}"
    response = client.patch(f"{ADMIN}/organizations/{org.id}", headers=as_user(admin), json={
        "description": "We play chess.", "logo_url": "https://example.com/logo.png", "slug": new_slug,
    })
    assert response.status_code == 200, response.text
    assert response.json()["description"] == "We play chess."
    assert response.json()["slug"] == new_slug


def test_update_organization_errors(client, db, admin):
    headers = as_user(admin)
    org, other = make_org(db), make_org(db)
    assert_error(client.patch(f"{ADMIN}/organizations/{org.id}", headers=headers, json={"slug": other.slug}),
                 409, "SLUG_TAKEN")
    assert_error(client.patch(f"{ADMIN}/organizations/{org.id}", headers=headers, json={"slug": "Not A Slug"}),
                 422, "VALIDATION_ERROR")
    assert_error(client.patch(f"{ADMIN}/organizations/999999999", headers=headers, json={"name": "X"}),
                 404, "ORGANIZATION_NOT_FOUND")
