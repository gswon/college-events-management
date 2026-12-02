"""Users (/users): my own profile and finding other users.

PUT /users/me/password lives in routers/account.py because it goes through Supabase Auth.
DELETE /users/me (closing the account) is there too, for the same reason.
Fixed paths like /users/me and /users/search must stay above /users/{user_id} (the last route here).
"""
from typing import Annotated, Optional

from fastapi import APIRouter, Query
from sqlalchemy import and_, or_, select, update
from sqlalchemy.orm import Session, joinedload

import models
from auth import user_dependency
from database import db_dependency
from errors import APIError
from pagination import decode_cursor, encode_cursor
from schemas import (
    EventListItem,
    MeOut,
    MeUpdate,
    OrganizationSummary,
    Page,
    SavedEventItem,
    SaveStatus,
    SharingDefaultsOut,
    SharingDefaultsUpdate,
    SharingLevels,
    UserProfileOut,
    UserSearchItem,
)
from timeutil import utc_now

router = APIRouter(tags=["users"])

SEARCH_LIMIT = 20
# One-letter name searches would list almost everyone.
MIN_NAME_QUERY_LENGTH = 2


# --- Me -----------------------------------------------------------------------

@router.get("/users/me", response_model=MeOut)
def get_me(user: user_dependency):
    return user


@router.patch("/users/me", response_model=MeOut)
def update_me(body: MeUpdate, db: db_dependency, user: user_dependency):
    # The display name lives in MySQL. Supabase's copy is only read once, at the first login.
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.commit()
    return user


@router.get("/users/me/following", response_model=list[OrganizationSummary])
def my_following(db: db_dependency, user: user_dependency):
    """Organizations I follow, by name. Not paginated: one person follows only a handful."""
    Organization, Follow = models.Organization, models.OrganizationFollow
    return db.scalars(
        select(Organization)
        .join(Follow, Follow.organization_id == Organization.id)
        .where(Follow.user_id == user.id)
        .order_by(Organization.name, Organization.id)
    ).all()


def _default_levels(user: models.User) -> dict[str, str]:
    return {"class": user.default_share_class, "personal": user.default_share_personal, "event": user.default_share_event}


@router.get("/users/me/sharing-defaults", response_model=SharingLevels)
def get_sharing_defaults(user: user_dependency):
    """The share levels copied to each new friend."""
    return _default_levels(user)


@router.patch("/users/me/sharing-defaults", response_model=SharingDefaultsOut)
def update_sharing_defaults(body: SharingDefaultsUpdate, db: db_dependency, user: user_dependency):
    """Change only the levels sent. Existing friends keep theirs unless apply_to_existing_friends is true."""
    changes = body.model_dump(by_alias=True, exclude_none=True, exclude={"apply_to_existing_friends"})
    for kind, level in changes.items():
        setattr(user, f"default_share_{kind}", level)

    updated = 0
    if body.apply_to_existing_friends and changes:
        # My side of every friendship (what I share with them), in one UPDATE.
        Friendship = models.Friendship
        result = db.execute(
            update(Friendship)
            .where(Friendship.user_id == user.id)
            .values({f"share_{kind}": level for kind, level in changes.items()})
        )
        updated = result.rowcount
    db.commit()
    return {"defaults": _default_levels(user), "updated_friend_count": updated}


