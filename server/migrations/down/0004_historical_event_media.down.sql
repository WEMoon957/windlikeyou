-- 0004_historical_event_media.down.sql：撤回卷首插画三列与约束（不触碰历史事件正文）
ALTER TABLE historical_events DROP CONSTRAINT IF EXISTS historical_events_image_alt_chk;

ALTER TABLE historical_events
  DROP COLUMN IF EXISTS image_caption,
  DROP COLUMN IF EXISTS image_alt,
  DROP COLUMN IF EXISTS image;
