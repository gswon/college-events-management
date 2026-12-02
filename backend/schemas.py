import string
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Annotated, Generic, Literal, Optional, TypeVar, Union

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    StringConstraints,
    model_validator,
)

from models import SHARE_LEVELS
from timeutil import to_utc_naive


def _to_utc_z(value: datetime) -> str:
    # DB values are naive UTC. An aware value is converted to UTC too, then written with 'Z'.
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


UTCDateTime = Annotated[datetime, PlainSerializer(_to_utc_z, return_type=str)]

T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    next_cursor: Optional[str]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class CategoryOut(ORMModel):
    code: str
    name: str
    color: Optional[str]


class OrganizationBrief(ORMModel):
    id: int
    name: str


class OrganizationSummary(OrganizationBrief):
    slug: str
    logo_url: Optional[str]


class OrganizationListItem(OrganizationSummary):
    is_following: bool  # false for anonymous requests


class OrganizationDetail(OrganizationSummary):
    description: Optional[str]
    website_url: Optional[str]
    instagram_handle: Optional[str]
    follower_count: int = 0
    is_following: bool = False  # false for anonymous requests


class OrganizationFollowOut(BaseModel):
    organization_id: int
    is_following: bool


class EventListItem(ORMModel):
    id: int
    title: str
    start_at: UTCDateTime
    end_at: UTCDateTime
    is_all_day: bool
    location_name: Optional[str]
    is_online: bool
    category: CategoryOut
    organization: Optional[OrganizationBrief]
    host_name: Optional[str]
    image_url: Optional[str]
    is_free: Optional[bool]
    status: Literal["ACTIVE", "CANCELLED"]


class UserBrief(ORMModel):
    id: int
    display_name: str
    profile_image_url: Optional[str]


# INTERESTED or GOING. Saving an event puts it on the user's calendar.
SaveStatus = Literal["INTERESTED", "GOING"]


class EventSaveIn(BaseModel):
    status: SaveStatus


class EventSaveOut(BaseModel):
    event_id: int
    status: SaveStatus


class EventFriendOut(BaseModel):
    """A friend who saved the event (only friends who share events with me at DETAILS)."""

    user: UserBrief
    status: SaveStatus


class SavedEventItem(EventListItem):
    save_status: SaveStatus


class FriendActivityItem(EventListItem):
    """An upcoming event my friends saved, with how many of them saved it."""

    friend_count: int = 0
    friends: list[UserBrief] = []  # up to 3, by name


class EventDetail(EventListItem):
    organization: Optional[OrganizationSummary]
    description: Optional[str]
    source_url: Optional[str]
    address: Optional[str]
    online_url: Optional[str]
    registration_url: Optional[str]
    price_text: Optional[str]
    audience_text: Optional[str]
    # Filled in only for a logged-in viewer; anonymous requests get null / 0 / [].
    my_save_status: Optional[SaveStatus] = None
    # Friends who are GOING and share events with me at DETAILS. Friends sharing BUSY are not counted.
    friends_going_count: int = 0
    friends_going: list[UserBrief] = []  # up to 3, by name


# How a user relates to me. REQUESTED = I sent a pending request, RECEIVED = they sent one to me.
FriendStatus = Literal["NONE", "REQUESTED", "RECEIVED", "FRIENDS"]


# GET /users/{user_id} can also be about me.
ProfileFriendStatus = Literal["SELF", FriendStatus]


class UserSearchItem(UserBrief):
    """A search result. Never includes the email, so a name search cannot collect addresses."""

    friend_status: FriendStatus


class UserProfileOut(UserBrief):
    """Someone's public profile. No email, for the same reason as search."""

    friend_status: ProfileFriendStatus


# --- My entries (/entries) -----------------------------------------------

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
Location = Annotated[str, StringConstraints(max_length=255)]
HexColor = Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$")]
VisibilityOverride = Literal["HIDDEN", "BUSY"]


class EntryCreate(BaseModel):
    title: Title
    description: Optional[str] = None
    location: Optional[Location] = None
    start_at: AwareDatetime
    end_at: AwareDatetime
    is_all_day: bool = False
    color: Optional[HexColor] = None
    visibility_override: Optional[VisibilityOverride] = None


