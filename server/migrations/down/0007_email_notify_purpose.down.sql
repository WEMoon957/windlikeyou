-- 0007_email_notify_purpose.down.sql：恢复原用途约束
ALTER TABLE email_verification_tokens
  DROP CONSTRAINT IF EXISTS email_verification_tokens_purpose_check;

ALTER TABLE email_verification_tokens
  ADD CONSTRAINT email_verification_tokens_purpose_check CHECK (purpose IN ('register', 'bind'));
