-- 0001_init.sql：Phase 2 初始 schema
-- 约定：主键 uuid（gen_random_uuid，PG13+ 内置）；时间 timestamptz（UTC）；
--       枚举用 text + CHECK；内容域软删除（deleted_at），玩家域随用户注销级联删除。
-- 可重复执行由迁移器保证（每个文件只在未记录时执行一次）。

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     text PRIMARY KEY,
  checksum    text NOT NULL,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── 用户域 ─────────────────────────

CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind               text NOT NULL CHECK (kind IN ('guest', 'account')),
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'deleted')),
  role               text NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'author', 'admin')),
  email              text,
  password_hash      text,
  email_verified_at  timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_account_requires_credentials
    CHECK (kind <> 'account' OR (email IS NOT NULL AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL))
);

-- 邮箱唯一（大小写不敏感）；游客 email 为 NULL，不参与唯一约束
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE user_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  kind          text NOT NULL CHECK (kind IN ('guest', 'account')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  user_agent    text,
  ip_hash       text
);
CREATE INDEX user_sessions_user_id_idx ON user_sessions (user_id);
CREATE INDEX user_sessions_expires_at_idx ON user_sessions (expires_at);

-- 注册 / 绑定用的邮箱验证码：一次性、短有效期、限制错误次数；只存哈希
CREATE TABLE email_verification_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email        text NOT NULL,
  purpose      text NOT NULL CHECK (purpose IN ('register', 'bind')),
  token_hash   text NOT NULL UNIQUE,
  attempts     smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_verification_tokens_email_idx ON email_verification_tokens (lower(email), purpose, created_at DESC);

CREATE TABLE password_reset_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  attempts     smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (user_id, created_at DESC);

-- 本地存档迁移记录：幂等（idempotency_key 唯一）与追溯
CREATE TABLE migration_records (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_guest_id  text NOT NULL,
  fingerprint      text NOT NULL,
  idempotency_key  text NOT NULL UNIQUE,
  status           text NOT NULL CHECK (status IN ('previewed', 'committed', 'failed', 'superseded')),
  payload_summary  jsonb NOT NULL DEFAULT '{}'::jsonb,
  result           jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_code       text,
  error_message    text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  committed_at     timestamptz
);
CREATE INDEX migration_records_user_created_idx ON migration_records (user_id, created_at DESC);

CREATE TABLE account_bindings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_user_id    uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  account_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method           text NOT NULL CHECK (method IN ('password')),
  migration_id     uuid REFERENCES migration_records(id) ON DELETE SET NULL,
  bound_at         timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── 剧情内容域 ─────────────────────────

CREATE TABLE stories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE,
  title       text NOT NULL,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE story_chapters (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id            uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  code                text NOT NULL,
  number_label        text NOT NULL,
  title               text NOT NULL,
  source_chapter_id   text,
  cover               text NOT NULL DEFAULT '',
  cover_alt           text NOT NULL DEFAULT '',
  summary             text NOT NULL DEFAULT '',
  status              text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  version             int NOT NULL DEFAULT 1 CHECK (version >= 1),
  playable            boolean NOT NULL DEFAULT false,
  note                text NOT NULL DEFAULT '',
  sort_order          int NOT NULL DEFAULT 0,
  published_at        timestamptz,
  deleted_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (story_id, code)
);
CREATE INDEX story_chapters_story_sort_idx ON story_chapters (story_id, sort_order);
CREATE INDEX story_chapters_status_idx ON story_chapters (status);

-- 章节版本快照：节点必须归属于某个已登记的章节版本
CREATE TABLE chapter_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chapter_id     uuid NOT NULL REFERENCES story_chapters(id) ON DELETE CASCADE,
  version        int NOT NULL CHECK (version >= 1),
  status         text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  node_count     int NOT NULL DEFAULT 0,
  snapshot_hash  text,
  published_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chapter_id, version)
);

CREATE TABLE story_scenes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id       uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  code           text NOT NULL UNIQUE,
  name           text NOT NULL,
  image          text NOT NULL DEFAULT '',
  image_alt      text NOT NULL DEFAULT '',
  description    text NOT NULL DEFAULT '',
  status         text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  investigable   boolean NOT NULL DEFAULT false,
  note           text NOT NULL DEFAULT '',
  sort_order     int NOT NULL DEFAULT 0,
  deleted_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_scenes_story_status_idx ON story_scenes (story_id, status, sort_order);

