-- 0005_p0_integrity_fixes.sql：迁移幂等隔离与审计外键修复
-- 1) 迁移记录的幂等键改为按用户隔离：同一份本地数据可以被不同账号各自迁移，
--    后提交者不得覆盖先提交者的记录或读取到对方的 migrationId。
ALTER TABLE migration_records
  DROP CONSTRAINT IF EXISTS migration_records_idempotency_key_key;

ALTER TABLE migration_records
  ADD CONSTRAINT migration_records_user_idempotency_key_key UNIQUE (user_id, idempotency_key);

-- 2) 审计日志只追加且保存 actor UUID 快照，不设到 users 的外键：
--    迁移覆盖等玩家行为也会写审计，外键会阻断 DELETE /me（账号注销/游客清空）。
ALTER TABLE admin_audit_logs
  DROP CONSTRAINT IF EXISTS admin_audit_logs_actor_user_id_fkey;
