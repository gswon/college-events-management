from datetime import datetime

from sqlalchemy import event as sa_event

from database import engine
from tests.conftest import as_user, assert_error, at, befriend, make_event, make_save, make_user

ACTIVITY = "/api/v1/events/friends-activity"


def friends_url(event) -> str:
    event_id = event if isinstance(event, int) else event.id
    return f"/api/v1/events/{event_id}/friends"


# --- GET /events/{event_id}/friends ------------------------------------------------

def test_event_friends_going_first_then_by_name(client, db):
    me, event = make_user(db), make_event(db, at(10, 18), at(10, 20))
    bea, ann, cal = (make_user(db, name=n) for n in ("Bea", "Ann", "Cal"))
    for friend, status in ((bea, "GOING"), (ann, "INTERESTED"), (cal, "GOING")):
        befriend(db, friend, me)
        make_save(db, friend, event, status)

    response = client.get(friends_url(event), headers=as_user(me))
    assert response.status_code == 200, response.text
    assert [(f["user"]["display_name"], f["status"]) for f in response.json()] == [
        ("Bea", "GOING"), ("Cal", "GOING"), ("Ann", "INTERESTED"),
    ]
    assert response.json()[0]["user"] == {"id": bea.id, "display_name": "Bea", "profile_image_url": None}


def test_event_friends_shows_only_friends_sharing_details(client, db):
    me, event = make_user(db), make_event(db, at(10, 18), at(10, 20))
    shown = make_user(db, name="Shown")
    busy, hidden, stranger = make_user(db), make_user(db), make_user(db)
    befriend(db, shown, me)
    befriend(db, busy, me, share_event="BUSY")
    befriend(db, hidden, me, share_event="HIDDEN")
    for user in (shown, busy, hidden, stranger, me):
        make_save(db, user, event)

    assert [f["user"]["id"] for f in client.get(friends_url(event), headers=as_user(me)).json()] == [shown.id]


def test_event_friends_errors(client, db):
    me = make_user(db)
    hidden = make_event(db, at(10, 18), at(10, 20), status="HIDDEN")
    assert_error(client.get(friends_url(hidden), headers=as_user(me)), 404, "EVENT_NOT_FOUND")
    assert_error(client.get(friends_url(999999999), headers=as_user(me)), 404, "EVENT_NOT_FOUND")
    assert_error(client.get(friends_url(hidden)), 401, "AUTH_REQUIRED")


# --- GET /events/friends-activity ----------------------------------------------------

def activity(client, me, **params):
    response = client.get(ACTIVITY, headers=as_user(me), params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_activity_orders_by_friend_count_then_start(client, db):
    me = make_user(db)
    friends = [make_user(db, name=f"F{i}") for i in range(3)]
    for friend in friends:
        befriend(db, friend, me)
    one_early = make_event(db, at(10, 9), at(10, 10))
    one_late = make_event(db, at(10, 15), at(10, 16))
    three = make_event(db, at(11, 9), at(11, 10))
    make_save(db, friends[0], one_late)
    make_save(db, friends[1], one_early, "INTERESTED")  # INTERESTED counts too
    for friend in friends:
        make_save(db, friend, three)

    items = activity(client, me)
    assert [(i["id"], i["friend_count"]) for i in items] == [(three.id, 3), (one_early.id, 1), (one_late.id, 1)]
    assert items[0]["title"] == three.title and items[0]["category"]["code"] == "OTHER"  # full list item


def test_activity_skips_past_cancelled_and_non_detail_friends(client, db):
    me, friend, busy = make_user(db), make_user(db), make_user(db)
    befriend(db, friend, me)
    befriend(db, busy, me, share_event="BUSY")
    past = make_event(db, datetime(2000, 1, 1, 9), datetime(2000, 1, 1, 10))
    cancelled = make_event(db, at(10, 9), at(10, 10), status="CANCELLED")
    only_busy_friend = make_event(db, at(10, 11), at(10, 12))
    shown = make_event(db, at(10, 13), at(10, 14))
    for event in (past, cancelled, shown):
        make_save(db, friend, event)
    make_save(db, busy, only_busy_friend)
    make_save(db, me, only_busy_friend)  # my own save does not count

    assert [i["id"] for i in activity(client, me)] == [shown.id]


def test_activity_previews_three_friends_by_name(client, db):
    me, event = make_user(db), make_event(db, at(10, 9), at(10, 10))
    for name in ("Dana", "Alex", "Casey", "Blake"):
        friend = make_user(db, name=name)
        befriend(db, friend, me)
        make_save(db, friend, event)

    item = activity(client, me)[0]
    assert item["friend_count"] == 4
    assert [f["display_name"] for f in item["friends"]] == ["Alex", "Blake", "Casey"]


def test_activity_limit_and_empty(client, db):
    me, friend = make_user(db), make_user(db)
    assert activity(client, me) == []
    befriend(db, friend, me)
    for day in range(10, 15):
        make_save(db, friend, make_event(db, at(day, 9), at(day, 10)))
    assert len(activity(client, me, limit=3)) == 3
    assert_error(client.get(ACTIVITY, headers=as_user(me), params={"limit": 51}), 422, "VALIDATION_ERROR")
    assert_error(client.get(ACTIVITY), 401, "AUTH_REQUIRED")


def test_activity_query_count_does_not_grow_with_results(client, db):
    me = make_user(db)
    friends = [make_user(db) for _ in range(4)]
    for friend in friends:
        befriend(db, friend, me)
    for day in range(10, 18):
        event = make_event(db, at(day, 9), at(day, 10))
        for friend in friends:
            make_save(db, friend, event)

    statements = []
    def record(conn, cursor, statement, *args):
        if statement.lstrip().upper().startswith("SELECT"):
            statements.append(statement)
    sa_event.listen(engine, "before_cursor_execute", record)
    try:
        assert len(activity(client, me)) == 8
    finally:
        sa_event.remove(engine, "before_cursor_execute", record)
    assert len(statements) <= 3, statements  # counts + events + previews
