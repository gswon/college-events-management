"""The New School 행사 수집기 — Narwhal Nation (Campus Labs Engage) 공개 피드.

www.newschool.edu (Vercel 봇 확인), event.newschool.edu (DataDome 캡차) 는 봇을 막고 있고,
events.newschool.edu 는 브라우저에서 /api/ (robots.txt 금지) 로 데이터를 불러와서 쓰지 않는다.
대신 Engage 가 제공하는 공개 피드를 쓴다 (robots.txt 는 /engage/api/ 만 금지):
  https://newschool.campuslabs.com/engage/events.ics  — 'The New School Public Events', 앞으로 30일.
      시작·끝, 장소, Engage 카테고리(CATEGORIES), 주최 단체(X-HOSTS), 취소 여부(STATUS), 설명 전문
  https://newschool.campuslabs.com/engage/events.rss  — 같은 행사. 포스터 이미지(enclosure)만 가져온다
행사는 주로 동아리·학생처 행사이고, 'Narwhal New York' 은 학생처가 올리는 뉴욕 시내 행사 소개다.

1단계 fetch(): iCal VEVENT 마다 원본 하나. external_id = Engage 행사 번호 (반복 행사도 회차마다 번호가 다르다).
3단계 normalize(): 제목 키워드(categorize.py) + Engage 카테고리로 분류한다 (_category).
"""
from __future__ import annotations

import logging
import re
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta

from icalendar import Calendar

from .. import http
from ..categorize import from_title
from ..models import Event, FetchResult, Organization, RawItem
from ..textutil import clean_text, fit, fit_url, looks_online, slugify, split_location, to_utc

log = logging.getLogger(__name__)

SLUG = "newschool_events"
SOURCE = "NEWSCHOOL_EVENTS"
COLLEGE = "NEWSCHOOL"
NAME = "The New School Events (Narwhal Nation)"
BASE_URL = "https://newschool.campuslabs.com/engage"
ICS_URL = f"{BASE_URL}/events.ics"
RSS_URL = f"{BASE_URL}/events.rss"

_EVENT_ID_RE = re.compile(r"/event/(\d+)")
# 설명 끝에 Engage 가 붙이는 꼬리
_FOOTER_RE = re.compile(r"\n*Hosted by:.*$|\n*Additional Information can be found at:.*$", re.S)

# Engage 카테고리 → 우리 카테고리 (제목으로 못 정했을 때, 위에서부터)
_ENGAGE_CATEGORIES = [
    ("Health and Wellness", "WELLNESS"),
    ("Spirituality", "SOCIAL"),
    ("Arts", "ARTS"),
    ("ThoughtfulLearning", "ACADEMIC"),
    ("GroupBusiness", "CAREER"),
    ("Fitness, Athletics, and Recreation", "WELLNESS"),
    ("Athletics", "WELLNESS"),
    ("Cultural", "SOCIAL"),
    ("Social", "SOCIAL"),
    ("Community Building", "SOCIAL"),
    ("CommunityService", "SOCIAL"),
]
_FITNESS = {"Fitness, Athletics, and Recreation", "Athletics"}


def _categories(comp) -> list[str]:
    value = comp.get("CATEGORIES")
    if value is None:
        return []
    out: list[str] = []
    for prop in value if isinstance(value, list) else [value]:
        out.extend(str(c) for c in prop.cats)
    return out


def _dt(value) -> tuple[str, bool]:
    if isinstance(value, datetime):
        return to_utc(value).isoformat(), False
    return value.isoformat(), True


def _rss_images(xml: bytes) -> dict[str, str]:
    """행사 URL → 포스터 이미지 URL."""
    out: dict[str, str] = {}
    for item in ET.fromstring(xml).iter("item"):
        link = (item.findtext("link") or "").strip()
        enclosure = item.find("enclosure")
        if link and enclosure is not None and enclosure.get("url"):
            out[link] = enclosure.get("url")
    return out


