-- 0004_historical_event_media.sql：历史大事件卷首插画
-- 约定沿用 0003：只存相对站点根目录的图片路径，不存外链；
-- 三列要么全空（无图），要么有图且有替代文本（无障碍），由 CHECK 约束保证；题注可空。
-- 三列均可空，历史条目无需回填。

ALTER TABLE historical_events
  ADD COLUMN image         text,
  ADD COLUMN image_alt     text,
  ADD COLUMN image_caption text;

ALTER TABLE historical_events
  ADD CONSTRAINT historical_events_image_alt_chk CHECK (
    (image IS NULL AND image_alt IS NULL AND image_caption IS NULL)
    OR (image IS NOT NULL AND btrim(image) <> '' AND image_alt IS NOT NULL AND btrim(image_alt) <> '')
  );
