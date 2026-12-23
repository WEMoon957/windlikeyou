-- 0003_historical_events.sql：历史大事件档案表
-- 约定沿用 0001/0002：主键 uuid；事件日期用 date（无时区，公历）；时间 timestamptz（UTC）；
-- 分类与级别为数据驱动文本，不设 CHECK 便于扩展；发布状态与事件阶段用 text + CHECK；内容域软删除。

CREATE TABLE historical_events (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                    text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title                   text NOT NULL,
  event_date              date NOT NULL,
  category                text NOT NULL,
  importance              text NOT NULL,
  summary                 text NOT NULL DEFAULT '',
  content                 text NOT NULL DEFAULT '',
  historical_significance text NOT NULL DEFAULT '',
  related_characters      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(related_characters) = 'array'),
  related_event_ids       text[] NOT NULL DEFAULT '{}',
  event_status            text NOT NULL DEFAULT 'occurred' CHECK (event_status IN ('occurred', 'ongoing', 'upcoming')),
  status                  text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  deleted_at              timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX historical_events_status_date_idx ON historical_events (status, event_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX historical_events_date_idx ON historical_events (event_date DESC);
CREATE INDEX historical_events_category_idx ON historical_events (category);