class EntryUpdate(BaseModel):
    """Only the fields sent are changed. null is allowed only for fields that can be empty."""

    title: Optional[Title] = None
    description: Optional[str] = None
    location: Optional[Location] = None
    start_at: Optional[AwareDatetime] = None
    end_at: Optional[AwareDatetime] = None
    is_all_day: Optional[bool] = None
    color: Optional[HexColor] = None
    visibility_override: Optional[VisibilityOverride] = None

    @model_validator(mode="after")
    def _reject_null_required(self):
        nulls = [f for f in ("title", "start_at", "end_at", "is_all_day")
                 if f in self.model_fields_set and getattr(self, f) is None]
        if nulls:
            raise ValueError(f"Cannot be null: {', '.join(nulls)}")
        return self


class EntryOut(ORMModel):
    id: int
    kind: Literal["CLASS", "PERSONAL"]
    title: str
    description: Optional[str]
    location: Optional[str]
    start_at: UTCDateTime
    end_at: UTCDateTime
    is_all_day: bool
    color: Optional[str]
    course_code: Optional[str]
    visibility_override: Optional[VisibilityOverride]


# --- Calendar items (the app picks colors and icons from type alone) --------

class EntryItem(BaseModel):
    type: Literal["CLASS", "PERSONAL"]
    id: int
    title: str
    start_at: UTCDateTime
    end_at: UTCDateTime
    is_all_day: bool
    location: Optional[str]


class EventItem(BaseModel):
    type: Literal["EVENT"] = "EVENT"
    id: int
    title: str
    start_at: UTCDateTime
    end_at: UTCDateTime
    is_all_day: bool
    location: Optional[str]
    category: str
    save_status: SaveStatus
    is_cancelled: bool


class BusyItem(BaseModel):
    """An item a friend shares as BUSY: only the time, no title, place or id."""

    type: Literal["BUSY"] = "BUSY"
    start_at: UTCDateTime
    end_at: UTCDateTime


CalendarItem = Annotated[Union[EntryItem, EventItem, BusyItem], Field(discriminator="type")]


class UserCalendar(BaseModel):
    user_id: int
    items: list[CalendarItem]


# --- Friends / sharing -----------------------------------------------------

ShareLevel = Literal[SHARE_LEVELS]


class SharingLevels(BaseModel):
    # JSON keys are class/personal/event. `class` is a Python keyword, hence the alias.
    class_: ShareLevel = Field(alias="class")
    personal: ShareLevel
    event: ShareLevel


class SharingUpdate(BaseModel):
    class_: Optional[ShareLevel] = Field(default=None, alias="class")
    personal: Optional[ShareLevel] = None
    event: Optional[ShareLevel] = None


class SharingDefaultsUpdate(SharingUpdate):
    # Spec sharing rule 2: new defaults apply only to future friends unless this is true.
    apply_to_existing_friends: bool = False


class SharingDefaultsOut(BaseModel):
    defaults: SharingLevels
    updated_friend_count: int  # friends whose levels were changed too (0 unless apply_to_existing_friends)


class FriendOut(BaseModel):
    user: UserBrief
    sharing: SharingLevels  # what I share with this friend


class FriendRequestCreate(BaseModel):
    to_user_id: int


class FriendRequestOut(ORMModel):
    id: int
    from_user: UserBrief
    to_user: UserBrief
    status: Literal["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"]
    created_at: UTCDateTime


# --- Auth (/auth, /users/me/password) ------------------------------------

Email = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_lower=True, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
]
# Login and current passwords go to Supabase as they are, with no rules. 72 = bcrypt's limit.
Password = Annotated[str, StringConstraints(min_length=1, max_length=72)]
# New password rules. Must match the Supabase dashboard setting: 8+ characters with at least one
# lowercase letter, uppercase letter, digit and symbol. A reset code works only once, so a weak
# password must be caught here before Supabase rejects it. The character sets are those of Supabase's
# "Lowercase, uppercase letters, digits and symbols" option.
_PASSWORD_CHAR_SETS = (
    ("a lowercase letter", string.ascii_lowercase),
    ("an uppercase letter", string.ascii_uppercase),
    ("a number", string.digits),
    ("a symbol", "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~"),
)


def _check_password_chars(value: str) -> str:
    missing = [name for name, chars in _PASSWORD_CHAR_SETS if not any(c in chars for c in value)]
    if missing:
        raise ValueError(f"Password must include {', '.join(missing)}.")
    return value


