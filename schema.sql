-- 배포 때 BAZE 가 이 파일을 D1 에 적용한다. 바꿀 때는 기존 표를 지우지 말고 더하기만 한다.
CREATE TABLE IF NOT EXISTS rate_limit (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 소유자가 /admin 에서 바꾸는 값(src/content.ts 의 settings). value 는 JSON. 없으면 content.ts 의 기본값.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

-- _base 의 /admin 견본이 쓰는 문의 표. 새 템플릿은 자기 표로 바꾸거나 지운다(아직 배포 전일 때만).
CREATE TABLE IF NOT EXISTS inquiry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  assignee TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS character_studio (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chatbot_character (
  id TEXT PRIMARY KEY,
  config TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS editorial_banners (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision TEXT NOT NULL,
  items TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS editorial_post (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('notice', 'banner')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS editorial_post_category ON editorial_post(category, updated_at DESC, id);

CREATE TABLE IF NOT EXISTS artwork_folder (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL UNIQUE
);
-- Optional parent of a folder (one level of subfolders). Kept apart so the existing folder table is untouched.
CREATE TABLE IF NOT EXISTS artwork_folder_parent (
  folder_id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artwork_image (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  folder_id TEXT REFERENCES artwork_folder(id),
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE IF NOT EXISTS artwork_bytes (
  image_id TEXT NOT NULL REFERENCES artwork_image(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  contents BLOB NOT NULL,
  PRIMARY KEY (image_id, part)
);

-- A shared view keeps the usage list and deletion guard in agreement.
CREATE VIEW IF NOT EXISTS artwork_main_usage AS
  SELECT 'cover' AS tab, '표지 이미지' AS label, json_extract(config, '$.display.coverImage') AS content FROM character_studio
  UNION ALL SELECT 'editorial', '기본 배너 이미지', json_extract(config, '$.display.bannerImage') FROM character_studio
  WHERE NOT EXISTS (SELECT 1 FROM editorial_banners WHERE id = 1)
  UNION ALL SELECT 'character', '주천명 프로필', json_extract(config, '$.avatar') FROM character_studio;
CREATE VIEW IF NOT EXISTS artwork_character_usage AS
  SELECT 'character' AS tab, json_extract(config, '$.name') || ' 프로필' AS label, json_extract(config, '$.avatar') AS content FROM chatbot_character
  UNION ALL SELECT 'assets', '주천명 채팅 이미지: ' || json_extract(asset.value, '$.alt'), json_extract(asset.value, '$.url') FROM character_studio, json_each(config, '$.assets') AS asset
  UNION ALL SELECT 'assets', json_extract(config, '$.name') || ' 채팅 이미지: ' || json_extract(asset.value, '$.alt'), json_extract(asset.value, '$.url') FROM chatbot_character, json_each(config, '$.assets') AS asset;
CREATE VIEW IF NOT EXISTS artwork_editorial_usage AS
  SELECT 'editorial' AS tab, '배너: ' || json_extract(banner.value, '$.title') AS label, json_extract(banner.value, '$.image') AS content FROM editorial_banners, json_each(items) AS banner
  UNION ALL SELECT 'editorial', '포스트: ' || title, body FROM editorial_post;
CREATE VIEW IF NOT EXISTS artwork_usage AS
  SELECT * FROM artwork_main_usage UNION ALL SELECT * FROM artwork_character_usage UNION ALL SELECT * FROM artwork_editorial_usage;
CREATE VIEW IF NOT EXISTS artwork_scene_usage AS
  SELECT 'assets' AS tab,
    source.name || CASE art.key WHEN 'background' THEN ' 장면 배경' ELSE ' 기본 스탠딩' END AS label,
    json_extract(art.value, '$.url') AS content
  FROM (
    SELECT '주천명' AS name, config FROM character_studio
    UNION ALL SELECT json_extract(config, '$.name'), config FROM chatbot_character
  ) AS source, json_each(source.config, '$.sceneArtwork') AS art
  WHERE art.key IN ('background', 'standing');
CREATE VIEW IF NOT EXISTS artwork_all_usage AS
  SELECT * FROM artwork_usage UNION ALL SELECT * FROM artwork_scene_usage;

CREATE TABLE IF NOT EXISTS story_vault (
  id TEXT PRIMARY KEY,
  sealed_opening TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS story_vault_turn (
  seq INTEGER PRIMARY KEY,
  vault TEXT NOT NULL REFERENCES story_vault(id),
  turn TEXT NOT NULL,
  sealed TEXT NOT NULL,
  UNIQUE (vault, turn)
);
CREATE INDEX IF NOT EXISTS story_vault_order ON story_vault_turn(vault, seq);

-- The profile thumbnail and room context are sealed on the player's device.
CREATE TABLE IF NOT EXISTS story_vault_context (
  vault TEXT PRIMARY KEY REFERENCES story_vault(id),
  version TEXT NOT NULL,
  sealed TEXT NOT NULL
);
-- Set only after the first verified creator account opens the editor in this environment.
CREATE TABLE IF NOT EXISTS clover_creator_cutover (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1)
);

CREATE TABLE IF NOT EXISTS home_layout (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config TEXT NOT NULL
);

-- 제작자 임시저장·변경 이력·게시글 관리 상태. 행이 없으면 지금처럼 공개 상태로 본다.
CREATE TABLE IF NOT EXISTS studio_draft (
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (kind, target)
);
CREATE TABLE IF NOT EXISTS studio_history (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  label TEXT NOT NULL,
  summary TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS studio_history_recent ON studio_history(created_at DESC);
CREATE TABLE IF NOT EXISTS editorial_post_meta (
  post_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'public' CHECK (status IN ('public', 'private')),
  pinned INTEGER NOT NULL DEFAULT 0,
  cover TEXT NOT NULL DEFAULT '',
  trashed_at TEXT
);
CREATE TABLE IF NOT EXISTS studio_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
