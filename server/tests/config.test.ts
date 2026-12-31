/** 生产环境启动守卫：沙盒、支付密钥、数据库传输加密 */
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'

const prodEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  MAIL_PROVIDER: 'webhook',
  MAIL_WEBHOOK_URL: 'https://mail.example.com/send',
  MAIL_WEBHOOK_TOKEN: 'token',
  IP_HASH_SALT: 'salt-1234567890',
}

describe('生产环境守卫', () => {
  it('默认必须加密连接数据库：DATABASE_SSL=disable 直接启动失败', () => {
    expect(() => loadConfig({ ...prodEnv, DATABASE_SSL: 'disable' })).toThrow(/DATABASE_SSL=disable/)
    expect(() => loadConfig({ ...prodEnv, DATABASE_SSL: 'disable', DATABASE_PRIVATE_NETWORK: '0' })).toThrow(
      /DATABASE_SSL=disable/,
    )
  })

  it('自建数据库与应用同处私有网络时，显式声明后允许明文连接', () => {
    const config = loadConfig({
      ...prodEnv,
      DATABASE_SSL: 'disable',
      DATABASE_PRIVATE_NETWORK: '1',
    })
    expect(config.DATABASE_SSL).toBe('disable')
    expect(config.DATABASE_PRIVATE_NETWORK).toBe('1')
  })

  it('require / verify-full 不受私有网络开关影响；非生产环境默认不拦截', () => {
    expect(() => loadConfig({ ...prodEnv, DATABASE_SSL: 'require' })).not.toThrow()
    expect(() => loadConfig({ ...prodEnv, DATABASE_SSL: 'verify-full', DATABASE_PRIVATE_NETWORK: '1' })).not.toThrow()
    expect(() => loadConfig({ NODE_ENV: 'development', DATABASE_SSL: 'disable' })).not.toThrow()
  })
})
