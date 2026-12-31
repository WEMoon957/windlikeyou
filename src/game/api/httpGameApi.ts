import type { GameAsset } from '../assets/types'
import { createTokenStore } from './tokenStore'
import type { TokenStore } from './tokenStore'
import type {
  AdvanceInput,
  AdvanceResult,
  CatalogResult,
  ChapterNodes,
  CheckinResult,
  CheckinStatus,
  CreateOrderResult,
  Entitlements,
  MockPayResult,
  NotifyStatus,
  OrderSummary,
  RedeemResult,
  CharacterEntry,
  ChapterSummary,
  ClueSummary,
  EndingSummary,
  GameApi,
  GuestSession,
  LocalMigrationPayload,
  MigrationCommitInput,
  MigrationCommitResult,
  MigrationPreview,
  MigrationStatus,
  PendingPlaceholder,
  PlayerProfile,
  PlayerSkill,
  RelationshipState,
  SaveSlot,
  SceneSummary,
  SkillResource,
  SkillSummary,
  SkillUpgradeResult,
  VerificationPurpose,
} from './contract'

/** 服务端统一错误体：{ error: { code, message, details?, retryable? } } */
export class GameApiError extends Error {
  readonly code: string
  readonly status: number
  readonly details: unknown
  readonly retryable: boolean

  constructor(code: string, message: string, status: number, details?: unknown, retryable = false) {
    super(message)
    this.name = 'GameApiError'
    this.code = code
    this.status = status
    this.details = details
    this.retryable = retryable
  }
}

export interface HttpGameApiOptions {
  /** API 根地址；同源部署留空，跨源（独立 API 方案）时填完整地址 */
  baseUrl?: string
  fetchImpl?: typeof fetch
  /** 幂等键工厂：同一次用户操作复用同一个键，重试不会重复写入 */
  makeIdempotencyKey?: () => string
  /** Bearer 令牌保管（测试可注入内存实现） */
  tokenStore?: TokenStore
  /** 单次请求超时（毫秒）；0 表示不限制。默认 15 秒 */
  timeoutMs?: number
}