CREATE TABLE story_characters (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id            uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  code                text NOT NULL UNIQUE,
  name                text NOT NULL,
  identity            text NOT NULL DEFAULT '',
  faction             text NOT NULL DEFAULT '',
  appear              text NOT NULL DEFAULT '',
  image               text NOT NULL DEFAULT '',
  short               text NOT NULL DEFAULT '',
  quote               text,
  palette             jsonb NOT NULL DEFAULT '[]'::jsonb,
  keywords            jsonb NOT NULL DEFAULT '[]'::jsonb,
  bio                 jsonb NOT NULL DEFAULT '[]'::jsonb,
  relations           jsonb NOT NULL DEFAULT '[]'::jsonb,
  unlock_conditions   jsonb NOT NULL DEFAULT '[]'::jsonb,
  status              text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  sort_order          int NOT NULL DEFAULT 0,
  deleted_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_characters_story_status_idx ON story_characters (story_id, status, sort_order);

-- 数值关系配置（当前无数据：数值与事件待作者确认）
CREATE TABLE story_character_relations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id           uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  from_character_id  uuid NOT NULL REFERENCES story_characters(id) ON DELETE CASCADE,
  to_character_id    uuid NOT NULL REFERENCES story_characters(id) ON DELETE CASCADE,
  kind               text NOT NULL,
  initial_value      int NOT NULL DEFAULT 0,
  min_value          int NOT NULL DEFAULT 0,
  max_value          int NOT NULL DEFAULT 100,
  status             text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (from_character_id, to_character_id, kind),
  CONSTRAINT story_character_relations_range CHECK (min_value <= initial_value AND initial_value <= max_value)
);

CREATE TABLE story_clues (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id     uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  code         text NOT NULL UNIQUE,
  title        text NOT NULL,
  summary      text NOT NULL DEFAULT '',
  source       text NOT NULL DEFAULT '',
  scene_id     uuid REFERENCES story_scenes(id) ON DELETE SET NULL,
  status       text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  version      int NOT NULL DEFAULT 1 CHECK (version >= 1),
  sort_order   int NOT NULL DEFAULT 0,
  deleted_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_clues_story_status_idx ON story_clues (story_id, status, sort_order);
CREATE INDEX story_clues_scene_idx ON story_clues (scene_id);

CREATE TABLE story_clue_characters (
  clue_id       uuid NOT NULL REFERENCES story_clues(id) ON DELETE CASCADE,
  character_id  uuid NOT NULL REFERENCES story_characters(id) ON DELETE CASCADE,
  PRIMARY KEY (clue_id, character_id)
);

CREATE TABLE story_endings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id     uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  code         text NOT NULL UNIQUE,
  title        text NOT NULL,
  kind         text NOT NULL DEFAULT '',
  description  text NOT NULL DEFAULT '',
  conditions   jsonb NOT NULL DEFAULT '[]'::jsonb,
  status       text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  version      int NOT NULL DEFAULT 1 CHECK (version >= 1),
  sort_order   int NOT NULL DEFAULT 0,
  deleted_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_endings_story_status_idx ON story_endings (story_id, status, sort_order);

-- 剧情节点：归属（章节, 版本），章节内 code 唯一
CREATE TABLE story_nodes (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chapter_id             uuid NOT NULL REFERENCES story_chapters(id) ON DELETE CASCADE,
  version                int NOT NULL CHECK (version >= 1),
  code                   text NOT NULL,
  type                   text NOT NULL CHECK (type IN ('narration', 'dialogue', 'scene', 'choice', 'clue', 'chapter_end', 'ending')),
  speaker_character_id   uuid REFERENCES story_characters(id) ON DELETE SET NULL,
  scene_id               uuid REFERENCES story_scenes(id) ON DELETE SET NULL,
  text                   text NOT NULL DEFAULT '',
  portrait               text,
  is_entry               boolean NOT NULL DEFAULT false,
  sort_order             int NOT NULL DEFAULT 0,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chapter_id, version, code),
  CONSTRAINT story_nodes_version_fk FOREIGN KEY (chapter_id, version) REFERENCES chapter_versions(chapter_id, version) ON DELETE CASCADE
);
CREATE INDEX story_nodes_chapter_version_idx ON story_nodes (chapter_id, version, sort_order);

