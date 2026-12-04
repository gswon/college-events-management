-- 학교(university) 구분. Railway DB 에 이미 있는 universities 테이블과 같은 구조다 (2026-12-03 SHOW CREATE TABLE 기준).
-- NYUEventSchema.sql(백엔드 원본)은 건드리지 않는다. ingest/migrate.py 가 NYUEventSchema.sql 다음에 적용하고, 여러 번 실행해도 안전하다.
--
-- hash_id = sha256(domain) 의 앞 16자 (예: sha256('nyu.edu') → e79805cc16794b63). id 는 고정하지 않는다
-- (다른 팀원이 COLUMBIA, CORNELL 을 따로 넣고 있어서 id 가 겹치지 않게 AUTO_INCREMENT 에 맡긴다).
--
-- 이 파일 다음에 migrate.py 가 컬럼이 없을 때만 아래를 추가한다:
--   events.university_hash_id  CHAR(16) NOT NULL DEFAULT 'e79805cc16794b63'  (FK → universities.hash_id, 인덱스 university_hash_id, start_at)
-- 기본값 = NYU 라서, 기존 행과 이 컬럼을 모르는 INSERT(백엔드의 MANUAL 이벤트 등)는 NYU 로 들어간다.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS universities (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(20)     NOT NULL,                        -- 수집기가 쓰는 키 (NYU, PRINCETON, NEWSCHOOL)
  hash_id       CHAR(16)        NOT NULL,                        -- events.university_hash_id 가 가리키는 값
  name          VARCHAR(200)    NOT NULL,
  short_name    VARCHAR(50)     NOT NULL,
  domain        VARCHAR(100)    NOT NULL,
  website_url   VARCHAR(500)    NULL,
  city          VARCHAR(100)    NULL,
  state         CHAR(2)         NULL,
  timezone      VARCHAR(64)     NOT NULL DEFAULT 'America/New_York',
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_universities_code (code),
  UNIQUE KEY uq_universities_hash (hash_id),
  UNIQUE KEY uq_universities_domain (domain)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 없는 학교만 넣는다. 이미 있는 행(다른 팀원이 넣은 NYU 등)은 바꾸지 않는다.
INSERT IGNORE INTO universities (code, hash_id, name, short_name, domain, website_url, city, state, timezone) VALUES
  ('NYU',       'e79805cc16794b63', 'New York University',  'NYU',        'nyu.edu',       'https://www.nyu.edu',       'New York',  'NY', 'America/New_York'),
  ('PRINCETON', '862af62270c221ef', 'Princeton University', 'Princeton',  'princeton.edu', 'https://www.princeton.edu', 'Princeton', 'NJ', 'America/New_York'),
  ('NEWSCHOOL', '054be1389ad5479c', 'The New School',       'New School', 'newschool.edu', 'https://www.newschool.edu', 'New York',  'NY', 'America/New_York');