@router.get("/users/me/saved-events", response_model=Page[SavedEventItem])
def my_saved_events(
    db: db_dependency,
    user: user_dependency,
    status: Optional[SaveStatus] = None,
    upcoming: Annotated[bool, Query(description="Only events that have not ended yet")] = False,
    cursor: Optional[str] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
):
    """Events I saved, by start time. Cancelled ones stay, so the app can tell me they were cancelled."""
    Event, Save = models.Event, models.EventSave
    stmt = (
        select(Event, Save.status)
        .join(Save, and_(Save.event_id == Event.id, Save.user_id == user.id))
        .options(joinedload(Event.category), joinedload(Event.organization))
        .where(Event.status != "HIDDEN")
    )
    if status is not None:
        stmt = stmt.where(Save.status == status)
    if upcoming:
        stmt = stmt.where(Event.end_at > utc_now())
    if cursor:
        cursor_start, cursor_id = decode_cursor(cursor)
        stmt = stmt.where(or_(Event.start_at > cursor_start, and_(Event.start_at == cursor_start, Event.id > cursor_id)))

    rows = db.execute(stmt.order_by(Event.start_at, Event.id).limit(limit + 1)).all()
    page = rows[:limit]
    last_event = page[-1][0] if page else None
    return {
        "items": [
            {**EventListItem.model_validate(event).model_dump(), "save_status": save_status}
            for event, save_status in page
        ],
        "next_cursor": encode_cursor(last_event.start_at, last_event.id) if len(rows) > limit else None,
    }


# --- Search -------------------------------------------------------------------

def _friend_statuses(db: Session, me_id: int, other_ids: list[int]) -> dict[int, str]:
    """friend_status of each user toward me. Two queries however many users there are."""
    statuses = dict.fromkeys(other_ids, "NONE")
    if not other_ids:
        return statuses

    Request = models.FriendRequest
    pending = db.execute(
        select(Request.from_user_id, Request.to_user_id).where(
            Request.status == "PENDING",
            or_(
                and_(Request.from_user_id == me_id, Request.to_user_id.in_(other_ids)),
                and_(Request.to_user_id == me_id, Request.from_user_id.in_(other_ids)),
            ),
        )
    )
    for from_id, to_id in pending:
        if from_id == me_id:
            statuses[to_id] = "REQUESTED"
        else:
            statuses[from_id] = "RECEIVED"

    Friendship = models.Friendship
    friend_ids = db.scalars(
        select(Friendship.friend_id).where(Friendship.user_id == me_id, Friendship.friend_id.in_(other_ids))
    )
    for friend_id in friend_ids:  # Being friends wins over any leftover request.
        statuses[friend_id] = "FRIENDS"
    return statuses


@router.get("/users/search", response_model=list[UserSearchItem])
def search_users(
    db: db_dependency,
    user: user_dependency,
    q: Annotated[str, Query(min_length=1, max_length=100, description="An exact email, or part of a name")],
):
    query = q.strip()
    User = models.User
    if "@" in query:
        # Exact match only, so nobody can list addresses by searching "@nyu.edu".
        condition = User.email == query.lower()
    elif len(query) < MIN_NAME_QUERY_LENGTH:
        raise APIError(400, "QUERY_TOO_SHORT", f"Search by name needs at least {MIN_NAME_QUERY_LENGTH} characters.")
    else:
        # The column collation ignores case and accents. % and _ are matched literally.
        condition = User.display_name.contains(query, autoescape=True)

    users = db.scalars(
        select(User).where(condition, User.id != user.id).order_by(User.display_name, User.id).limit(SEARCH_LIMIT)
    ).all()
    statuses = _friend_statuses(db, user.id, [found.id for found in users])
    return [
        {
            "id": found.id,
            "display_name": found.display_name,
            "profile_image_url": found.profile_image_url,
            "friend_status": statuses[found.id],
        }
        for found in users
    ]


# --- Someone's profile (keep this route last) ----------------------------------

@router.get("/users/{user_id}", response_model=UserProfileOut)
def get_user(user_id: int, db: db_dependency, user: user_dependency):
    found = db.get(models.User, user_id)
    if found is None:
        raise APIError(404, "USER_NOT_FOUND", "User not found.")
    status = "SELF" if found.id == user.id else _friend_statuses(db, user.id, [found.id])[found.id]
    return {
        "id": found.id,
        "display_name": found.display_name,
        "profile_image_url": found.profile_image_url,
        "friend_status": status,
    }