-- 节点出口：kind 决定客户端可提交的动作类型（choice / continue=next / interact）
CREATE TABLE story_choices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id          uuid NOT NULL REFERENCES story_nodes(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('choice', 'next', 'interact')),
  code             text NOT NULL,
  label            text NOT NULL DEFAULT '',
  target_node_id   uuid NOT NULL REFERENCES story_nodes(id) ON DELETE RESTRICT,
  sort_order       int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (node_id, kind, code)
);
CREATE INDEX story_choices_node_idx ON story_choices (node_id, sort_order);
CREATE INDEX story_choices_target_idx ON story_choices (target_node_id);

-- 条件：仅服务端求值。owner 为多态引用（node / choice），无法建外键，由应用层保证
CREATE TABLE story_conditions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type  text NOT NULL CHECK (owner_type IN ('node', 'choice')),
  owner_id    uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('variable', 'has_clue', 'relationship', 'chapter_completed')),
  subject     text NOT NULL,
  operator    text NOT NULL CHECK (operator IN ('eq', 'ne', 'gt', 'gte', 'lt', 'lte')),
  value       jsonb NOT NULL DEFAULT 'null'::jsonb,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_conditions_owner_idx ON story_conditions (owner_type, owner_id, sort_order);

-- 效果：仅服务端应用。owner 同上
CREATE TABLE story_effects (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type  text NOT NULL CHECK (owner_type IN ('node', 'choice')),
  owner_id    uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('set_variable', 'add_variable', 'grant_clue', 'change_relationship', 'unlock_ending', 'complete_chapter')),
  subject     text NOT NULL DEFAULT '',
  value       jsonb NOT NULL DEFAULT 'null'::jsonb,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_effects_owner_idx ON story_effects (owner_type, owner_id, sort_order);

-- ───────────────────────── 玩家状态域 ─────────────────────────

CREATE TABLE player_profiles (
  user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  clues_collected    int NOT NULL DEFAULT 0 CHECK (clues_collected >= 0),
  endings_unlocked   int NOT NULL DEFAULT 0 CHECK (endings_unlocked >= 0),
  chapters_completed int NOT NULL DEFAULT 0 CHECK (chapters_completed >= 0),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- 玩家在每个故事中的当前位置（唯一可信位置，advance 以此为基准）
CREATE TABLE player_story_states (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id                 uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  current_chapter_id       uuid REFERENCES story_chapters(id) ON DELETE SET NULL,
  current_chapter_version  int,
  current_node_id          uuid REFERENCES story_nodes(id) ON DELETE SET NULL,
  started_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, story_id)
);
CREATE INDEX player_story_states_node_idx ON player_story_states (current_node_id);

-- 剧情变量：仅服务端事件可写
CREATE TABLE player_variables (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,63}$'),
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- 事件流水：幂等（(user_id, idempotency_key) 唯一）与审计
CREATE TABLE player_event_records (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key  text NOT NULL,
  action_type      text NOT NULL CHECK (action_type IN ('choice', 'continue', 'interact', 'load_save', 'migration', 'save', 'reset')),
  chapter_id       uuid REFERENCES story_chapters(id) ON DELETE SET NULL,
  chapter_version  int,
  node_id          uuid REFERENCES story_nodes(id) ON DELETE SET NULL,
  action_payload   jsonb NOT NULL DEFAULT '{}'::jsonb,
  result           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX player_event_records_user_created_idx ON player_event_records (user_id, created_at DESC);
CREATE INDEX player_event_records_chapter_idx ON player_event_records (user_id, chapter_id, chapter_version);

-- 章节进度：每个（用户, 章节, 版本）一行
CREATE TABLE player_progress (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id       uuid NOT NULL REFERENCES story_chapters(id) ON DELETE CASCADE,
  chapter_version  int NOT NULL CHECK (chapter_version >= 1),
  status           text NOT NULL CHECK (status IN ('in_progress', 'completed')),
  last_node_id     uuid REFERENCES story_nodes(id) ON DELETE SET NULL,
  started_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz,
  UNIQUE (user_id, chapter_id, chapter_version)
);
CREATE INDEX player_progress_user_status_idx ON player_progress (user_id, status);

-- 章节完成记录（不可重复）：统计「已完成章节」的来源
CREATE TABLE player_chapter_records (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_id       uuid NOT NULL REFERENCES story_chapters(id) ON DELETE CASCADE,
  chapter_version  int NOT NULL CHECK (chapter_version >= 1),
  event_id         uuid NOT NULL REFERENCES player_event_records(id) ON DELETE CASCADE,
  completed_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, chapter_id, chapter_version)
);

