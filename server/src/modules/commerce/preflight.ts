/**
 * 付费章节上架前置校验（preflight）：只读查询数据库，判断这一章是否真的可以卖。
 * 对应 docs/commercialization.md §8.2：章节已发布且可完整通关、节点资产已过审、
 * 章节商品已就绪，避免出现「付了钱买不到东西 / 卖的是半成品」。
 */
import type { Queryable } from '../../database/client'

export interface Check {
  name: string
  level: 'blocker' | 'warning'
  ok: boolean
  detail: string
}

export interface PreflightReport {
  chapterCode: string
  /** 仅由 blocker 决定：全部 blocker 通过即为 true（warning 不影响上架结论） */
  ok: boolean
  /** 未通过的 blocker */
  blockers: Check[]
  /** 需要人工确认的 warning */
  warnings: Check[]
  /** 全部检查项（按执行顺序） */
  checks: Check[]
}

export interface PreflightOptions {
  /** 期望的商品状态：默认 published（上架动作就是把商品改成 published） */
  expectStatus?: 'published' | 'draft'
}

interface ChapterRow {
  id: string
  status: string
  playable: boolean
  version: number
  deleted_at: Date | string | null
}

interface NodeRow {
  id: string
  code: string
  type: string
  is_entry: boolean
  status: string
  visual: unknown
}

interface ChoiceRow {
  node_id: string
  code: string
  target_node_id: string
  target_code: string | null
  target_chapter_id: string | null
  target_version: number | null
}

interface ProductRow {
  code: string
  price_cents: number
  currency: string
  status: string
}

interface AssetRow {
  asset_id: string
  status: string
}

/** 节点视觉配置里引用的 assetId：background / illustration / characters[].assetId */
function collectVisualAssetIds(visual: unknown): string[] {
  if (!visual || typeof visual !== 'object') return []
  const v = visual as { background?: unknown; illustration?: unknown; characters?: unknown }
  const ids: string[] = []
  if (typeof v.background === 'string' && v.background) ids.push(v.background)
  if (typeof v.illustration === 'string' && v.illustration) ids.push(v.illustration)
  if (Array.isArray(v.characters)) {
    for (const character of v.characters) {
      if (!character || typeof character !== 'object') continue
      const assetId = (character as { assetId?: unknown }).assetId
      if (typeof assetId === 'string' && assetId) ids.push(assetId)
    }
  }
  return ids
}

const asBlocker = (name: string, ok: boolean, detail: string): Check => ({ name, level: 'blocker', ok, detail })

const asWarning = (name: string, ok: boolean, detail: string): Check => ({ name, level: 'warning', ok, detail })

