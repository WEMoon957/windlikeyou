/**
 * 统一图片资产元数据（前端与后端共用同一份字段定义）。
 * 剧情节点只引用 assetId，绝不写死图片路径；路径由资产注册表解析。
 */
export type GameAssetType =
  | 'background'
  | 'character'
  | 'illustration'
  | 'item'
  | 'clue'
  | 'chapter_cover'
  | 'ending'
  | 'ui'

export type GameAssetStatus = 'draft' | 'review' | 'approved' | 'published' | 'archived'

export interface GameAsset {
  assetId: string
  assetType: GameAssetType
  name: string
  description: string
  /** 相对站点根目录的路径，例如 game-assets/backgrounds/bg-ruyi-interior.svg */
  filePath: string
  width: number
  height: number
  version: number
  status: GameAssetStatus
  characterId?: string
  sceneId?: string
  storyId?: string
  chapterId?: string
}

/** 只有通过审核的资产可以进入正式剧情 */
export const isPlayableAsset = (asset: GameAsset | undefined | null): asset is GameAsset =>
  !!asset && (asset.status === 'approved' || asset.status === 'published')

export interface AssetManifest {
  manifestVersion: number
  generatedAt: string
  assets: GameAsset[]
}
