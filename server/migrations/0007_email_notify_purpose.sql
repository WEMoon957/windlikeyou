-- 0007_email_notify_purpose.sql：邮箱通知冷却占位
-- 已注册邮箱的“账号提示”通知邮件也需要 60 秒冷却，否则可以反复轰炸该邮箱。
-- 用独立 purpose 记录通知占位，避免与真实验证码（register / bind）混淆。
ALTER TABLE email_verification_tokens
  DROP CONSTRAINT IF EXISTS email_verification_tokens_purpose_check;

ALTER TABLE email_verification_tokens
  ADD CONSTRAINT email_verification_tokens_purpose_check CHECK (purpose IN ('register', 'bind', 'notify'));
