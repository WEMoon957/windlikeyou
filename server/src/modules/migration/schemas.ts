import { z } from 'zod'

/** 本地 guestId：UUID v4，或 localGameApi 的回退格式 g-xxxx-xxxx */
const GUEST_ID_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|g-[a-z0-9]{2,}-[a-z0-9]+)$/i

const ScalarSchema = z.union([z.string().max(2048), z.number(), z.boolean()])

/** 变量白名单：键名规则 + 标量值 */
const VariablesSchema = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, '变量名不合法'), ScalarSchema)

const withinSize = (value: unknown, maxBytes: number) =>
  Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') <= maxBytes

const ClueIdListSchema = z.array(z.string().max(64)).max(500)

const ProfileSchema = z
  .object({
    collectedClueIds: ClueIdListSchema,
    variables: VariablesSchema,
    currentChapterId: z.string().max(64).nullable(),
    currentNodeId: z.string().max(64).nullable(),
  })
  .strict()
  .refine((v) => withinSize(v, 64 * 1024), 'profile 超过 64 KB')

const CODE_RE = /^[a-z][a-z0-9_]{0,63}$/

/** 技能：编码与 story_skills.code 同格式；等级上限由服务端按技能最高等级封顶 */
const SkillListSchema = z
  .array(
    z
      .object({
        skillId: z.string().max(64).regex(CODE_RE, '技能 ID 不合法'),
        level: z.number().int().min(1).max(20),
      })
      .strict(),
  )
  .max(50)
  .default([])

/** 资源：编码与 player_resources.code 同格式；余额上限防止离谱数值 */
const ResourceListSchema = z
  .array(
    z
      .object({
        code: z.string().max(64).regex(CODE_RE, '资源编码不合法'),
        amount: z.number().int().min(0).max(100000),
      })
      .strict(),
  )
  .max(20)
  .default([])

const SaveSchema = z
  .object({
    slot: z.number().int().min(1).max(3),
    name: z.string().max(40),
    chapterId: z.string().max(64).nullable(),
    nodeId: z.string().max(64).nullable(),
    variables: VariablesSchema,
    collectedClueIds: ClueIdListSchema,
  })
  .strict()

/**
 * 本地数据上传体：strict 校验，未知字段一律拒绝（防止前端塞入状态）。
 * 只包含 qf-game: 的白名单字段，不含任何 qf-rk:* 数据。
 */
export const MigrationPayloadSchema = z
  .object({
    sourceGuestId: z.string().max(80).regex(GUEST_ID_RE, '本地游客 ID 格式无效'),
    profile: ProfileSchema,
    saves: z
      .array(SaveSchema)
      .max(3)
      .refine((v) => withinSize(v, 256 * 1024), 'saves 超过 256 KB'),
    skills: SkillListSchema,
    resources: ResourceListSchema,
  })
  .strict()

export const MigrationCommitSchema = z
  .object({
    idempotencyKey: z.string().regex(/^[0-9a-f]{64}$/, '迁移幂等键格式无效'),
    conflictPolicy: z.enum(['skip', 'overwrite']).default('skip'),
    selections: z
      .array(
        z
          .object({
            slot: z.number().int().min(1).max(3),
            action: z.enum(['skip', 'write_empty_slot', 'overwrite']),
          })
          .strict(),
      )
      .max(3)
      .default([]),
    payload: MigrationPayloadSchema,
  })
  .strict()

export type MigrationPayload = z.infer<typeof MigrationPayloadSchema>
export type MigrationCommitInput = z.infer<typeof MigrationCommitSchema>
export type ScalarValue = z.infer<typeof ScalarSchema>
