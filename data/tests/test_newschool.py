"""The New School (Narwhal Nation / Campus Labs Engage 공개 피드). fixtures 는 2026-11-25 실제 피드에서 11건만 남긴 것."""
from datetime import datetime, timezone

from ingest.run import to_events
from ingest.sources import newschool_events
from ingest.sources.newschool_events import _category

UTC = timezone.utc


def _events():
    result = newschool_events.fetch()
    return result, {item.external_id: to_events(newschool_events, item)[0] for item in result.items}


def test_newschool_fetch(web):
    result, events = _events()
    assert len(events) == 11 and result.complete is True
    assert all(e.college == "NEWSCHOOL" for e in events.values())
    assert result.window_end_utc == max(e.start_at for e in events.values())


def test_newschool_normalize(web):
    _, events = _events()
    parade = events["12953543"]
    assert parade.title == "The 100th Macy's Thanksgiving Day Parade" and parade.category == "SOCIAL"
    assert parade.start_at == datetime(2026, 11, 26, 13, 30, tzinfo=UTC)
    assert parade.end_at == datetime(2026, 11, 26, 17, 0, tzinfo=UTC)
    assert parade.location_name == "Macy's"
    assert parade.source_url == "https://narwhalnation.newschool.edu/event/12953543"
    assert parade.host_name == "Narwhal New York" and parade.organization.slug == "newschool-narwhal-new-york"
    assert parade.image_url.startswith("https://se-images.campuslabs.com/")       # RSS 포스터
    # Engage 가 붙이는 'Hosted by: … / Additional Information …' 꼬리는 뺀다
    assert "Hosted by" not in parade.description and "Additional Information" not in parade.description

    assert events["12509333"].status == "CANCELLED"                 # STATUS:CANCELLED
    assert events["12509333"].category == "WELLNESS"                # 'Athletics' 로 올라온 댄스 수업
    assert events["12844248"].category == "WELLNESS"                # Flu Vaccine Clinic
    assert events["12969521"].category == "SPORTS"                  # Rangers v. Sharks
    assert events["12736546"].category == "SOCIAL"                  # CRU Bible Study
    assert events["12736679"].category == "ARTS"                    # Film Screening
    assert events["12978159"].category == "CAREER"                  # GroupBusiness
    assert events["12870259"].category == "SOCIAL"                  # Chess Club (Social + Fitness)
    online = events["13000044"]                                     # LOCATION 'Online'
    assert online.is_online and online.location_name is None

    animation = events["12771799"]
    assert (animation.location_name, animation.address) == ("U 304", "63 Fifth Ave, New York, NY")


def test_newschool_without_rss(web):
    web.pages["newschool.campuslabs.com/engage/events.rss"] = None   # 이미지만 없어진다
    _, events = _events()
    assert len(events) == 11 and events["12953543"].image_url is None


def test_newschool_category_rules():
    assert _category("Yoga with Ashley", ["Athletics", "Fitness, Athletics, and Recreation"]) == "WELLNESS"
    assert _category("Salsa & Bachata", ["Athletics", "Fitness, Athletics, and Recreation"]) == "WELLNESS"
    assert _category("Data Nobody Asked For", ["ThoughtfulLearning"]) == "ACADEMIC"
    assert _category("Support Group", ["Social", "Community Building", "Health and Wellness"]) == "WELLNESS"
    assert _category("Thanksgiving", ["Cultural"]) == "SOCIAL"
    assert _category("Untitled", []) == "OTHER"