-- 线索发放：唯一约束即幂等的数据库级保证
CREATE TABLE player_clues (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clue_id          uuid NOT NULL REFERENCES story_clues(id) ON DELETE RESTRICT,
  chapter_id       uuid REFERENCES story_chapters(id) ON DELETE SET NULL,
  chapter_version  int,
  source_node_id   uuid REFERENCES story_nodes(id) ON DELETE SET NULL,
  event_id         uuid NOT NULL REFERENCES player_event_records(id) ON DELETE CASCADE,
  granted_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, clue_id)
);
CREATE INDEX player_clues_user_granted_idx ON player_clues (user_id, granted_at DESC);

CREATE TABLE player_relationships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id  uuid NOT NULL REFERENCES story_characters(id) ON DELETE CASCADE,
  kind          text NOT NULL,
  value         int NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, character_id, kind)
);

CREATE TABLE player_endings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ending_id        uuid NOT NULL REFERENCES story_endings(id) ON DELETE RESTRICT,
  chapter_version  int,
  event_id         uuid NOT NULL REFERENCES player_event_records(id) ON DELETE CASCADE,
  unlocked_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ending_id)
);

-- 存档槽位（1–3）与版本化快照：每次写入追加一行 save_versions，current_version_id 指向最新
CREATE TABLE save_slots (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot                smallint NOT NULL CHECK (slot BETWEEN 1 AND 3),
  name                text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 20),
  origin              text NOT NULL CHECK (origin IN ('cloud', 'local_migration')),
  current_version_id  uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, slot)
);
CREATE INDEX save_slots_user_updated_idx ON save_slots (user_id, updated_at DESC);

CREATE TABLE save_versions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  save_id          uuid NOT NULL REFERENCES save_slots(id) ON DELETE CASCADE,
  version_no       int NOT NULL CHECK (version_no >= 1),
  chapter_id       uuid REFERENCES story_chapters(id) ON DELETE SET NULL,
  chapter_version  int,
  node_id          uuid REFERENCES story_nodes(id) ON DELETE SET NULL,
  variables        jsonb NOT NULL DEFAULT '{}'::jsonb,
  clue_ids         text[] NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (save_id, version_no)
);

ALTER TABLE save_slots
  ADD CONSTRAINT save_slots_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES save_versions(id) ON DELETE SET NULL;

-- 通用幂等键：写接口以 (user_id, key) 唯一；相同键不同请求体 → IDEMPOTENCY_CONFLICT
CREATE TABLE idempotency_keys (
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key             text NOT NULL,
  endpoint        text NOT NULL,
  request_hash    text NOT NULL,
  response_status int,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);

-- ───────────────────────── 内容管理域 ─────────────────────────

-- 修订记录：待作者确认的设定以 pending_author 落库，不进入发布版本
CREATE TABLE content_revisions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type      text NOT NULL CHECK (entity_type IN ('chapter', 'node', 'clue', 'ending', 'character', 'scene', 'relation', 'placeholder')),
  entity_id        text NOT NULL,
  version          int NOT NULL DEFAULT 1 CHECK (version >= 1),
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
  status           text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  author_user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  reviewed_at      timestamptz,
  UNIQUE (entity_type, entity_id, version)
);
CREATE INDEX content_revisions_status_idx ON content_revisions (entity_type, status);

CREATE TABLE publish_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type   text NOT NULL,
  entity_id     text NOT NULL,
  version       int NOT NULL,
  published_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at  timestamptz NOT NULL DEFAULT now(),
  note          text
);
CREATE INDEX publish_records_entity_idx ON publish_records (entity_type, entity_id, version);

-- 管理审计：只追加，不可修改、不可删除
CREATE TABLE admin_audit_logs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id  uuid NOT NULL REFERENCES users(id),
  action         text NOT NULL CHECK (action IN ('create', 'update', 'review', 'publish', 'retire', 'rollback', 'role_change', 'player_data', 'migration_override')),
  entity_type    text NOT NULL,
  entity_id      text,
  before         jsonb,
  after          jsonb,
  request_ip     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_logs_actor_idx ON admin_audit_logs (actor_user_id, created_at DESC);
CREATE INDEX admin_audit_logs_entity_idx ON admin_audit_logs (entity_type, entity_id);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs 为只追加表，禁止 % 操作', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
