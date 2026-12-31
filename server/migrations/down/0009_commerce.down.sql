-- 0009_commerce.down.sql：回滚商业化底座
-- 注意：会删除订单、权益、兑换码、签到与埋点数据，执行前请先备份。

DROP TABLE IF EXISTS notify_campaigns;
ALTER TABLE users DROP COLUMN IF EXISTS notify_subscribed_at;
ALTER TABLE users DROP COLUMN IF EXISTS notify_opt_in;

DROP TABLE IF EXISTS telemetry_events;
DROP TABLE IF EXISTS player_checkins;
DROP TABLE IF EXISTS redeem_redemptions;
DROP TABLE IF EXISTS redeem_codes;
DROP TABLE IF EXISTS player_entitlement_grants;
DROP TABLE IF EXISTS player_entitlements;
DROP TABLE IF EXISTS payment_events;
DROP TABLE IF EXISTS commerce_orders;
DROP TABLE IF EXISTS commerce_products;

ALTER TABLE admin_audit_logs DROP CONSTRAINT IF EXISTS admin_audit_logs_action_check;
ALTER TABLE admin_audit_logs ADD CONSTRAINT admin_audit_logs_action_check
  CHECK (action IN ('create', 'update', 'review', 'publish', 'retire', 'rollback', 'role_change',
                    'player_data', 'migration_override'));
