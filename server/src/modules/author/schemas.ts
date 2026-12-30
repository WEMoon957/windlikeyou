import { z } from 'zod'

export const ChapterCodeParamSchema = z.string().min(1).max(64)
export const NodeCodeParamSchema = z.string().min(1).max(64)

const OriginSchema = z.enum(['canon', 'original'])
const NodeStatusSchema = z.enum(['draft', 'pending_author', 'approved', 'published', 'retired'])
const NodeTypeSchema = z.enum(['narration', 'dialogue', 'scene', 'choice', 'clue', 'chapter_end', 'ending'])
const ChoiceKindSchema = z.enum(['choice', 'next', 'interact'])
const ConditionKindSchema = z.enum([
  'variable',
  'has_clue',
  'relationship',
  'chapter_completed',
  'has_skill',
])
const OperatorSchema = z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte'])
const EffectKindSchema = z.enum([
  'set_variable',
  'add_variable',
  'grant_clue',
  'change_relationship',
  'unlock_ending',
  'complete_chapter',
  'unlock_skill',
  'grant_resource',
])

/** 条件 / 效果的值只允许标量或 null（引擎只处理标量） */
const ScalarValueSchema = z.union([z.string().max(200), z.number(), z.boolean(), z.null()])

export const ConditionSchema = z
  .object({
    kind: ConditionKindSchema,
    subject: z.string().max(120),
    operator: OperatorSchema,
    value: ScalarValueSchema,
  })
  .strict()

export const EffectSchema = z
  .object({
    kind: EffectKindSchema,
    subject: z.string().max(120).default(''),
    value: ScalarValueSchema.optional(),
  })
  .strict()

export const NodeChoiceSchema = z
  .object({
    code: z.string().min(1).max(64),
    kind: ChoiceKindSchema,
    label: z.string().max(200).default(''),
    target: z.string().min(1).max(64),
    origin: OriginSchema.default('canon'),
    conditions: z.array(ConditionSchema).max(20).optional(),
    effects: z.array(EffectSchema).max(20).optional(),
  })
  .strict()

export const NodeVisualSchema = z
  .object({
    background: z.string().min(1).max(160).optional(),
    illustration: z.string().min(1).max(160).optional(),
    characters: z
      .array(
        z
          .object({
            characterId: z.string().min(1).max(64),
            assetId: z.string().min(1).max(160),
            position: z.enum(['left', 'center', 'right']),
            speaking: z.boolean().optional(),
          })
          .strict(),
      )
      .max(8)
      .optional(),
    transition: z.enum(['cut', 'fade', 'dissolve']).optional(),
    dim: z.boolean().optional(),
  })
  .strict()

export const UpsertNodeSchema = z
  .object({
    code: z.string().min(1).max(64),
    type: NodeTypeSchema,
    text: z.string().max(5000).default(''),
    origin: OriginSchema.default('canon'),
    status: NodeStatusSchema.optional(),
    speaker: z.string().min(1).max(64).optional(),
    sceneId: z.string().min(1).max(64).optional(),
    entry: z.boolean().optional(),
    visual: NodeVisualSchema.optional(),
    conditions: z.array(ConditionSchema).max(20).optional(),
    effects: z.array(EffectSchema).max(20).optional(),
    choices: z.array(NodeChoiceSchema).max(12).default([]),
  })
  .strict()

export const UpdateChapterSchema = z
  .object({
    title: z.string().min(1).max(120).optional(),
    summary: z.string().max(2000).optional(),
    note: z.string().max(2000).optional(),
    playable: z.boolean().optional(),
    coverAssetId: z.string().min(1).max(160).nullable().optional(),
    conditions: z.array(ConditionSchema).max(20).optional(),
  })
  .strict()

export const ChapterStatusBodySchema = z
  .object({
    status: z.enum(['draft', 'pending_author', 'approved', 'published', 'retired']),
    note: z.string().max(300).optional(),
  })
  .strict()

export const PublishChapterSchema = z
  .object({
    note: z.string().max(300).optional(),
  })
  .strict()

export const EmptyBodySchema = z.object({}).strict()
