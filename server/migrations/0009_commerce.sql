-- 0009_commerce.sql：商业化底座（商品 / 订单 / 支付事件 / 权益 / 兑换码）+ 留存（每日签到）+ 数据（埋点事件）
-- 设计约束：
--   * 价格一律以服务端商品目录为准，客户端不得传金额；
--   * 权益与订单在同一事务内发放，支付事件按 (provider, event_id) 幂等；
--   * 玩家数据表全部挂在 users 上，随注销级联删除；
--   * 章节是否收费由「是否存在已发布的章节商品」决定——没有商品即免费（向后兼容）。

-- ───────────────────────── 商品目录 ─────────────────────────
-- 由 src/game/content/products.ts 种子灌入（与技能同一条种子链路），按 code 幂等 upsert。
CREATE TABLE commerce_products (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{2,63}$'),
  kind          text NOT NULL CHECK (kind IN ('chapter', 'membership', 'support')),
  title         text NOT NULL,
  description   text NOT NULL DEFAULT '',
  price_cents   int NOT NULL CHECK (price_cents >= 0),
  currency      text NOT NULL DEFAULT 'CNY' CHECK (currency ~ '^[A-Z]{3}$'),
  chapter_code  text,
  duration_days int CHECK (duration_days IS NULL OR duration_days > 0),
  status        text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  sort_order    int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commerce_products_kind_fields CHECK (
    (kind = 'chapter' AND chapter_code IS NOT NULL)
    OR (kind = 'membership' AND duration_days IS NOT NULL)
    OR (kind = 'support')
  )
);
CREATE INDEX commerce_products_status_idx ON commerce_products (status, sort_order, code);
-- 同一章节最多一个在售商品，避免出现两个价格
CREATE UNIQUE INDEX commerce_products_chapter_key
  ON commerce_products (chapter_code)
  WHERE kind = 'chapter' AND status <> 'retired';

-- ───────────────────────── 订单 ─────────────────────────
CREATE TABLE commerce_orders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_code text NOT NULL REFERENCES commerce_products(code) ON DELETE RESTRICT,
  product_kind text NOT NULL CHECK (product_kind IN ('chapter', 'membership', 'support')),
  amount_cents int NOT NULL CHECK (amount_cents >= 0),
  currency     text NOT NULL,
  status       text NOT NULL CHECK (status IN ('created', 'paid', 'expired', 'cancelled')),
  provider     text NOT NULL CHECK (provider IN ('none', 'sandbox', 'webhook')),
  provider_ref text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  paid_at      timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commerce_orders_user_created_idx ON commerce_orders (user_id, created_at DESC);
CREATE INDEX commerce_orders_status_expires_idx ON commerce_orders (status, expires_at);
CREATE INDEX commerce_orders_paid_at_idx ON commerce_orders (paid_at DESC) WHERE status = 'paid';
CREATE UNIQUE INDEX commerce_orders_provider_ref_key
  ON commerce_orders (provider, provider_ref)
  WHERE provider_ref IS NOT NULL;

-- 支付事件：webhook 重放保护（同一 provider + event_id 只处理一次）
CREATE TABLE payment_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider     text NOT NULL,
  event_id     text NOT NULL,
  order_id     uuid REFERENCES commerce_orders(id) ON DELETE SET NULL,
  payload_hash text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

-- ───────────────────────── 玩家权益 ─────────────────────────
-- chapter：永久解锁某章；membership：会员到期时间（续费顺延）；supporter：支持者徽章
CREATE TABLE player_entitlements (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('chapter', 'membership', 'supporter')),
  code       text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  source     text NOT NULL CHECK (source IN ('order', 'redeem', 'grant')),
  order_id   uuid REFERENCES commerce_orders(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, code)
);
CREATE INDEX player_entitlements_user_idx ON player_entitlements (user_id, kind);

