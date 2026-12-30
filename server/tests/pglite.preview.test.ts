import { describe, expect, it } from 'vitest'
import { loadConfig, loadPglitePreviewConfig } from '../src/config'

describe('ZCode 单进程预览配置', () => {
  it('生产环境变量不会使独立预览入口要求外部数据库', () => {
    const config = loadPglitePreviewConfig({ NODE_ENV: 'production' })
    expect(config.isProduction).toBe(true)
    expect(config.NODE_ENV).toBe('production')
    expect(config.MAIL_PROVIDER).toBe('log')
    expect(config.SESSION_COOKIE_SECURE).toBe('always')
    expect(config.SESSION_TOKEN_IN_BODY).toBe('0')
  })
  it('预览不接受不安全 cookie、明文令牌、邮件网关覆盖', () => {
    const config = loadPglitePreviewConfig({
      SESSION_COOKIE_SECURE: 'never', SESSION_TOKEN_IN_BODY: '1', MAIL_PROVIDER: 'webhook',
    })
    expect(config.SESSION_COOKIE_SECURE).toBe('always')
    expect(config.SESSION_TOKEN_IN_BODY).toBe('0')
    expect(config.MAIL_PROVIDER).toBe('log')
  })
  it('常规生产入口仍严格要求真实数据库与邮件通道', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('DATABASE_URL')
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://example.invalid/db' })).toThrow('MAIL_PROVIDER')
  })
})
