-- 0005_p0_integrity_fixes.down.sql：恢复旧约束
-- 审计表可能有已删除用户的 UUID，回滚时以 NOT VALID 恢复外键：不阻断历史孤儿行，但约束后续写入。
ALTER TABLE admin_audit_logs
  ADD CONSTRAINT admin_audit_logs_actor_user_id_fkey
  FOREIGN KEY (actor_user_id) REFERENCES users(id) NOT VALID;

ALTER TABLE migration_records
  DROP CONSTRAINT IF EXISTS migration_records_user_idempotency_key_key;

ALTER TABLE migration_records
  ADD CONSTRAINT migration_records_idempotency_key_key UNIQUE (idempotency_key);
