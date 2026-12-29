-- 0006_clue_image_assets.sql：线索配图字段
-- 线索此前只有文字，没有关联插画资产，HTTP 模式的线索档案拿不到图。
ALTER TABLE story_clues
  ADD COLUMN IF NOT EXISTS image_asset_id text;
