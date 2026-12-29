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

/** 资产文件路径：只允许相对路径，禁止 .. / 绝对路径 / 反斜杠，避免越界到目录之外 */
const FilePathSchema = z
  .string()
  .min(1)
  .max(300)
  .refine(
    (value) => {
      if (value.includes('\0') || value.includes('\\')) return false
      if (value.startsWith('/') || /^[a-zA-Z]:/.test(value)) return false
      return !value.split('/').some((seg) => seg === '..' || seg === '.')
    },
    '文件路径必须是相对路径，且不能包含 .. 或反斜杠',
  )

export const RegisterAssetSchema = z
  .object({
    assetId: z.string().min(1).max(160),
    assetType: AssetTypeSchema,
    name: z.string().max(120).default(''),
    description: z.string().max(500).default(''),
    filePath: FilePathSchema,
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
    filePath: FilePathSchema,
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