NewPassword = Annotated[str, StringConstraints(min_length=8, max_length=72), AfterValidator(_check_password_chars)]
OtpCode = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{6,10}$")]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class SignupIn(BaseModel):
    email: Email
    password: NewPassword
    display_name: DisplayName


class SignupOut(BaseModel):
    email: str  # where the verification code was sent


class EmailIn(BaseModel):
    email: Email


class VerifyEmailIn(BaseModel):
    email: Email
    code: OtpCode


class LoginIn(BaseModel):
    email: Email
    password: Password


class RefreshIn(BaseModel):
    refresh_token: Annotated[str, StringConstraints(min_length=1)]


class PasswordChangeIn(BaseModel):
    current_password: Password
    new_password: NewPassword


class DeleteMeIn(BaseModel):
    password: Password  # asked again so a stolen session or a mis-tap cannot delete the account


class PasswordResetIn(BaseModel):
    email: Email
    code: OtpCode
    new_password: NewPassword


class MeOut(ORMModel):
    id: int
    email: str
    display_name: str
    profile_image_url: Optional[str]


# Up to 500 characters: the size of users.profile_image_url.
ImageUrl = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500, pattern=r"^https?://\S+$")]


class MeUpdate(BaseModel):
    """Only the fields sent are changed. Send profile_image_url: null to remove the photo."""

    display_name: Optional[DisplayName] = None
    profile_image_url: Optional[ImageUrl] = None

    @model_validator(mode="after")
    def _reject_null_name(self):
        if "display_name" in self.model_fields_set and self.display_name is None:
            raise ValueError("Cannot be null: display_name")
        return self


class AuthSession(BaseModel):
    """The app keeps both tokens in SecureStore and calls the API with Authorization: Bearer <access_token>."""

    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int  # access_token lifetime in seconds
    user: MeOut



# --- Admin (/admin) ---------------------------------------------------------
# Same rules as the data team's loader (data/ingest/models.py), so the API and the loader agree.

NEW_YORK = ZoneInfo("America/New_York")
DEFAULT_EVENT_DURATION = timedelta(hours=1)  # an event without an end time lasts an hour


def Text(max_length: int):
    """A trimmed, non-empty string of at most max_length characters (the column size)."""
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)]


