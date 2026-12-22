import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import type { ScryptOptions } from 'node:crypto'

const scrypt = (password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key)))
  })

/** scrypt 参数：N=2^15、r=8、p=1、64 字节输出（Node 20 内置，无需原生依赖） */
const SCRYPT_N = 32768
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEYLEN = 64
const SCRYPT_MAXMEM = 64 * 1024 * 1024

export const newId = (): string => randomUUID()

/** 会话令牌：256 位高熵随机，base64url；服务端只存其 SHA-256 */
export const newSessionToken = (): string => randomBytes(32).toString('base64url')

/** 邮箱验证码：6 位数字，crypto 随机 */
export const newVerificationCode = (): string => {
  const n = randomBytes(4).readUInt32BE(0) % 1_000_000
  return n.toString().padStart(6, '0')
}

export const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex')

export const hashToken = sha256

/** 密码哈希：scrypt + 独立随机盐，格式 scrypt$N$r$p$salt$hash */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await scrypt(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  })
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$')
}

/**
 * 校验密码。
 *
 * 参数与摘要长度一律以本文件的常量为准，不采信库里存的字符串：
 * - N/r/p 若被篡改成超大值，scrypt 会申请巨额内存（一次校验即可拖垮进程）；
 * - 摘要长度若被当作 keylen，截断的摘要会退化成"更弱但仍然通过"的比较。
 *
 * 盐为空或摘要长度不符时直接判定失败（fail-closed）：
 * 若按摘要实际长度派生密钥，空摘要会得到空密钥，恒定时间比较会判定相等，
 * 也就是"任意密码都能通过"。
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  if (Number(parts[1]) !== SCRYPT_N || Number(parts[2]) !== SCRYPT_R || Number(parts[3]) !== SCRYPT_P) {
    return false
  }
  const salt = Buffer.from(parts[4], 'base64url')
  const expected = Buffer.from(parts[5], 'base64url')
  if (salt.length === 0 || expected.length !== SCRYPT_KEYLEN) return false
  const derived = await scrypt(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  })
  return timingSafeEqual(derived, expected)
}

/** 恒定时间比较（用于令牌、验证码等短字符串） */
export const safeEqual = (a: string, b: string): boolean => {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

/** 邮箱脱敏：r***r@example.com（日志与接口回显用） */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at <= 0) return '***'
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  const head = local[0]
  const tail = local.length > 1 ? local[local.length - 1] : ''
  return `${head}***${tail}@${domain}`
}

/** 规范化 JSON：键排序，保证同一内容的指纹稳定 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}

/** 去除控制字符并裁剪到上限（存档名等自由文本） */
export function sanitizeText(input: string, maxLength: number): string {
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return [...cleaned].slice(0, maxLength).join('')
}
