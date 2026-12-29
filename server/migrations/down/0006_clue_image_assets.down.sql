-- 0006_clue_image_assets.down.sql：移除线索配图字段
ALTER TABLE story_clues
  DROP COLUMN IF EXISTS image_asset_id;