LooseUrl = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Slug = Annotated[str, StringConstraints(max_length=200, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")]
# HIDDEN is set only through DELETE /admin/events/{id}, never by loading.
LoadStatus = Literal["ACTIVE", "CANCELLED"]


def _ny_midnight_utc(day: date) -> datetime:
    return datetime.combine(day, time(), NEW_YORK).astimezone(timezone.utc).replace(tzinfo=None)


class AdminEventIn(BaseModel):
    """An event to create. Timed events send start_at (end_at optional, default +1 hour).

    All-day events send is_all_day with start_date and optional end_date: New York dates, end_date included.
    """

    title: Text(255)
    category: Text(30)  # event_categories.code, e.g. CAREER
    status: LoadStatus = "ACTIVE"
    is_all_day: bool = False
    start_at: Optional[AwareDatetime] = None
    end_at: Optional[AwareDatetime] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    description: Optional[str] = None
    source_url: Optional[LooseUrl] = None
    organization_id: Optional[int] = None
    host_name: Optional[Text(200)] = None
    location_name: Optional[Text(255)] = None
    address: Optional[Text(255)] = None
    is_online: bool = False
    online_url: Optional[LooseUrl] = None
    registration_url: Optional[LooseUrl] = None
    image_url: Optional[LooseUrl] = None
    is_free: Optional[bool] = None
    price_text: Optional[Text(100)] = None
    audience_text: Optional[Text(255)] = None

    @model_validator(mode="after")
    def _check_times(self):
        if self.is_all_day:
            if self.start_date is None or self.start_at is not None or self.end_at is not None:
                raise ValueError("An all-day event needs start_date (and optional end_date), not start_at/end_at")
            if self.end_date is not None and self.end_date < self.start_date:
                raise ValueError("end_date cannot be before start_date")
        else:
            if self.start_at is None or self.start_date is not None or self.end_date is not None:
                raise ValueError("A timed event needs start_at (and optional end_at), not start_date/end_date")
            if self.end_at is not None and self.end_at < self.start_at:
                raise ValueError("end_at cannot be before start_at")
        return self

    def utc_times(self) -> tuple[datetime, datetime]:
        """(start_at, end_at) as the naive UTC the DB stores."""
        if self.is_all_day:
            last_day = self.end_date or self.start_date
            return _ny_midnight_utc(self.start_date), _ny_midnight_utc(last_day + timedelta(days=1))
        end_at = self.end_at or self.start_at + DEFAULT_EVENT_DURATION
        return to_utc_naive(self.start_at), to_utc_naive(end_at)


class AdminBulkEventIn(AdminEventIn):
    source: Text(50)  # who loads it, e.g. ENGAGE. MANUAL is kept for POST /admin/events.
    external_id: Text(255)  # the event's id at the source; (source, external_id) is the upsert key

    @model_validator(mode="after")
    def _not_manual(self):
        if self.source == "MANUAL":
            raise ValueError("source MANUAL is reserved for POST /admin/events")
        return self


class AdminEventUpdate(BaseModel):
    """Only the fields sent are changed. Send status ACTIVE to show a hidden event again."""

    title: Optional[Text(255)] = None
    category: Optional[Text(30)] = None
    status: Optional[LoadStatus] = None
    is_all_day: Optional[bool] = None
    start_at: Optional[AwareDatetime] = None
    end_at: Optional[AwareDatetime] = None
    description: Optional[str] = None
    source_url: Optional[LooseUrl] = None
    organization_id: Optional[int] = None
    host_name: Optional[Text(200)] = None
    location_name: Optional[Text(255)] = None
    address: Optional[Text(255)] = None
    is_online: Optional[bool] = None
    online_url: Optional[LooseUrl] = None
    registration_url: Optional[LooseUrl] = None
    image_url: Optional[LooseUrl] = None
    is_free: Optional[bool] = None
    price_text: Optional[Text(100)] = None
    audience_text: Optional[Text(255)] = None

    @model_validator(mode="after")
    def _reject_null_required(self):
        required = ("title", "category", "status", "is_all_day", "start_at", "end_at", "is_online")
        nulls = [f for f in required if f in self.model_fields_set and getattr(self, f) is None]
        if nulls:
            raise ValueError(f"Cannot be null: {', '.join(nulls)}")
        return self


class AdminEventOut(EventDetail):
    """What an admin sees: also hidden events and where each event came from."""

    status: Literal["ACTIVE", "CANCELLED", "HIDDEN"]
    source: str
    external_id: Optional[str]


class AdminOrganizationIn(BaseModel):
    source: Text(50)
    external_id: Text(255)
    name: Text(200)
    slug: Optional[Slug] = None  # made from the name when missing
    description: Optional[str] = None
    website_url: Optional[LooseUrl] = None
    instagram_handle: Optional[Text(100)] = None
    logo_url: Optional[LooseUrl] = None


class AdminOrganizationUpdate(BaseModel):
    """Only the fields sent are changed."""

    name: Optional[Text(200)] = None
    slug: Optional[Slug] = None
    description: Optional[str] = None
    website_url: Optional[LooseUrl] = None
    instagram_handle: Optional[Text(100)] = None
    logo_url: Optional[LooseUrl] = None

    @model_validator(mode="after")
    def _reject_null_required(self):
        nulls = [f for f in ("name", "slug") if f in self.model_fields_set and getattr(self, f) is None]
        if nulls:
            raise ValueError(f"Cannot be null: {', '.join(nulls)}")
        return self


class AdminOrganizationOut(ORMModel):
    id: int
    name: str
    slug: str
    description: Optional[str]
    website_url: Optional[str]
    instagram_handle: Optional[str]
    logo_url: Optional[str]
    source: Optional[str]
    external_id: Optional[str]


# Items are checked one by one, so one bad item does not fail the whole batch.
BULK_LIMIT = 500


class AdminBulkIn(BaseModel):
    items: Annotated[list[dict], Field(min_length=1, max_length=BULK_LIMIT)]


class BulkItemError(BaseModel):
    index: int  # position in items
    message: str


class AdminBulkResult(BaseModel):
    created: int
    updated: int  # events: rows that already existed and were written again
    unchanged: int  # organizations: rows that already existed are left as they are
    failed: int
    errors: list[BulkItemError]
