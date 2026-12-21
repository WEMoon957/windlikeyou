import { z } from 'zod'

export const AssetTypeSchema = z.enum([
  'background',
  'character',
  'illustration',
  'item',
  'clue',
  'chapter_cover',
  'ending',
  'ui',
])

export const AssetStatusSchema = z.enum(['draft', 'review', 'approved', 'published', 'archived'])

export const AssetIdParamSchema = z.string().min(1).max(160)

const OptionalCodeSchema = z.string().min(1).max(64).optional()

export const RegisterAssetSchema = z
  .object({
    assetId: z.string().min(1).max(160),
    assetType: AssetTypeSchema,
    name: z.string().max(120).default(''),
    description: z.string().max(500).default(''),
    filePath: z.string().min(1).max(300),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    status: AssetStatusSchema.optional(),
    characterId: OptionalCodeSchema,
    sceneId: OptionalCodeSchema,
    storyId: OptionalCodeSchema,
    chapterId: OptionalCodeSchema,
  })
  .strict()

export const ReplaceAssetSchema = z
  .object({
    filePath: z.string().min(1).max(300),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    note: z.string().max(300).optional(),
  })
  .strict()

export const AssetStatusBodySchema = z
  .object({
    status: AssetStatusSchema,
    note: z.string().max(300).optional(),
  })
  .strict()
