/**
 * 部署后冒烟脚本：在后端上线后、前端切换 http 模式前/后，用一条命令确认关键链路可用。
 *
 * 用法：npm run server:smoke -- [baseUrl] [--json]
 * - baseUrl 缺省读取环境变量 SMOKE_BASE_URL，再缺省为 http://127.0.0.1:8000
 * - 输出三态：通过 / 提示 / 失败；任何一项「失败」时进程以非零码退出
 *
 * 安全约定：不打印任何凭证；会话 Cookie 只在内存里流转，不写文件。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type SmokeStatus = 'pass' | 'warn' | 'fail'

export interface SmokeCheck {
  id: string
  name: string
  method: string
  path: string
  status: SmokeStatus
  message: string
  details?: Record<string, unknown>
}

export interface SmokeRequestInit {
  body?: unknown
  headers?: Record<string, string>
  /** Idempotency-Key 请求头 */
  key?: string
  /** 不带会话（用于签发新会话或验证匿名接口） */
  anonymous?: boolean
}

export interface SmokeResponse {
  status: number
  headers: Headers
  body?: unknown
  text?: string
}

export type SmokeRequest = (
  method: string,
  path: string,
  init?: SmokeRequestInit,
) => Promise<SmokeResponse>

export interface SmokeDeps {
  baseUrl: string
  /** 可注入的请求实现；缺省用基于 fetch 的 HTTP 客户端 */
  request?: SmokeRequest
  /** 单次请求超时（毫秒），仅默认 HTTP 客户端使用 */
  timeoutMs?: number
  /**
   * 期望的前端构建模式（首页里的 <meta name="qf-api-mode">）。
   * 设置后与实际不符即判失败：切流前最常见的事故就是忘记设 VITE_GAME_API_MODE=http，
   * 站点静默退回 local 模式——数据只存本机、埋点没有服务端可写，而且没有任何报错。
   */
  expectApiMode?: 'http' | 'local'
}

export interface SmokeResult {
  baseUrl: string
  /** 无任何「失败」项时为 true */
  ok: boolean
  summary: { total: number; pass: number; warn: number; fail: number }
  checks: SmokeCheck[]
  notes: string[]
  startedAt: string
  durationMs: number
}

export const DEFAULT_BASE_URL = 'http://127.0.0.1:8000'
export const TELEMETRY_NOTE =
  '冒烟会尝试向服务端写入一条 page_view 埋点（props.smoke = \'1\'）；写入成功时会在服务端留下该记录。'

type JsonRecord = Record<string, unknown>

const asRecord = (value: unknown): JsonRecord | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null

const errorCodeOf = (res: SmokeResponse): string | undefined => {
  const err = asRecord(asRecord(res.body)?.error)
  return typeof err?.code === 'string' ? err.code : undefined
}

/** 从 Set-Cookie 里取出第一条 name=value（绝不输出到结果或日志） */
export const extractSessionCookie = (headers: Headers): string | null => {
  const raw = headers.get('set-cookie')
  if (!raw) return null
  const first = raw.split(/,(?=\s*[^;=\s]+=)/)[0]
  const pair = first.split(';')[0].trim()
  return pair.includes('=') && !pair.startsWith('=') ? pair : null
}

const describeError = (err: unknown): string => {
  if (err instanceof Error) {
    const cause = (err as Error & { cause?: unknown }).cause
    const code =
      cause && typeof cause === 'object' && 'code' in cause
        ? String((cause as { code: unknown }).code)
        : ''
    return code && !err.message.includes(code) ? `${err.message}（${code}）` : err.message
  }
  return String(err)
}

/** 从首页 HTML 里读出构建期写入的模式标记（local / http）；没有则返回 null */
export const parseApiMode = (html: string | undefined): string | null => {
  if (!html) return null
  const match = /<meta\s+name=["']qf-api-mode["']\s+content=["']([a-z]+)["']/i.exec(html)
  return match ? match[1].toLowerCase() : null
}

const isHtmlResponse = (res: SmokeResponse): boolean => {
  const contentType = res.headers?.get('content-type') ?? ''
  if (contentType.toLowerCase().includes('text/html')) return true
  return typeof res.text === 'string' && res.text.trimStart().startsWith('<')
}

/** 默认 HTTP 客户端：baseUrl + 相对路径，自动带 JSON 体与幂等键；网络错误原样抛出由 runSmoke 转成失败项 */
export function createHttpRequest(baseUrl: string, timeoutMs = 10_000): SmokeRequest {
  const base = baseUrl.replace(/\/+$/, '')
  return async (method, requestPath, init = {}) => {
    const headers: Record<string, string> = { ...(init.headers ?? {}) }
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    if (init.key) headers['idempotency-key'] = init.key

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetch(`${base}${requestPath}`, {
        method,
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      })
      const text = await res.text()
      let body: unknown = null
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        body = null
      }
      return { status: res.status, headers: res.headers, body, text }
    } finally {
      clearTimeout(timer)
    }
  }
}

