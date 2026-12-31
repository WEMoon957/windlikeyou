import { z } from 'zod'

/**
 * 服务端配置：只从环境变量注入（部署平台 execution_config.runtime.environment）。
 * 任何密钥都不得写入源码、构建产物或前端。
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  /** PostgreSQL 连接串；测试与本地模拟可缺省（由调用方注入数据库实例） */
  DATABASE_URL: z.string().min(1).optional(),
  /** disable：仅本地模拟或同私有网络自建库；require：加密但不校验证书；verify-full：校验证书 */
  DATABASE_SSL: z.enum(['disable', 'require', 'verify-full']).default('require'),
  /**
   * 自建数据库与应用同机 / 同私有网络时置 1：允许生产环境使用 DATABASE_SSL=disable。
   * 默认 0 —— 生产环境缺少传输加密会直接启动失败（fail-closed）。
   * 跨主机或跨公网时不要开启：应保持 DATABASE_SSL=require 并配置证书。
   */
  DATABASE_PRIVATE_NETWORK: z.enum(['0', '1']).default('0'),
  /** 连接池上限：函数多实例 + 托管数据库连接数限制，刻意保持很小 */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  SESSION_COOKIE_NAME: z.string().min(1).default('qf_game_session'),
  /** 会话 Cookie 的 SameSite：跨源部署（独立 API 方案）需要 none，none 必须同时带 Secure */
  SESSION_COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  /** 会话 Cookie 的 Secure：auto=按请求判定（生产恒为真），always/never 强制 */
  SESSION_COOKIE_SECURE: z.enum(['auto', 'always', 'never']).default('auto'),
  /**
   * 是否在响应体里下发会话令牌（独立 API 备用方案）：
   * 跨站场景下浏览器可能拒收会话 Cookie，此时前端改用 Authorization: Bearer。
   * 令牌一旦进入响应体就可被脚本读取，因此默认关闭，只在确有必要时开启。
   */
  SESSION_TOKEN_IN_BODY: z.enum(['0', '1']).default('0'),
  SESSION_TTL_GUEST_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SESSION_TTL_ACCOUNT_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** 额外允许的写请求来源（逗号分隔）；同域部署留空即可 */
  ALLOWED_ORIGINS: z.string().default(''),
  TRUST_PROXY: z.enum(['0', '1']).default('1'),
  /** log：仅开发/测试（把邮件写入日志与内存发件箱）；webhook：转发到邮件网关 */
  MAIL_PROVIDER: z.enum(['log', 'webhook']).default('log'),
  MAIL_WEBHOOK_URL: z.string().url().optional(),
  MAIL_WEBHOOK_TOKEN: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(1).default('枫国纪事 <no-reply@example.invalid>'),
  /** IP 哈希盐；缺省时每次启动随机生成（仅用于限流与审计，不要求跨重启稳定） */
  IP_HASH_SALT: z.string().min(8).optional(),
  RATE_LIMIT_ENABLED: z.enum(['0', '1']).default('1'),
  /** 是否信任平台注入的 x-request-ip 头（网关不覆盖该头时应设为 0，避免客户端伪造绕过限流） */
  TRUST_REQUEST_IP_HEADER: z.enum(['0', '1']).default('1'),
  /** 资产文件根目录；配置后才会做文件存在性检查（缺失检测的 fileChecked） */
  ASSETS_DIR: z.string().min(1).optional(),

  /* ───────── 商业化（支付） ───────── */
  /** none：未接入支付渠道（购买接口返回 PAYMENT_UNAVAILABLE，权益与兑换码仍可用）；webhook：自建/聚合收银台回调 */
  PAYMENT_PROVIDER: z.enum(['none', 'webhook']).default('none'),
  /** 支付回调签名密钥（HMAC-SHA256）；PAYMENT_PROVIDER=webhook 时必填 */
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** 回调时间戳容忍窗口（秒）：超出即拒绝，防重放 */
  PAYMENT_WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  /** 收银台地址模板，可含 {orderId} / {amount} / {currency} 占位符；缺省时由运营线下发起收款 */
  PAYMENT_CHECKOUT_URL: z.string().url().optional(),
  /**
   * 沙盒模式：把未发布商品也视作可购买，并开放模拟支付接口。
   * 仅用于开发 / 测试 / 演示；生产环境开启会在启动时直接失败（fail-closed）。
   */
  COMMERCE_SANDBOX: z.enum(['0', '1']).default('0'),
  /** 埋点上报开关：关闭时上报接口接受但不落库 */
  TELEMETRY_ENABLED: z.enum(['0', '1']).default('1'),
})

export type Config = z.infer<typeof EnvSchema> & {
  allowedOrigins: string[]
  isProduction: boolean
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = EnvSchema.parse(env)
  const isProduction = parsed.NODE_ENV === 'production'

  // 生产环境必须具备真实数据库与真实邮件通道，否则启动即失败（拒绝"假装可用"）
  if (isProduction) {
    if (!parsed.DATABASE_URL) throw new Error('生产环境缺少 DATABASE_URL')
    if (parsed.DATABASE_SSL === 'disable' && parsed.DATABASE_PRIVATE_NETWORK !== '1') {
      throw new Error(
        '生产环境禁止 DATABASE_SSL=disable（自建数据库与应用同处私有网络时，需显式设置 DATABASE_PRIVATE_NETWORK=1）',
      )
    }
    if (parsed.MAIL_PROVIDER === 'log') throw new Error('生产环境禁止 MAIL_PROVIDER=log（邮件服务尚未配置）')
    if (parsed.MAIL_PROVIDER === 'webhook' && (!parsed.MAIL_WEBHOOK_URL || !parsed.MAIL_WEBHOOK_TOKEN)) {
      throw new Error('MAIL_PROVIDER=webhook 需要 MAIL_WEBHOOK_URL 与 MAIL_WEBHOOK_TOKEN')
    }
  }

  // 沙盒与模拟支付绝不能进生产：一旦开启，任何人都能免费拿到付费权益
  if (isProduction && parsed.COMMERCE_SANDBOX === '1') {
    throw new Error('生产环境禁止 COMMERCE_SANDBOX=1（沙盒会开放模拟支付）')
  }

  if (parsed.PAYMENT_PROVIDER === 'webhook' && !parsed.PAYMENT_WEBHOOK_SECRET) {
    throw new Error('PAYMENT_PROVIDER=webhook 需要 PAYMENT_WEBHOOK_SECRET')
  }

  // SameSite=None 的 Cookie 没有 Secure 会被浏览器直接丢弃，等于会话失效
  if (parsed.SESSION_COOKIE_SAME_SITE === 'none' && parsed.SESSION_COOKIE_SECURE === 'never') {
    throw new Error('SESSION_COOKIE_SAME_SITE=none 要求 SESSION_COOKIE_SECURE 不为 never')
  }

  return {
    ...parsed,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    isProduction,
  }
}
