import { Router } from 'express'
import { AppError } from '../../errors'
import { requireIdempotencyKey, withIdempotency } from '../../middleware/idempotency'
import { hashClientIp } from '../../middleware/rateLimit'
import { requireAuthor } from '../../middleware/session'
import type { AppDeps, AuthedRequest } from '../../types'
import { asyncRoute, noStore } from '../../utils/http'
import { writeAuditLog } from '../admin/audit'
import type { AuditAction } from '../admin/audit'
import {
  changeChapterStatus,
  deleteNode,
  getAuthorChapter,
  listAuthorChapters,
  publishChapter,
  updateChapter,
  upsertNode,
} from './repository'
import type { UpsertNodeInput } from './repository'
import {
  ChapterCodeParamSchema,
  ChapterStatusBodySchema,
  EmptyBodySchema,
  NodeCodeParamSchema,
  PublishChapterSchema,
  UpdateChapterSchema,
  UpsertNodeSchema,
} from './schemas'

const AUDIT_ACTION_BY_STATUS: Record<string, AuditAction> = {
  draft: 'create',
  pending_author: 'review',
  approved: 'review',
  published: 'publish',
  retired: 'retire',
}

/** zod 的 value 可缺省，落库统一按 null 处理 */
const toEffect = (effect: { kind: string; subject: string; value?: unknown }) => ({
  kind: effect.kind,
  subject: effect.subject,
  value: effect.value ?? null,
})

/** 作者内容后台：角色守卫 + 幂等键 + 审计日志 */
export function createAuthorRouter(deps: AppDeps): Router {
  const router = Router()
  router.use(requireAuthor)
  router.use((_req, res, next) => {
    noStore(res)
    next()
  })

  // 含草稿 / 待确认章节与全部版本快照
  router.get(
    '/chapters',
    asyncRoute(async (_req, res) => {
      res.json({ chapters: await listAuthorChapters(deps.db) })
    }),
  )

  router.put(
    '/chapters/:code',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const code = ChapterCodeParamSchema.parse(req.params.code)
      const input = UpdateChapterSchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'PUT /api/game/author/chapters/:code',
        request: { code, ...input },
        handler: async (tx) => {
          const before = await getAuthorChapter(tx, code)
          const chapter = await updateChapter(tx, code, input)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: 'update',
            entityType: 'chapter',
            entityId: code,
            before,
            after: chapter,
            requestIp,
          })
          return chapter
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  // 在当前草稿版本内新增或更新节点
  router.post(
    '/chapters/:code/nodes',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const code = ChapterCodeParamSchema.parse(req.params.code)
      const input = UpsertNodeSchema.parse(req.body)
      if (input.status === 'published') {
        throw new AppError('VALIDATION_FAILED', '节点不能直接标记为 published，发布请走章节发布接口')
      }
      // 未公开正文的内容（游戏原创分支）默认待作者确认；正史改编默认草稿
      const node: UpsertNodeInput = {
        code: input.code,
        type: input.type,
        text: input.text,
        origin: input.origin,
        status: input.status ?? (input.origin === 'original' ? 'pending_author' : 'draft'),
        speaker: input.speaker,
        sceneId: input.sceneId,
        entry: input.entry,
        visual: input.visual,
        conditions: input.conditions ?? [],
        effects: (input.effects ?? []).map(toEffect),
        choices: input.choices.map((c) => ({
          code: c.code,
          kind: c.kind,
          label: c.label,
          target: c.target,
          origin: c.origin,
          conditions: c.conditions ?? [],
          effects: (c.effects ?? []).map(toEffect),
        })),
      }
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'POST /api/game/author/chapters/:code/nodes',
        request: { chapterCode: code, node },
        handler: async (tx) => {
          const saved = await upsertNode(tx, code, node)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: 'update',
            entityType: 'node',
            entityId: `${code}:${saved.code}`,
            after: saved,
            requestIp,
          })
          return saved
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.delete(
    '/chapters/:code/nodes/:nodeCode',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const code = ChapterCodeParamSchema.parse(req.params.code)
      const nodeCode = NodeCodeParamSchema.parse(req.params.nodeCode)
      EmptyBodySchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'DELETE /api/game/author/chapters/:code/nodes/:nodeCode',
        request: { code, nodeCode },
        handler: async (tx) => {
          const result = await deleteNode(tx, code, nodeCode)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: 'update',
            entityType: 'node',
            entityId: `${code}:${nodeCode}`,
            after: result,
            requestIp,
          })
          return result
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  // 图校验通过后复制节点到 version+1，并写版本快照、发布记录与审计日志
  router.post(
    '/chapters/:code/publish',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const code = ChapterCodeParamSchema.parse(req.params.code)
      const input = PublishChapterSchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'POST /api/game/author/chapters/:code/publish',
        request: { code, note: input.note ?? null },
        handler: async (tx) => {
          const before = await getAuthorChapter(tx, code)
          const result = await publishChapter(tx, code, auth.userId, input.note)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: 'publish',
            entityType: 'chapter',
            entityId: code,
            before,
            after: result,
            requestIp,
          })
          return result
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  // draft → pending_author → approved → published → retired
  router.post(
    '/chapters/:code/status',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const code = ChapterCodeParamSchema.parse(req.params.code)
      const body = ChapterStatusBodySchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'POST /api/game/author/chapters/:code/status',
        request: { code, status: body.status },
        handler: async (tx) => {
          const before = await getAuthorChapter(tx, code)
          const chapter = await changeChapterStatus(tx, code, body.status, auth.userId)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: AUDIT_ACTION_BY_STATUS[body.status] ?? 'update',
            entityType: 'chapter',
            entityId: code,
            before,
            after: chapter,
            requestIp,
          })
          return chapter
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  return router
}