const newIdempotencyKey = (): string =>
  `smoke-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

/**
 * 执行全部冒烟检查（不抛异常：任何请求错误都会转成对应检查项「失败」）。
 * 检查项顺序与部署验收清单一致。
 */
export async function runSmoke(deps: SmokeDeps): Promise<SmokeResult> {
  const baseUrl = deps.baseUrl.replace(/\/+$/, '')
  const request = deps.request ?? createHttpRequest(baseUrl, deps.timeoutMs)
  const startedAt = new Date().toISOString()
  const t0 = Date.now()

  const checks: SmokeCheck[] = []
  let cookie: string | null = null
  let catalogAvailable = false
  let firstProductCode: string | null = null

  const add = (
    id: string,
    name: string,
    method: string,
    requestPath: string,
    status: SmokeStatus,
    message: string,
    details?: Record<string, unknown>,
  ): void => {
    checks.push({
      id,
      name,
      method,
      path: requestPath,
      status,
      message,
      ...(details ? { details } : {}),
    })
  }

  const call = async (
    method: string,
    requestPath: string,
    init?: SmokeRequestInit,
  ): Promise<{ res: SmokeResponse | null; error: string | null }> => {
    try {
      return { res: await request(method, requestPath, init), error: null }
    } catch (err) {
      return { res: null, error: describeError(err) }
    }
  }

  /** 带会话 Cookie 的请求初始化（Cookie 只在内存里使用） */
  const authed = (init: SmokeRequestInit = {}): SmokeRequestInit =>
    cookie ? { ...init, headers: { ...(init.headers ?? {}), cookie } } : init

  // 1. 进程存活
  {
    const { res, error } = await call('GET', '/health')
    if (!res) add('health', '进程存活检查', 'GET', '/health', 'fail', `请求失败：${error}`)
    else if (res.status !== 200) {
      add('health', '进程存活检查', 'GET', '/health', 'fail', `期望 HTTP 200，实际 ${res.status}`)
    } else add('health', '进程存活检查', 'GET', '/health', 'pass', 'HTTP 200')
  }

  // 2. 数据库探针
  {
    const { res, error } = await call('GET', '/api/health')
    if (!res) add('dbHealth', '数据库探针', 'GET', '/api/health', 'fail', `请求失败：${error}`)
    else if (res.status !== 200) {
      add('dbHealth', '数据库探针', 'GET', '/api/health', 'fail', `期望 HTTP 200，实际 ${res.status}`)
    } else {
      const db = asRecord(res.body)?.db
      if (db !== 'ok') {
        add('dbHealth', '数据库探针', 'GET', '/api/health', 'fail', `数据库探针异常：db=${String(db)}`)
      } else {
        add('dbHealth', '数据库探针', 'GET', '/api/health', 'pass', 'HTTP 200，db=ok')
      }
    }
  }

  // 3. 站点根路径：首页或退化的存活探针
  {
    const { res, error } = await call('GET', '/')
    if (!res) add('root', '站点根路径', 'GET', '/', 'fail', `请求失败：${error}`)
    else if (res.status !== 200) {
      add('root', '站点根路径', 'GET', '/', 'fail', `期望 HTTP 200，实际 ${res.status}`)
    } else if (isHtmlResponse(res)) {
      add('root', '站点根路径', 'GET', '/', 'pass', 'HTTP 200，已返回前端首页')
    } else if (asRecord(res.body)?.status === 'ok') {
      add(
        'root',
        '站点根路径',
        'GET',
        '/',
        'warn',
        'HTTP 200，但返回的是存活探针 JSON：前端产物未挂载（PUBLIC_DIR 未配置或构建产物缺失）',
      )
    } else {
      add('root', '站点根路径', 'GET', '/', 'pass', 'HTTP 200')
    }
  }

  // 4. 签发游客会话（HttpOnly Cookie）
  {
    const { res, error } = await call('POST', '/api/game/session', { anonymous: true })
    if (!res) add('session', '会话签发', 'POST', '/api/game/session', 'fail', `请求失败：${error}`)
    else if (res.status !== 200) {
      add('session', '会话签发', 'POST', '/api/game/session', 'fail', `期望 HTTP 200，实际 ${res.status}`)
    } else {
      cookie = extractSessionCookie(res.headers)
      if (!cookie) {
        add(
          'session',
          '会话签发',
          'POST',
          '/api/game/session',
          'fail',
          'HTTP 200，但响应未下发会话 Cookie（Set-Cookie 缺失）',
        )
      } else {
        add(
          'session',
          '会话签发',
          'POST',
          '/api/game/session',
          'pass',
          'HTTP 200，已取得会话 Cookie（仅内存使用，不打印）',
        )
      }
    }
  }

  // 5. 公开商品目录
  {
    const { res, error } = await call('GET', '/api/game/commerce/catalog', authed())
    if (!res) add('catalog', '商品目录', 'GET', '/api/game/commerce/catalog', 'fail', `请求失败：${error}`)
    else if (res.status !== 200) {
      add(
        'catalog',
        '商品目录',
        'GET',
        '/api/game/commerce/catalog',
        'fail',
        `期望 HTTP 200，实际 ${res.status}`,
      )
    } else {
      const body = asRecord(res.body)
      if (!body || !Array.isArray(body.products)) {
        add(
          'catalog',
          '商品目录',
          'GET',
          '/api/game/commerce/catalog',
          'fail',
          'HTTP 200，但响应结构异常（缺少 products 数组）',
        )
      } else {
        catalogAvailable = true
        const productCount = body.products.length
        const sandbox = body.sandbox
        const payment = body.payment
        const details = { productCount, sandbox: sandbox ?? null, payment: payment ?? null }
        const first = asRecord(body.products[0])
        firstProductCode = typeof first?.code === 'string' ? first.code : null
        if (productCount === 0) {
          add(
            'catalog',
            '商品目录',
            'GET',
            '/api/game/commerce/catalog',
            'warn',
            `HTTP 200，但商品目录为空（0 个商品，sandbox=${String(sandbox)}，payment=${String(payment)}）`,
            details,
          )
        } else {
          add(
            'catalog',
            '商品目录',
            'GET',
            '/api/game/commerce/catalog',
            'pass',
            `HTTP 200，商品 ${productCount} 个，sandbox=${String(sandbox)}，payment=${String(payment)}`,
            details,
          )
        }
      }
    }
  }

  // 6. 当前会话权益
  {
    const { res, error } = await call('GET', '/api/game/me/entitlements', authed())
    if (!res) {
      add('entitlements', '当前权益', 'GET', '/api/game/me/entitlements', 'fail', `请求失败：${error}`)
    } else if (res.status !== 200) {
      add(
        'entitlements',
        '当前权益',
        'GET',
        '/api/game/me/entitlements',
        'fail',
        `期望 HTTP 200，实际 ${res.status}`,
      )
    } else {
      const body = asRecord(res.body)
      const membershipOk =
        body !== null &&
        'membership' in body &&
        (body.membership === null || asRecord(body.membership) !== null)
      const shapeOk =
        body !== null &&
        membershipOk &&
        Array.isArray(body.chapters) &&
        typeof body.supporter === 'boolean'
      if (!shapeOk) {
        add(
          'entitlements',
          '当前权益',
          'GET',
          '/api/game/me/entitlements',
          'fail',
          'HTTP 200，但权益响应结构异常（期望 {membership, chapters, supporter}）',
        )
      } else {
        const chapters = body.chapters as unknown[]
        add(
          'entitlements',
          '当前权益',
          'GET',
          '/api/game/me/entitlements',
          'pass',
          `HTTP 200，结构正常（membership=${body.membership ? '已开通' : '未开通'}，chapters=${chapters.length}，supporter=${String(body.supporter)}）`,
        )
      }
    }
  }

  // 7. 章节列表与免费章节
  {
    const { res, error } = await call('GET', '/api/game/chapters', authed())
    if (!res) add('chapters', '章节列表', 'GET', '/api/game/chapters', 'fail', `请求失败：${error}`)
    else if (res.status !== 200) {
      add('chapters', '章节列表', 'GET', '/api/game/chapters', 'fail', `期望 HTTP 200，实际 ${res.status}`)
    } else if (!Array.isArray(res.body)) {
      add('chapters', '章节列表', 'GET', '/api/game/chapters', 'fail', 'HTTP 200，但响应结构异常（期望章节数组）')
    } else {
      const chapters = res.body as unknown[]
      const freeCount = chapters.filter((c) => {
        const access = asRecord(asRecord(c)?.access)
        return access?.state === 'free'
      }).length
      const details = { chapterCount: chapters.length, freeCount }
      if (freeCount > 0) {
        add(
          'chapters',
          '章节列表',
          'GET',
          '/api/game/chapters',
          'pass',
          `HTTP 200，章节 ${chapters.length} 个，其中免费 ${freeCount} 个`,
          details,
        )
      } else {
        add(
          'chapters',
          '章节列表',
          'GET',
          '/api/game/chapters',
          'warn',
          `HTTP 200，章节 ${chapters.length} 个，但没有免费章节，新玩家无法开始`,
          details,
        )
      }
    }
  }

  // 8. 下单（只走到创建订单为止，绝不调用 mock-pay 或其他支付接口）
  {
    if (!catalogAvailable) {
      add(
        'order',
        '创建订单',
        'POST',
        '/api/game/me/orders',
        'fail',
        '商品目录不可用，无法验证下单接口',
      )
    } else if (!firstProductCode) {
      add(
        'order',
        '创建订单',
        'POST',
        '/api/game/me/orders',
        'warn',
        '商品目录为空，跳过下单检查（未验证支付状态与幂等下单链路）',
      )
    } else {
      const productCode = firstProductCode
      const { res, error } = await call(
        'POST',
        '/api/game/me/orders',
        authed({ body: { productCode }, key: newIdempotencyKey() }),
      )
      if (!res) {
        add('order', '创建订单', 'POST', '/api/game/me/orders', 'fail', `请求失败：${error}`)
      } else if (res.status === 201) {
        add(
          'order',
          '创建订单',
          'POST',
          '/api/game/me/orders',
          'pass',
          `HTTP 201，下单成功（productCode=${productCode}，未发起任何支付）`,
        )
      } else if (res.status === 503 && errorCodeOf(res) === 'PAYMENT_UNAVAILABLE') {
        add(
          'order',
          '创建订单',
          'POST',
          '/api/game/me/orders',
          'warn',
          '支付未接入（符合当前预期）：HTTP 503 PAYMENT_UNAVAILABLE',
        )
      } else {
        const code = errorCodeOf(res)
        add(
          'order',
          '创建订单',
          'POST',
          '/api/game/me/orders',
          'fail',
          `期望 HTTP 201 或 503 PAYMENT_UNAVAILABLE，实际 ${res.status}${code ? `（${code}）` : ''}`,
        )
      }
    }
  }

  // 9. 埋点上报（会在服务端留下一条 props.smoke = '1' 的 page_view）
  {
    const { res, error } = await call(
      'POST',
      '/api/game/telemetry',
      authed({ body: { events: [{ name: 'page_view', props: { smoke: '1' } }] } }),
    )
    if (!res) add('telemetry', '埋点上报', 'POST', '/api/game/telemetry', 'fail', `请求失败：${error}`)
    else if (res.status !== 202) {
      add('telemetry', '埋点上报', 'POST', '/api/game/telemetry', 'fail', `期望 HTTP 202，实际 ${res.status}`)
    } else {
      add(
        'telemetry',
        '埋点上报',
        'POST',
        '/api/game/telemetry',
        'pass',
        'HTTP 202，已写入冒烟埋点（page_view / props.smoke = 1）',
      )
    }
  }

  // 10. 管理员指标未授权访问（不带任何管理员凭证）
  {
    const { res, error } = await call('GET', '/api/game/admin/metrics', { anonymous: true })
    if (!res) {
      add('adminMetrics', '营收指标访问控制', 'GET', '/api/game/admin/metrics', 'fail', `请求失败：${error}`)
    } else if (res.status === 401 || res.status === 403) {
      add(
        'adminMetrics',
        '营收指标访问控制',
        'GET',
        '/api/game/admin/metrics',
        'pass',
        `HTTP ${res.status}，未授权访问被拒绝（营收数据未对外泄露）`,
      )
    } else if (res.status === 200) {
      add(
        'adminMetrics',
        '营收指标访问控制',
        'GET',
        '/api/game/admin/metrics',
        'fail',
        'HTTP 200：管理员指标接口在未授权情况下可访问，存在营收数据泄露风险',
      )
    } else {
      add(
        'adminMetrics',
        '营收指标访问控制',
        'GET',
        '/api/game/admin/metrics',
        'fail',
        `期望 HTTP 401/403，实际 ${res.status}`,
      )
    }
  }

  // 11. 前端构建模式标记：确认部署的前端到底是 local 还是 http
  {
    const { res, error } = await call('GET', '/', { anonymous: true })
    if (!res) {
      add('apiMode', '前端模式标记', 'GET', '/', 'fail', `请求失败：${error}`)
    } else if (res.status !== 200) {
      add('apiMode', '前端模式标记', 'GET', '/', 'fail', `期望 HTTP 200，实际 ${res.status}`)
    } else {
      const detected = parseApiMode(res.text)
      const expected = deps.expectApiMode
      const details = { detected, expected: expected ?? null }
      const localHint = '（local：进度只存本机、埋点没有服务端可写）'
      if (!detected) {
        add(
          'apiMode',
          '前端模式标记',
          'GET',
          '/',
          'warn',
          '首页里没有 qf-api-mode 标记：可能是旧构建，或前端产物未挂载',
          details,
        )
      } else if (expected && detected !== expected) {
        add(
          'apiMode',
          '前端模式标记',
          'GET',
          '/',
          'fail',
          `前端模式与预期不符：期望 ${expected}，实际 ${detected}${detected === 'local' ? localHint : ''}`,
          details,
        )
      } else if (expected) {
        add('apiMode', '前端模式标记', 'GET', '/', 'pass', `前端模式为 ${detected}，与预期一致`, details)
      } else {
        add(
          'apiMode',
          '前端模式标记',
          'GET',
          '/',
          'warn',
          `检测到前端模式为 ${detected}；如需强校验请设置 SMOKE_EXPECT_API_MODE${detected === 'local' ? localHint : ''}`,
          details,
        )
      }
    }
  }

  const summary = {
    total: checks.length,
    pass: checks.filter((c) => c.status === 'pass').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  }

  return {
    baseUrl,
    ok: summary.fail === 0,
    summary,
    checks,
    notes: [TELEMETRY_NOTE],
    startedAt,
    durationMs: Date.now() - t0,
  }
}

const STATUS_LABEL: Record<SmokeStatus, string> = { pass: '通过', warn: '提示', fail: '失败' }

/** 人类可读输出（CLI 非 --json 模式使用） */
export function formatHuman(result: SmokeResult): string {
  const lines: string[] = [`部署冒烟检查 → ${result.baseUrl}`]
  result.checks.forEach((check, index) => {
    lines.push(
      `[${STATUS_LABEL[check.status]}] ${index + 1}. ${check.name}（${check.method} ${check.path}）：${check.message}`,
    )
  })
  for (const note of result.notes) lines.push(`说明：${note}`)
  lines.push(`汇总：通过 ${result.summary.pass} / 提示 ${result.summary.warn} / 失败 ${result.summary.fail}`)
  lines.push(result.ok ? '结论：无失败项，关键链路可用' : '结论：存在失败项，请排查后再切换前端流量')
  return lines.join('\n')
}

export interface CliOptions {
  baseUrl: string
  json: boolean
}

/** 解析命令行参数：位置参数 baseUrl 优先，其次 SMOKE_BASE_URL，最后默认地址 */
export function parseCliArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): CliOptions {
  const args = argv.filter((arg) => arg !== '--')
  const positional = args.find((arg) => !arg.startsWith('-'))
  const fromEnv = env.SMOKE_BASE_URL?.trim()
  const baseUrl = positional?.trim() || fromEnv || DEFAULT_BASE_URL
  return { baseUrl, json: args.includes('--json') }
}

const USAGE = [
  '用法：npm run server:smoke -- [baseUrl] [--json]',
  `  baseUrl   可选，默认读取 SMOKE_BASE_URL 或 ${DEFAULT_BASE_URL}`,
  '  --json    以机器可读 JSON 输出完整检查结果',
  '  环境变量 SMOKE_EXPECT_API_MODE=http|local：强校验前端构建模式，不符即失败',
].join('\n')

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE)
    return 0
  }
  const unknownFlags = argv.filter((arg) => arg.startsWith('-') && arg !== '--' && arg !== '--json')
  if (unknownFlags.length > 0) {
    console.error(`未知参数：${unknownFlags.join(' ')}`)
    console.error(USAGE)
    return 2
  }

  const options = parseCliArgs(argv)
  const expectApiMode = process.env.SMOKE_EXPECT_API_MODE
  const result = await runSmoke({
    baseUrl: options.baseUrl,
    ...(expectApiMode === 'http' || expectApiMode === 'local' ? { expectApiMode } : {}),
  })
  if (options.json) console.log(JSON.stringify(result, null, 2))
  else console.log(formatHuman(result))
  return result.ok ? 0 : 1
}

const entry = process.argv[1]
if (entry && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  main()
    .then((code) => {
      process.exitCode = code
    })
    .catch((err: unknown) => {
      // 兜底：任何未预期异常也不能以堆栈形式泄露凭证或让进程失控
      console.error(`冒烟脚本执行异常：${describeError(err)}`)
      process.exitCode = 1
    })
}
