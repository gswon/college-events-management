# Backend

NYU Event Calendar 백엔드 (FastAPI). API 명세는 `NYU 이벤트 캘린더 — DB 스키마 & API 명세.pdf`에 있다.

## 관리자 지정

관리자 API(`/api/v1/admin/*`)는 `role`이 `ADMIN`인 유저만 쓸 수 있다. 권한을 주는 API는 일부러 만들지 않았고, 스크립트로 DB를 직접 바꾼다.

1. 관리자로 지정할 사람이 **앱에 한 번 로그인**한다. 그래야 `users` 행이 생긴다.
2. `requirements.txt`를 설치한 Python 환경에서, `backend/.env`에 DB 주소(`DATABASE_URL`)가 있는 상태로 아래를 실행한다.

   ```bash
   cd backend
   python scripts/set_role.py 이메일@nyu.edu ADMIN
   ```

권한을 되돌릴 때는 `ADMIN` 자리에 `USER`를 넣는다. 아직 로그인한 적 없는 이메일이면 스크립트가 그렇게 알려 주고 아무것도 바꾸지 않는다.

## 데이터 팀 확인 사항

**일괄 적재 API를 실제로 쓸지** 데이터 팀에 물어봐야 한다. 해당 API는 아래 두 개다.
- `POST /api/v1/admin/events/bulk-upsert`
- `POST /api/v1/admin/organizations/bulk-upsert`

지금처럼 DB에 직접 넣어도 결과가 같도록 규칙을 맞춰 뒀다(`data/ingest/store.py` 기준).
- `(source, external_id)`가 같으면 새로 넣지 않고 갱신한다.
- 종료 시각이 없으면 시작 + 1시간. 종일 이벤트는 뉴욕 날짜 기준이다.
- 관리자가 숨긴(HIDDEN) 이벤트는 다시 적재해도 숨김 상태를 유지한다.
- 이미 있는 단체는 덮어쓰지 않는다. 관리자가 고친 이름·설명을 지키기 위해서다.
- 단체 slug가 이미 쓰이고 있으면 끝에 `-external_id`를 붙인다.

데이터 팀이 API를 쓰지 않기로 하면 두 bulk-upsert는 그대로 둬도 된다. 그때는 관리자가 직접 쓰는 수동 등록·수정·숨김만 운영에 쓴다.