-- 权益发放流水：一笔订单（或一次兑换）一条记录。
-- 权益行是「当前结果」，流水是「来源」：退款只作废对应订单的流水，再按剩余流水重算权益，
-- 不会出现「退新单把历史时长一起收走」或「退旧单却留下已退时长」。
CREATE TABLE player_entitlement_grants (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id   uuid REFERENCES commerce_orders(id) ON DELETE CASCADE,
  source     text NOT NULL CHECK (source IN ('order', 'redeem')),
  kind       text NOT NULL CHECK (kind IN ('chapter', 'membership', 'supporter')),
  code       text NOT NULL,
  days       int CHECK (days IS NULL OR days > 0),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX player_entitlement_grants_user_idx ON player_entitlement_grants (user_id, kind, code);
-- 一笔订单最多一条发放流水：重复入账不会重复发放
CREATE UNIQUE INDEX player_entitlement_grants_order_key
  ON player_entitlement_grants (order_id)
  WHERE order_id IS NOT NULL;

-- ───────────────────────── 兑换码 ─────────────────────────
-- 只存哈希；明文只在创建响应里出现一次
CREATE TABLE redeem_codes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash    text NOT NULL UNIQUE,
  product_code text NOT NULL REFERENCES commerce_products(code) ON DELETE RESTRICT,
  max_uses     int NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  used_count   int NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at   timestamptz,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  note         text,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX redeem_codes_product_idx ON redeem_codes (product_code);

CREATE TABLE redeem_redemptions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id    uuid NOT NULL REFERENCES redeem_codes(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code_id, user_id)
);

-- ───────────────────────── 每日签到 ─────────────────────────
CREATE TABLE player_checkins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checkin_date  date NOT NULL,
  streak        int NOT NULL CHECK (streak >= 1),
  reward_code   text NOT NULL,
  reward_amount int NOT NULL CHECK (reward_amount >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, checkin_date)
);
CREATE INDEX player_checkins_user_date_idx ON player_checkins (user_id, checkin_date DESC);

-- ───────────────────────── 章节更新邮件提醒（留存） ─────────────────────────
-- 只有账号能订阅（游客没有邮箱）；邮件走既有邮件通道
ALTER TABLE users ADD COLUMN notify_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN notify_subscribed_at timestamptz;

-- 群发记录：谁在什么时候发了什么、发给多少人、成功失败各多少（只追加，不修改）
CREATE TABLE notify_campaigns (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chapter_code text,
  subject      text NOT NULL,
  body         text NOT NULL,
  recipients   int NOT NULL DEFAULT 0,
  sent_count   int NOT NULL DEFAULT 0,
  failed_count int NOT NULL DEFAULT 0,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notify_campaigns_created_idx ON notify_campaigns (created_at DESC);

-- ───────────────────────── 埋点事件 ─────────────────────────
-- 不存任何身份字段：user_id 取自会话（可为空），visitor_hash 是加盐 IP 哈希（与限流同一口径）
CREATE TABLE telemetry_events (
  id           bigserial PRIMARY KEY,
  visitor_hash text NOT NULL,
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  event_name   text NOT NULL CHECK (event_name ~ '^[a-z][a-z0-9_]{1,63}$'),
  chapter_code text,
  props        jsonb NOT NULL DEFAULT '{}'::jsonb,
  client_ts    timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telemetry_events_created_idx ON telemetry_events (created_at DESC);
CREATE INDEX telemetry_events_name_created_idx ON telemetry_events (event_name, created_at DESC);
CREATE INDEX telemetry_events_visitor_created_idx ON telemetry_events (visitor_hash, created_at DESC);

-- 审计动作扩展：兑换码创建与权益发放（沿用只追加表）
ALTER TABLE admin_audit_logs DROP CONSTRAINT IF EXISTS admin_audit_logs_action_check;
ALTER TABLE admin_audit_logs ADD CONSTRAINT admin_audit_logs_action_check
  CHECK (action IN ('create', 'update', 'review', 'publish', 'retire', 'rollback', 'role_change',
                    'player_data', 'migration_override', 'create_redeem_code', 'grant_entitlement'));
