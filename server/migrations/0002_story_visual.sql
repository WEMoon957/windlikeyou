-- 0002_story_visual.sql：剧情来源标记、节点视觉、资产注册表与引用列
-- 约定沿用 0001：枚举用 text + CHECK；内容域软删除；不写 CREATE INDEX CONCURRENTLY（迁移在事务内执行）。

-- 1. 节点：来源（正史 / 游戏原创）、审核状态、视觉配置（只存 assetId，不存文件路径）
ALTER TABLE story_nodes
  ADD COLUMN origin text NOT NULL DEFAULT 'canon' CHECK (origin IN ('canon', 'original')),
  ADD COLUMN status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  ADD COLUMN visual jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. 选项：来源标记
ALTER TABLE story_choices
  ADD COLUMN origin text NOT NULL DEFAULT 'canon' CHECK (origin IN ('canon', 'original'));

-- 3. 条件归属扩展到章节（章节解锁条件）
ALTER TABLE story_conditions DROP CONSTRAINT IF EXISTS story_conditions_owner_type_check;
ALTER TABLE story_conditions
  ADD CONSTRAINT story_conditions_owner_type_check CHECK (owner_type IN ('node', 'choice', 'chapter'));

-- 4. 修订记录扩展到资产与选项
ALTER TABLE content_revisions DROP CONSTRAINT IF EXISTS content_revisions_entity_type_check;
ALTER TABLE content_revisions
  ADD CONSTRAINT content_revisions_entity_type_check
  CHECK (entity_type IN ('chapter', 'node', 'clue', 'ending', 'character', 'scene', 'relation', 'placeholder', 'asset', 'choice'));

-- 5. 资产注册表：asset_id 为对外唯一标识；文件路径与尺寸只在库内，不随节点下发
CREATE TABLE game_assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id      text NOT NULL UNIQUE,
  asset_type    text NOT NULL CHECK (asset_type IN ('background', 'character', 'illustration', 'item', 'clue', 'chapter_cover', 'ending', 'ui')),
  name          text,
  description   text,
  file_path     text,
  width         int,
  height        int,
  version       int NOT NULL DEFAULT 1 CHECK (version >= 1),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'approved', 'published', 'archived')),
  character_id  uuid REFERENCES story_characters(id) ON DELETE SET NULL,
  scene_id      uuid REFERENCES story_scenes(id) ON DELETE SET NULL,
  story_id      uuid REFERENCES stories(id) ON DELETE CASCADE,
  chapter_id    uuid REFERENCES story_chapters(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX game_assets_status_idx ON game_assets (status) WHERE deleted_at IS NULL;
CREATE INDEX game_assets_type_idx ON game_assets (asset_type) WHERE deleted_at IS NULL;
CREATE INDEX game_assets_character_idx ON game_assets (character_id) WHERE character_id IS NOT NULL;
CREATE INDEX game_assets_scene_idx ON game_assets (scene_id) WHERE scene_id IS NOT NULL;
CREATE INDEX game_assets_story_idx ON game_assets (story_id) WHERE story_id IS NOT NULL;
CREATE INDEX game_assets_chapter_idx ON game_assets (chapter_id) WHERE chapter_id IS NOT NULL;

-- 6. 资产版本历史：替换图片时追加一行，版本号与主表保持一致
CREATE TABLE game_asset_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id    uuid NOT NULL REFERENCES game_assets(id) ON DELETE CASCADE,
  version     int NOT NULL CHECK (version >= 1),
  file_path   text,
  width       int,
  height      int,
  status      text,
  note        text,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, version)
);
CREATE INDEX game_asset_versions_asset_idx ON game_asset_versions (asset_id, version DESC);

-- 7. 引用列：用于引用检查与缺失检测（全部可空）
ALTER TABLE story_chapters   ADD COLUMN cover_asset_id text;
ALTER TABLE story_scenes     ADD COLUMN background_asset_id text;
ALTER TABLE story_clues      ADD COLUMN image_asset_id text;
ALTER TABLE story_endings    ADD COLUMN illustration_asset_id text;
ALTER TABLE story_characters ADD COLUMN portrait_asset_id text;

CREATE INDEX story_chapters_cover_asset_idx ON story_chapters (cover_asset_id) WHERE cover_asset_id IS NOT NULL;
CREATE INDEX story_scenes_background_asset_idx ON story_scenes (background_asset_id) WHERE background_asset_id IS NOT NULL;
CREATE INDEX story_clues_image_asset_idx ON story_clues (image_asset_id) WHERE image_asset_id IS NOT NULL;
CREATE INDEX story_endings_illustration_asset_idx ON story_endings (illustration_asset_id) WHERE illustration_asset_id IS NOT NULL;
CREATE INDEX story_characters_portrait_asset_idx ON story_characters (portrait_asset_id) WHERE portrait_asset_id IS NOT NULL;