const defaultKey = (): string => {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `k-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
}

const unsupported = (what: string): never => {
  throw new Error(`${what}需要真实后端（HTTP 模式）`)
}

/**
 * 真实后端实现：会话由 HttpOnly Cookie 承载（不把令牌放进 localStorage），
 * 身份只由服务端从会话注入；写接口一律带 Idempotency-Key。
 */
export function createHttpGameApi(options: HttpGameApiOptions = {}): GameApi {
  const base = (options.baseUrl ?? '').replace(/\/+$/, '')
  const doFetch: typeof fetch = options.fetchImpl ?? ((...args) => fetch(...args))
  const newKey = options.makeIdempotencyKey ?? defaultKey
  const tokens = options.tokenStore ?? createTokenStore()
  const timeoutMs = options.timeoutMs ?? 15000

  const request = async <T>(
    method: string,
    path: string,
    init: { body?: unknown; key?: string } = {},
  ): Promise<T> => {
    const headers: Record<string, string> = {}
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    if (init.key) headers['idempotency-key'] = init.key
    // 跨站场景下 Cookie 可能被浏览器拒收，此时用 Bearer 兜底（服务端优先读 Authorization）
    const token = tokens.get()
    if (token) headers.authorization = `Bearer ${token}`

    let res: Response
    const controller = new AbortController()
    const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        credentials: 'include',
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      })
    } catch (reason) {
      if (controller.signal.aborted) {
        // 请求超时：与断网分开提示，同样可重试
        throw new GameApiError('TIMEOUT', '请求超时，请检查网络后重试', 0, reason, true)
      }
      // 断网 / DNS / CORS 预检失败等：统一成可重试的本地化错误，界面不直接暴露 "Failed to fetch"
      throw new GameApiError('NETWORK_ERROR', '无法连接游戏服务，请检查网络后重试', 0, reason, true)
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }

    if (res.status === 204) return undefined as T

    const text = await res.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }

    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string; details?: unknown; retryable?: boolean } } | null)
        ?.error
      throw new GameApiError(
        err?.code ?? `HTTP_${res.status}`,
        err?.message ?? `请求失败（${res.status}）`,
        res.status,
        err?.details,
        err?.retryable ?? res.status >= 500,
      )
    }

    // 服务端显式下发令牌时接管后续鉴权（独立 API 备用方案）
    const issued = (data as { token?: unknown } | null)?.token
    if (typeof issued === 'string' && issued) tokens.set(issued)

    return data as T
  }

  return {
    mode: 'http',

    getSession: () => request<GuestSession>('POST', '/api/game/session', { body: {} }),

    async bindAccount() {
      return unsupported('账号绑定')
    },

    async sendVerificationCode(email: string, purpose: VerificationPurpose) {
      await request('POST', '/api/game/auth/code', { body: { email, purpose } })
    },

    register: (email, password, code) =>
      request<GuestSession>('POST', '/api/game/auth/register', { body: { email, password, code } }),

    login: (email, password) => request<GuestSession>('POST', '/api/game/auth/login', { body: { email, password } }),

    async logout() {
      await request('POST', '/api/game/auth/logout', { body: {} })
      tokens.set(null)
    },

    bind: (email, password, code) =>
      request<GuestSession>('POST', '/api/game/session/bind', {
        key: newKey(),
        body: { email, password, code },
      }),

    getProfile: () => request<PlayerProfile>('GET', '/api/game/me/profile'),

    listChapters: () => request<ChapterSummary[]>('GET', '/api/game/chapters'),
    listScenes: () => request<SceneSummary[]>('GET', '/api/game/scenes'),
    listCharacters: () => request<CharacterEntry[]>('GET', '/api/game/characters'),
    listClues: () => request<ClueSummary[]>('GET', '/api/game/clues'),
    listEndings: () => request<EndingSummary[]>('GET', '/api/game/endings'),
    listPendingPlaceholders: () => request<PendingPlaceholder[]>('GET', '/api/game/pending-placeholders'),

    async listMyClues() {
      const { clueIds } = await request<{ clueIds: string[] }>('GET', '/api/game/me/clues')
      return clueIds
    },

    async listMyEndings() {
      const { endingIds } = await request<{ endingIds: string[] }>('GET', '/api/game/me/endings')
      return endingIds
    },

    listSkills: () => request<SkillSummary[]>('GET', '/api/game/skills'),

    listMySkills: () => request<PlayerSkill[]>('GET', '/api/game/me/skills'),

    listSkillResources: () => request<SkillResource[]>('GET', '/api/game/me/resources'),

    upgradeSkill: (skillId: string) =>
      request<SkillUpgradeResult>('POST', `/api/game/me/skills/${encodeURIComponent(skillId)}/upgrade`, {
        key: newKey(),
        body: {},
      }),

    getRelationships: () => request<RelationshipState[]>('GET', '/api/game/me/relationships'),
    listSaves: () => request<SaveSlot[]>('GET', '/api/game/me/saves'),

    createSave: (slot, name, overwrite) =>
      request<SaveSlot>('PUT', `/api/game/me/saves/${slot}`, {
        key: newKey(),
        body: { ...(name ? { name } : {}), ...(overwrite ? { overwrite: true } : {}) },
      }),

    async loadSave(slot) {
      const result = await request<{ save: SaveSlot; contentUpdated: boolean; cluesSkipped: number }>(
        'POST',
        `/api/game/me/saves/${slot}/load`,
        { key: newKey(), body: {} },
      )
      return { ...result.save, contentUpdated: result.contentUpdated, cluesSkipped: result.cluesSkipped }
    },

    async deleteSave(slot) {
      await request('DELETE', `/api/game/me/saves/${slot}`, { key: newKey() })
    },

    async collectClue() {
      throw new Error('线索由剧情事件发放，不能手动收录')
    },

    advance: (input: AdvanceInput) =>
      request<AdvanceResult>('POST', '/api/game/me/advance', { key: newKey(), body: input }),

    listNodes: (chapterId) => request<ChapterNodes>('GET', `/api/game/chapters/${encodeURIComponent(chapterId)}/nodes`),

    listAssets: () => request<GameAsset[]>('GET', '/api/game/assets'),

    async getContentVersion() {
      const { version } = await request<{ version: string }>('GET', '/api/game/content/version')
      return version
    },

    previewMigration: (payload: LocalMigrationPayload) =>
      request<MigrationPreview>('POST', '/api/game/me/migration/preview', { body: payload }),

    commitMigration: (input: MigrationCommitInput) =>
      request<MigrationCommitResult>('POST', '/api/game/me/migration/commit', { key: newKey(), body: input }),

    getMigration: (migrationId) =>
      request<MigrationStatus>('GET', `/api/game/me/migration/${encodeURIComponent(migrationId)}`),

    async resetAll(password) {
      await request('DELETE', '/api/game/me', { body: password ? { password } : {} })
    },

    /* ---- 商业化 ---- */
    listProducts: () => request<CatalogResult>('GET', '/api/game/commerce/catalog'),

    getEntitlements: () => request<Entitlements>('GET', '/api/game/me/entitlements'),

    async listOrders(limit = 20) {
      const { orders } = await request<{ orders: OrderSummary[] }>('GET', `/api/game/me/orders?limit=${limit}`)
      return orders
    },

    createOrder: (productCode: string) =>
      request<CreateOrderResult>('POST', '/api/game/me/orders', { key: newKey(), body: { productCode } }),

    mockPayOrder: (orderId: string) =>
      request<MockPayResult>('POST', `/api/game/me/orders/${encodeURIComponent(orderId)}/mock-pay`, {
        key: newKey(),
        body: {},
      }),

    redeem: (code: string) => request<RedeemResult>('POST', '/api/game/me/redeem', { key: newKey(), body: { code } }),

    /* ---- 留存 ---- */
    getNotify: () => request<NotifyStatus>('GET', '/api/game/me/notify'),

    subscribeNotify: () => request<NotifyStatus>('POST', '/api/game/me/notify/subscribe', { body: {} }),

    unsubscribeNotify: () => request<NotifyStatus>('POST', '/api/game/me/notify/unsubscribe', { body: {} }),

    getCheckin: () => request<CheckinStatus>('GET', '/api/game/me/checkin'),

    checkin: () => request<CheckinResult>('POST', '/api/game/me/checkin', { key: newKey(), body: {} }),
  }
}