export async function evaluatePaidChapter(
  db: Queryable,
  chapterCode: string,
  options: PreflightOptions = {},
): Promise<PreflightReport> {
  const expectStatus = options.expectStatus ?? 'published'
  const checks: Check[] = []

  // 同一 code 可能存在于不同故事：优先取未软删除的一条
  const chapterRows = await db.query<ChapterRow>(
    `SELECT id, status, playable, version, deleted_at
     FROM story_chapters
     WHERE code = $1
     ORDER BY (deleted_at IS NULL) DESC, sort_order, code
     LIMIT 1`,
    [chapterCode],
  )
  const chapter = chapterRows.rows[0]
  if (!chapter) {
    const missing = asBlocker('章节状态', false, `章节不存在：${chapterCode}`)
    return { chapterCode, ok: false, blockers: [missing], warnings: [], checks: [missing] }
  }

  // 1. 章节存在、未软删除、status = published、playable = true
  const chapterIssues: string[] = []
  if (chapter.deleted_at !== null) chapterIssues.push('章节已被软删除')
  if (chapter.status !== 'published') chapterIssues.push(`章节状态为 ${chapter.status}，期望 published`)
  if (!chapter.playable) chapterIssues.push('章节未标记为可玩（playable = false）')
  checks.push(
    asBlocker(
      '章节状态',
      chapterIssues.length === 0,
      chapterIssues.length === 0
        ? `章节 ${chapterCode} 为 published 且 playable = true（当前发布版本 v${chapter.version}）`
        : chapterIssues.join('；'),
    ),
  )

  // 当前发布版本的节点
  const nodeRows = await db.query<NodeRow>(
    `SELECT id, code, type, is_entry, status, visual
     FROM story_nodes
     WHERE chapter_id = $1 AND version = $2
     ORDER BY sort_order, code`,
    [chapter.id, chapter.version],
  )
  const nodes = nodeRows.rows
  const entries = nodes.filter((n) => n.is_entry)

  // 2. 当前发布版本下有节点，且入口节点唯一
  const entryIssues: string[] = []
  if (nodes.length === 0) {
    entryIssues.push(`当前发布版本 v${chapter.version} 下没有任何节点`)
  } else {
    if (entries.length === 0) entryIssues.push('缺少入口节点（is_entry = true）')
    if (entries.length > 1) entryIssues.push(`入口节点不唯一：${entries.map((n) => n.code).join('、')}`)
  }
  checks.push(
    asBlocker(
      '节点与入口',
      entryIssues.length === 0,
      entryIssues.length === 0
        ? `版本 v${chapter.version} 共 ${nodes.length} 个节点，入口节点 ${entries[0].code} 唯一`
        : entryIssues.join('；'),
    ),
  )

  // 当前发布版本的出口（连同目标节点的归属信息，用来识别指向本章之外的出口）
  const choiceRows = await db.query<ChoiceRow>(
    `SELECT c.node_id, c.code, c.target_node_id,
            t.code AS target_code, t.chapter_id AS target_chapter_id, t.version AS target_version
     FROM story_choices c
     JOIN story_nodes n ON n.id = c.node_id
     LEFT JOIN story_nodes t ON t.id = c.target_node_id
     WHERE n.chapter_id = $1 AND n.version = $2
     ORDER BY c.sort_order, c.code`,
    [chapter.id, chapter.version],
  )
  const choices = choiceRows.rows
  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const choicesByNode = new Map<string, ChoiceRow[]>()
  for (const choice of choices) {
    const list = choicesByNode.get(choice.node_id) ?? []
    list.push(choice)
    choicesByNode.set(choice.node_id, list)
  }

  const badTargets = choices
    .filter((c) => !nodeById.has(c.target_node_id))
    .map((c) => `${nodeById.get(c.node_id)?.code ?? c.node_id}→${c.code}（目标 ${c.target_code ?? c.target_node_id}）`)

  const reachable = new Set<string>()
  if (entries.length > 0) {
    const codeToNode = new Map(nodes.map((n) => [n.code, n]))
    const queue = entries.map((n) => n.code)
    while (queue.length > 0) {
      const code = queue.shift() as string
      if (reachable.has(code)) continue
      reachable.add(code)
      const node = codeToNode.get(code)
      if (!node) continue
      for (const choice of choicesByNode.get(node.id) ?? []) {
        if (nodeById.has(choice.target_node_id)) queue.push(choice.target_code as string)
      }
    }
  }

  // 3. 所有节点从入口可达；出口只能指向本章当前版本的节点
  const reachIssues: string[] = []
  if (entries.length === 0) {
    reachIssues.push('缺少入口节点，无法验证可达性')
  } else {
    const unreachable = nodes.filter((n) => !reachable.has(n.code)).map((n) => n.code)
    if (unreachable.length > 0) reachIssues.push(`从入口不可达的节点：${unreachable.join('、')}`)
  }
  if (badTargets.length > 0) reachIssues.push(`出口指向本章当前版本之外的节点：${badTargets.join('、')}`)
  checks.push(
    asBlocker(
      '节点可达性',
      reachIssues.length === 0,
      reachIssues.length === 0
        ? `共 ${nodes.length} 个节点，全部可从入口 ${entries[0].code} 到达`
        : reachIssues.join('；'),
    ),
  )

  // 4. 付费内容不能含未审核节点（只有 approved / published 可推进）
  const unpublishedNodes = nodes.filter((n) => n.status !== 'approved' && n.status !== 'published')
  checks.push(
    asBlocker(
      '节点审核状态',
      unpublishedNodes.length === 0,
      unpublishedNodes.length === 0
        ? `全部节点均为 approved / published（共 ${nodes.length} 个）`
        : `存在未审核或未发布节点：${unpublishedNodes.map((n) => `${n.code}(${n.status})`).join('、')}`,
    ),
  )

  // 5. 节点引用的图片资产必须已登记且状态为 approved / published
  const referenced = new Map<string, Set<string>>()
  for (const node of nodes) {
    for (const assetId of collectVisualAssetIds(node.visual)) {
      const owners = referenced.get(assetId) ?? new Set<string>()
      owners.add(node.code)
      referenced.set(assetId, owners)
    }
  }
  const assetIds = [...referenced.keys()].sort()
  let assetsOk = true
  let assetDetail = '节点未引用任何图片资产'
  if (assetIds.length > 0) {
    const assetRows = await db.query<AssetRow>(
      `SELECT asset_id, status FROM game_assets
       WHERE deleted_at IS NULL AND asset_id = ANY($1::text[])`,
      [assetIds],
    )
    const registered = new Map(assetRows.rows.map((r) => [r.asset_id, r.status]))
    const missing: string[] = []
    for (const assetId of assetIds) {
      const owners = [...(referenced.get(assetId) ?? [])].join('、')
      const status = registered.get(assetId)
      if (!status) missing.push(`${assetId}（未登记，引用节点：${owners}）`)
      else if (status !== 'approved' && status !== 'published') {
        missing.push(`${assetId}（状态 ${status}，引用节点：${owners}）`)
      }
    }
    assetsOk = missing.length === 0
    assetDetail = assetsOk
      ? `节点引用的 ${assetIds.length} 个图片资产均已登记且过审`
      : `缺失或未过审的资产：${missing.join('；')}`
  }
  checks.push(asBlocker('节点图片资产', assetsOk, assetDetail))

  // 6. 章节商品：存在、唯一、价格与币种合法、状态符合期望
  const productRows = await db.query<ProductRow>(
    `SELECT code, price_cents, currency, status
     FROM commerce_products
     WHERE kind = 'chapter' AND chapter_code = $1
     ORDER BY sort_order, code`,
    [chapterCode],
  )
  const allProducts = productRows.rows
  const activeProducts = allProducts.filter((p) => p.status !== 'retired')
  const retiredProducts = allProducts.filter((p) => p.status === 'retired')
  const primary = activeProducts[0]

  checks.push(
    asBlocker(
      '章节商品存在',
      !!primary,
      primary
        ? `已存在非 retired 章节商品：${primary.code}`
        : retiredProducts.length > 0
          ? `仅存在已下架（retired）章节商品：${retiredProducts.map((p) => p.code).join('、')}`
          : `章节 ${chapterCode} 没有 kind = 'chapter' 的商品`,
    ),
  )
  checks.push(
    asBlocker(
      '章节商品唯一',
      activeProducts.length <= 1,
      activeProducts.length <= 1
        ? '该章节只有一个非 retired 章节商品'
        : `同一章节存在多个非 retired 章节商品：${activeProducts.map((p) => p.code).join('、')}`,
    ),
  )

  const priceIssues: string[] = []
  if (!primary) {
    priceIssues.push('缺少章节商品，无法校验价格与币种')
  } else {
    if (!(primary.price_cents > 0)) priceIssues.push(`价格必须大于 0（当前 price_cents = ${primary.price_cents}）`)
    if (!/^[A-Z]{3}$/.test(primary.currency)) {
      priceIssues.push(`币种必须为 3 位大写字母（当前 ${primary.currency}）`)
    }
  }
  checks.push(
    asBlocker(
      '商品价格与币种',
      priceIssues.length === 0,
      priceIssues.length === 0
        ? `商品 ${primary?.code} 价格 ${primary?.price_cents} 分（${primary?.currency}）`
        : priceIssues.join('；'),
    ),
  )

  const statusIssues: string[] = []
  if (!primary) {
    statusIssues.push('缺少章节商品，无法校验上架状态')
  } else if (primary.status !== expectStatus) {
    statusIssues.push(
      `商品 ${primary.code} 状态为 ${primary.status}，期望 ${expectStatus}` +
        (expectStatus === 'published' ? '（上架需改为 published 并重新执行 npm run server:seed）' : ''),
    )
  }
  checks.push(
    asBlocker(
      '商品上架状态',
      statusIssues.length === 0,
      statusIssues.length === 0 ? `商品 ${primary?.code} 状态为 ${expectStatus}` : statusIssues.join('；'),
    ),
  )

  // 7. warning：除本章节外至少还有一个免费的已发布可玩章节
  const freeRows = await db.query<{ code: string }>(
    `SELECT c.code
     FROM story_chapters c
     WHERE c.code <> $1
       AND c.deleted_at IS NULL
       AND c.status = 'published'
       AND c.playable = true
       AND NOT EXISTS (
         SELECT 1 FROM commerce_products p
         WHERE p.kind = 'chapter' AND p.chapter_code = c.code AND p.status = 'published'
       )
     ORDER BY c.sort_order, c.code`,
    [chapterCode],
  )
  const freeCodes = freeRows.rows.map((r) => r.code)
  checks.push(
    asWarning(
      '免费可玩章节',
      freeCodes.length > 0,
      freeCodes.length > 0
        ? `除本章节外还有 ${freeCodes.length} 个免费的已发布可玩章节：${freeCodes.join('、')}`
        : '除本章节外没有其他免费的已发布可玩章节，新玩家将没有免费内容可玩',
    ),
  )

  // 8. warning：已有玩家进度或存档指向该章节（付费化会影响存量玩家）
  const affectedRows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM (
       SELECT user_id FROM player_progress WHERE chapter_id = $1
       UNION
       SELECT s.user_id FROM save_slots s
       JOIN save_versions v ON v.id = s.current_version_id
       WHERE v.chapter_id = $1
     ) affected`,
    [chapter.id],
  )
  const affected = Number(affectedRows.rows[0]?.n ?? 0)
  checks.push(
    asWarning(
      '存量玩家影响',
      affected === 0,
      affected === 0
        ? '没有存量玩家的章节进度或存档指向该章节'
        : `有 ${affected} 名玩家已有该章节进度或存档，付费化后需确认其访问权（建议补发权益或公告）`,
    ),
  )

  // 9. 内容完整性：必须有结局节点，除结局外每个节点都要有出口
  const endingNodes = nodes.filter((n) => n.type === 'ending' || n.type === 'chapter_end')
  const deadEnds = nodes
    .filter(
      (n) =>
        n.type !== 'ending' && n.type !== 'chapter_end' && (choicesByNode.get(n.id)?.length ?? 0) === 0,
    )
    .map((n) => n.code)
  const completeIssues: string[] = []
  if (endingNodes.length === 0) completeIssues.push('章节没有结局节点（ending / chapter_end）')
  if (deadEnds.length > 0) completeIssues.push(`没有出口且不是结局的节点：${deadEnds.join('、')}`)
  checks.push(
    asBlocker(
      '章节完整性',
      completeIssues.length === 0,
      completeIssues.length === 0
        ? `共 ${nodes.length} 个节点，结局节点 ${endingNodes.length} 个，无死路`
        : completeIssues.join('；'),
    ),
  )

  const blockers = checks.filter((c) => c.level === 'blocker' && !c.ok)
  const warnings = checks.filter((c) => c.level === 'warning' && !c.ok)
  return { chapterCode, ok: blockers.length === 0, blockers, warnings, checks }
}