def fetch() -> FetchResult:
    cal = Calendar.from_ical(http.get(ICS_URL).content)
    try:
        images = _rss_images(http.get(RSS_URL).content)
    except Exception as exc:  # 이미지가 없어도 행사는 저장한다
        log.warning("RSS 받기 실패, 이미지 없이 저장: %s", exc)
        images = {}

    items: list[RawItem] = []
    for comp in cal.walk("VEVENT"):
        url = str(comp.get("URL") or comp.get("UID") or "").strip()
        m = _EVENT_ID_RE.search(url)
        if not m or comp.get("DTSTART") is None:
            continue
        start, all_day = _dt(comp.decoded("DTSTART"))
        end = _dt(comp.decoded("DTEND"))[0] if comp.get("DTEND") is not None else None
        items.append(RawItem(external_id=m.group(1), payload={
            "url": url,
            "summary": str(comp.get("SUMMARY", "")),
            "description": str(comp.get("DESCRIPTION", "")),
            "location": str(comp.get("LOCATION", "")),
            "host": str(comp.get("X-HOSTS", "")),
            "categories": _categories(comp),
            "status": str(comp.get("STATUS", "")).upper(),
            "dtstart": start,
            "dtend": end,
            "all_day": all_day,
            "image": images.get(url),
        }))

    # 피드 = 앞으로 30일의 공개 행사 전체. 마지막 행사 시각 전까지 사라진 행사는 취소된 것으로 본다.
    starts = [datetime.fromisoformat(i.payload["dtstart"]) for i in items if not i.payload["all_day"]]
    return FetchResult(items=items, complete=bool(starts), window_end_utc=max(starts) if starts else None)


def _category(title: str, categories: list[str]) -> str:
    """제목 키워드가 CAREER·SPORTS·WELLNESS 면 그대로 → 건강 카테고리 → 운동 카테고리(사교 없이)는 WELLNESS
    (댄스·요가·필라테스 수업이 'Athletics' 로 올라온다) → 제목 키워드 → Engage 카테고리 → 동아리 행사라 SOCIAL."""
    by_title = from_title(title)
    if by_title in ("CAREER", "SPORTS", "WELLNESS"):
        return by_title
    cats = set(categories)
    if "Health and Wellness" in cats:
        return "WELLNESS"
    if cats & _FITNESS and "Social" not in cats:
        return "WELLNESS"
    if by_title:
        return by_title
    for name, category in _ENGAGE_CATEGORIES:
        if name in cats:
            return category
    return "SOCIAL" if cats else "OTHER"


def normalize(payload: dict) -> Event:
    title = clean_text(payload.get("summary"), 255) or "(제목 없음)"
    description = _FOOTER_RE.sub("", clean_text(payload.get("description")) or "").strip() or None

    raw_location = clean_text(payload.get("location"))
    is_online = looks_online(raw_location)
    location_name, address = (None, None) if is_online else split_location(raw_location)

    host = clean_text(payload.get("host"), 200)
    org = Organization(external_id=slugify(host)[:200], name=host, slug=f"newschool-{slugify(host)}"[:200],
                       website_url=None) if host and slugify(host) else None

    event = Event(
        external_id="",
        title=title,
        category=_category(title, payload.get("categories") or []),
        status="CANCELLED" if payload.get("status") == "CANCELLED" else "ACTIVE",
        description=fit(description, 10000),
        source_url=fit_url(payload.get("url")),
        host_name=host,
        organization=org,
        location_name=location_name,
        address=address,
        is_online=is_online,
        image_url=fit_url(payload.get("image")),
        tags=[c.lower() for c in payload.get("categories") or []],
    )
    if payload.get("all_day"):
        event.is_all_day = True
        event.start_date = date.fromisoformat(payload["dtstart"][:10])
        last = date.fromisoformat(payload["dtend"][:10]) - timedelta(days=1) if payload.get("dtend") else None
        event.end_date = max(event.start_date, last or event.start_date)
    else:
        event.start_at = datetime.fromisoformat(payload["dtstart"])
        event.end_at = datetime.fromisoformat(payload["dtend"]) if payload.get("dtend") else None
        if event.end_at and event.end_at < event.start_at:
            event.end_at = None
    return event
