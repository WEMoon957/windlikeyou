export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`

/**
 * 响应式图片 srcset。
 * 变体由 scripts/art/responsive-variants.py 生成（同名 `<base>-<width>.webp`），
 * 变体缺失时浏览器会自动回退到原图，因此不会因为漏生成而出现坏图。
 */
export function assetSrcSet(
  path: string,
  options: { variants?: number[]; originalWidth?: number } = {},
): string {
  const clean = path.replace(/^\//, '')
  const ext = clean.match(/\.(webp|png|jpe?g)$/i)?.[0] ?? ''
  const stem = ext ? clean.slice(0, -ext.length) : clean
  // 人物立绘是竖版 1350 宽，其余站点图为 1920 宽
  const originalWidth = options.originalWidth ?? (clean.includes('/characters/') ? 1350 : 1920)
  const variants = options.variants ?? (clean.includes('/characters/') ? [640, 960] : [960])
  const parts = variants
    .filter((w) => w < originalWidth)
    .map((w) => `${asset(`${stem}-${w}${ext}`)} ${w}w`)
  parts.push(`${asset(clean)} ${originalWidth}w`)
  return parts.join(', ')
}
