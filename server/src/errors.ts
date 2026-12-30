/** 统一错误：code 为稳定机器码，message 为面向用户的中文文案 */
export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'INVALID_ACTION'
  | 'INVALID_CODE'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_IN_USE'
  | 'CONDITION_NOT_MET'
  | 'CONTENT_NOT_PUBLISHED'
  | 'STALE_CONTENT_VERSION'
  | 'NODE_NOT_REACHABLE'
  | 'CHAPTER_LOCKED'
  | 'NODE_REFERENCED'
  | 'ASSET_ALREADY_EXISTS'
  | 'INVALID_STATUS_TRANSITION'
  | 'PUBLISH_REJECTED'
  | 'SAVE_SLOT_CONFLICT'
  | 'SAVE_NODE_MISSING'
  | 'SKILL_NOT_FOUND'
  | 'SKILL_NOT_OWNED'
  | 'SKILL_MAX_LEVEL'
  | 'INSUFFICIENT_RESOURCE'
  | 'IDEMPOTENCY_CONFLICT'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'RATE_LIMITED'
  | 'INTERNAL'

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  INVALID_ACTION: 400,
  INVALID_CODE: 400,
  INVALID_CREDENTIALS: 401,
  EMAIL_IN_USE: 409,
  CONDITION_NOT_MET: 409,
  CONTENT_NOT_PUBLISHED: 422,
  STALE_CONTENT_VERSION: 409,
  NODE_NOT_REACHABLE: 409,
  CHAPTER_LOCKED: 403,
  NODE_REFERENCED: 409,
  ASSET_ALREADY_EXISTS: 409,
  INVALID_STATUS_TRANSITION: 400,
  PUBLISH_REJECTED: 422,
  SAVE_SLOT_CONFLICT: 409,
  SAVE_NODE_MISSING: 409,
  SKILL_NOT_FOUND: 404,
  SKILL_NOT_OWNED: 409,
  SKILL_MAX_LEVEL: 409,
  INSUFFICIENT_RESOURCE: 409,
  IDEMPOTENCY_CONFLICT: 409,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  RATE_LIMITED: 429,
  INTERNAL: 500,
}

const RETRYABLE: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['RATE_LIMITED', 'INTERNAL'])

export class AppError extends Error {
  readonly code: ErrorCode
  readonly status: number
  readonly retryable: boolean
  readonly details?: unknown

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.status = STATUS_BY_CODE[code]
    this.retryable = RETRYABLE.has(code)
    this.details = details
  }
}

export const notFound = (message = '资源不存在') => new AppError('NOT_FOUND', message)
