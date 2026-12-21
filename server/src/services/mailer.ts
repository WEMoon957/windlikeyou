import type { Config } from '../config'
import type { Logger } from '../logger'
import { maskEmail } from '../utils/crypto'

export interface Mail {
  to: string
  subject: string
  text: string
}

export interface Mailer {
  send(mail: Mail): Promise<void>
}

/**
 * 开发/测试用发件箱：把邮件留在内存里，日志只记录脱敏后的收件人与主题。
 * 生产环境禁止使用（loadConfig 会拒绝 MAIL_PROVIDER=log）。
 */
export function createOutboxMailer(logger: Logger): Mailer & { outbox: Mail[] } {
  const outbox: Mail[] = []
  return {
    outbox,
    async send(mail) {
      outbox.push(mail)
      logger.info({ msg: 'mail queued (outbox)', to: maskEmail(mail.to), subject: mail.subject })
    },
  }
}

/** 邮件网关适配器：把邮件 POST 给外部发信服务（具体服务商待采购后对接） */
export function createWebhookMailer(url: string, token: string, from: string): Mailer {
  return {
    async send(mail) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ from, to: mail.to, subject: mail.subject, text: mail.text }),
      })
      if (!res.ok) throw new Error(`邮件网关返回 ${res.status}`)
    },
  }
}

export function createMailer(config: Config, logger: Logger): Mailer {
  if (config.MAIL_PROVIDER === 'webhook') {
    if (!config.MAIL_WEBHOOK_URL || !config.MAIL_WEBHOOK_TOKEN) {
      throw new Error('MAIL_PROVIDER=webhook 需要 MAIL_WEBHOOK_URL 与 MAIL_WEBHOOK_TOKEN')
    }
    return createWebhookMailer(config.MAIL_WEBHOOK_URL, config.MAIL_WEBHOOK_TOKEN, config.MAIL_FROM)
  }
  return createOutboxMailer(logger)
}
