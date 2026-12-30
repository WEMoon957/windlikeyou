/**
 * 最小测试内容：与生产种子结构一致，但只含一条可完整走通的章节。
 * 节点图：
 *   start(入口) --next--> mid
 *   mid --choice ask--> ask --next--> mid        （效果：trust +10、关系 +150 被夹到上限 100）
 *   mid --interact take--> clue --next--> mid   （效果：发放线索 clue-a）
 *   mid --choice leave--> end                    （条件：拥有 clue-a 且 trust >= 10）
 *   end（效果：完成章节、解锁结局 end-a、变量 finished=true）
 *   orphan：不可达节点，用于验证 NODE_NOT_REACHABLE
 */
import type { Queryable } from '../src/database/client'

export const TEST_STORY_SLUG = 'fengguo-jishi'
export const TEST_CHAPTER = 'ch1'
export const TEST_CHAPTER_UNPLAYABLE = 'ch2'

interface IdRow {
  id: string
}

export async function seedTestContent(tx: Queryable): Promise<void> {
  const one = async (sql: string, params: unknown[] = []): Promise<IdRow> => {
    const { rows } = await tx.query<IdRow>(sql, params)
    return rows[0]
  }

  const story = await one(
    `INSERT INTO stories (slug, title, status) VALUES ($1, '测试故事', 'published') RETURNING id`,
    [TEST_STORY_SLUG],
  )

  const charA = await one(
    `INSERT INTO story_characters (story_id, code, name, status, sort_order)
     VALUES ($1, 'char-a', '甲', 'published', 0) RETURNING id`,
    [story.id],
  )
  const charB = await one(
    `INSERT INTO story_characters (story_id, code, name, status, sort_order)
     VALUES ($1, 'char-b', '乙', 'published', 1) RETURNING id`,
    [story.id],
  )
  await tx.query(
    `INSERT INTO story_character_relations
       (story_id, from_character_id, to_character_id, kind, initial_value, min_value, max_value, status)
     VALUES ($1, $2, $3, 'trust', 0, 0, 100, 'published')`,
    [story.id, charA.id, charB.id],
  )

  // 历史大事件：3 条已发布 + 1 条草稿（草稿任何公开接口都不可见）
  const historicalEvent = (
    code: string,
    title: string,
    eventDate: string,
    category: string,
    importance: string,
    status: 'draft' | 'published',
    relatedCharacters: { id: string; name: string }[] = [],
    relatedEventIds: string[] = [],
    image: { src: string; alt: string; caption?: string } | null = null,
  ) =>
    tx.query(
      `INSERT INTO historical_events
         (code, title, event_date, category, importance, summary, content, historical_significance,
          related_characters, related_event_ids, event_status, status, created_at, updated_at,
          image, image_alt, image_caption)
       VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9::jsonb,$10::text[],'occurred',$11,
               '2026-12-23T00:00:00Z','2026-12-23T00:00:00Z',$12,$13,$14)`,
      [
        code,
        title,
        eventDate,
        category,
        importance,
        `${title}摘要`,
        `${title}正文`,
        `${title}历史意义`,
        JSON.stringify(relatedCharacters),
        relatedEventIds,
        status,
        image?.src ?? null,
        image?.alt ?? null,
        image?.caption ?? null,
      ],
    )

  await historicalEvent('evt-old', '旧日文化纪事', '2024-05-01', 'culture', 'record', 'published')
  await historicalEvent('evt-treaty', '枫国通商条约', '2025-06-01', 'diplomacy', 'national', 'published')
  await historicalEvent(
    'evt-palace',
    '新皇宫落成',
    '2026-12-23',
    'royal',
    'national_major',
    'published',
    [{ id: 'char-a', name: '甲' }],
    ['evt-treaty', 'evt-draft', 'evt-old', 'evt-old', 'evt-missing', 'evt-palace'],
    { src: 'images/history/evt-palace.webp', alt: '新皇宫落成插画', caption: '插画题注' },
  )
  await historicalEvent(
    'evt-draft',
    '未发布的草稿事件',
    '2026-12-30',
    'royal',
    'national_major',
    'draft',
  )

  const scene = await one(
    `INSERT INTO story_scenes (story_id, code, name, status, investigable, sort_order)
     VALUES ($1, 'scene-x', '书房', 'published', true, 0) RETURNING id`,
    [story.id],
  )

  const chapter = await one(
    `INSERT INTO story_chapters
       (story_id, code, number_label, title, status, version, playable, note, sort_order, published_at)
     VALUES ($1, $2, '第一章', '测试章节', 'published', 1, true, '', 0, now()) RETURNING id`,
    [story.id, TEST_CHAPTER],
  )
  await tx.query(`INSERT INTO chapter_versions (chapter_id, version, status) VALUES ($1, 1, 'published')`, [chapter.id])

  const unplayable = await one(
    `INSERT INTO story_chapters
       (story_id, code, number_label, title, status, version, playable, note, sort_order, published_at)
     VALUES ($1, $2, '第二章', '未开放章节', 'published', 1, false, '', 1, now()) RETURNING id`,
    [story.id, TEST_CHAPTER_UNPLAYABLE],
  )
  await tx.query(`INSERT INTO chapter_versions (chapter_id, version, status) VALUES ($1, 1, 'published')`, [
    unplayable.id,
  ])

  const draft = await one(
    `INSERT INTO story_chapters
       (story_id, code, number_label, title, status, version, playable, note, sort_order)
     VALUES ($1, 'ch-draft', '草稿章', '未审核章节', 'draft', 1, false, '', 2) RETURNING id`,
    [story.id],
  )
  await tx.query(`INSERT INTO chapter_versions (chapter_id, version, status) VALUES ($1, 1, 'draft')`, [draft.id])

  const clueA = await one(
    `INSERT INTO story_clues (story_id, code, title, summary, source, scene_id, status, sort_order)
     VALUES ($1, 'clue-a', '线索甲', '摘要甲', '第一章', $2, 'published', 0) RETURNING id`,
    [story.id, scene.id],
  )
  await one(
    `INSERT INTO story_clues (story_id, code, title, summary, source, status, sort_order)
     VALUES ($1, 'clue-b', '线索乙', '摘要乙', '第一章', 'published', 1) RETURNING id`,
    [story.id],
  )
  await one(
    `INSERT INTO story_clues (story_id, code, title, summary, source, status, sort_order)
     VALUES ($1, 'clue-draft', '未审核线索', '', '', 'draft', 2) RETURNING id`,
    [story.id],
  )
  await tx.query('INSERT INTO story_clue_characters (clue_id, character_id) VALUES ($1, $2)', [clueA.id, charA.id])

  await one(
    `INSERT INTO story_endings (story_id, code, title, kind, description, status, sort_order)
     VALUES ($1, 'end-a', '结局甲', '主线', '描述', 'published', 0) RETURNING id`,
    [story.id],
  )
  await one(
    `INSERT INTO story_endings (story_id, code, title, kind, description, status, sort_order)
     VALUES ($1, 'end-draft', '未审核结局', '', '', 'draft', 1) RETURNING id`,
    [story.id],
  )

  await tx.query(
    `INSERT INTO content_revisions (entity_type, entity_id, version, payload, status)
     VALUES ('placeholder', 'ph-1', 1, $1, 'pending_author')`,
    [JSON.stringify({ title: '待作者确认的设定' })],
  )

  // 技能：test_offense 由解锁条件（取得线索）解锁；test_effect 由关键节点的 unlock_skill 效果解锁
  const skillTest = await one(
    `INSERT INTO story_skills
       (story_id, code, title, description, kind, resource_code, unlock_hint,
        power_variable, damage_power_weight, heal_power_weight, status, sort_order)
     VALUES ($1, 'test_offense', '测试技能', '条件解锁的测试技能', 'offense', 'insight', '取得线索后解锁',
             'trust', 2, 0, 'published', 0) RETURNING id`,
    [story.id],
  )
  await tx.query(
    `INSERT INTO story_skill_levels (skill_id, level, damage, heal, cooldown, cost)
     VALUES ($1, 1, 10, 0, 3, 0), ($1, 2, 16, 0, 2, 2), ($1, 3, 24, 0, 1, 5)`,
    [skillTest.id],
  )
  await tx.query(
    `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
     VALUES ('skill', $1, 'has_clue', 'clue-a', 'eq', 'true'::jsonb, 0)`,
    [skillTest.id],
  )

  const skillEffect = await one(
    `INSERT INTO story_skills
       (story_id, code, title, description, kind, resource_code, unlock_hint,
        power_variable, damage_power_weight, heal_power_weight, status, sort_order)
     VALUES ($1, 'test_effect', '节点解锁技能', '由关键节点解锁的测试技能', 'support', 'insight', '关键节点后解锁',
             'trust', 0, 1, 'published', 1) RETURNING id`,
    [story.id],
  )
  await tx.query(
    `INSERT INTO story_skill_levels (skill_id, level, damage, heal, cooldown, cost)
     VALUES ($1, 1, 0, 5, 4, 0), ($1, 2, 0, 8, 3, 3)`,
    [skillEffect.id],
  )

  // 永远不会被解锁的技能：验证「未获得的技能不能升级」
  const skillLocked = await one(
    `INSERT INTO story_skills
       (story_id, code, title, description, kind, resource_code, unlock_hint,
        power_variable, damage_power_weight, heal_power_weight, status, sort_order)
     VALUES ($1, 'test_locked', '未解锁技能', '没有解锁条件的技能', 'heal', 'insight', '尚未解锁',
             'trust', 0, 1, 'published', 2) RETURNING id`,
    [story.id],
  )
  await tx.query(
    `INSERT INTO story_skill_levels (skill_id, level, damage, heal, cooldown, cost)
     VALUES ($1, 1, 0, 6, 3, 0)`,
    [skillLocked.id],
  )

  // 以「已获得技能」为条件的技能：验证 has_skill 条件可以落库并参与求值
  const skillGate = await one(
    `INSERT INTO story_skills
       (story_id, code, title, description, kind, resource_code, unlock_hint,
        power_variable, damage_power_weight, heal_power_weight, status, sort_order)
     VALUES ($1, 'test_skill_gate', '技能解锁技能', '以已获得技能为条件的技能', 'support', 'insight', '掌握银针渡厄后领悟',
             'trust', 0, 1, 'published', 3) RETURNING id`,
    [story.id],
  )
  await tx.query(
    `INSERT INTO story_skill_levels (skill_id, level, damage, heal, cooldown, cost)
     VALUES ($1, 1, 0, 4, 5, 0)`,
    [skillGate.id],
  )
  await tx.query(
    `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
     VALUES ('skill', $1, 'has_skill', 'test_offense', 'eq', 'true'::jsonb, 0)`,
    [skillGate.id],
  )

  const node = async (code: string, type: string, text: string, isEntry = false, speaker?: string): Promise<string> =>
    (
      await one(
        `INSERT INTO story_nodes (chapter_id, version, code, type, text, is_entry, speaker_character_id, scene_id, sort_order)
         VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [chapter.id, code, type, text, isEntry, speaker ?? null, scene.id, 0],
      )
    ).id

  const start = await node('start', 'narration', '开场', true)
  const mid = await node('mid', 'dialogue', '中段', false, charA.id)
  const ask = await node('ask', 'dialogue', '询问结果', false, charA.id)
  const clue = await node('clue', 'clue', '发现线索', false)
  const end = await node('end', 'chapter_end', '章节结束')
  await node('orphan', 'dialogue', '不可达节点')

  const choice = async (
    nodeId: string,
    kind: 'choice' | 'next' | 'interact',
    code: string,
    label: string,
    target: string,
  ): Promise<string> =>
    (
      await one(
        `INSERT INTO story_choices (node_id, kind, code, label, target_node_id, sort_order)
         VALUES ($1, $2, $3, $4, $5, 0) RETURNING id`,
        [nodeId, kind, code, label, target],
      )
    ).id

  await choice(start, 'next', 'go', '继续', mid)
  const askChoice = await choice(mid, 'choice', 'ask', '询问', ask)
  const takeChoice = await choice(mid, 'interact', 'take', '翻找', clue)
  const leaveChoice = await choice(mid, 'choice', 'leave', '离开', end)
  await choice(ask, 'next', 'back', '返回', mid)
  await choice(clue, 'next', 'back', '返回', mid)

  const condition = (ownerId: string, kind: string, subject: string, operator: string, value: unknown) =>
    tx.query(
      `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
       VALUES ('choice', $1, $2, $3, $4, $5, 0)`,
      [ownerId, kind, subject, operator, JSON.stringify(value)],
    )
  await condition(leaveChoice, 'has_clue', 'clue-a', 'eq', true)
  await condition(leaveChoice, 'variable', 'trust', 'gte', 10)

  const effect = (ownerType: 'choice' | 'node', ownerId: string, kind: string, subject: string, value: unknown) =>
    tx.query(
      `INSERT INTO story_effects (owner_type, owner_id, kind, subject, value, sort_order)
       VALUES ($1, $2, $3, $4, $5, 0)`,
      [ownerType, ownerId, kind, subject, JSON.stringify(value)],
    )
  await effect('choice', askChoice, 'add_variable', 'trust', 10)
  await effect('choice', askChoice, 'change_relationship', 'char-a:trust', 150)
  await effect('choice', askChoice, 'grant_resource', 'insight', 3)
  await effect('choice', takeChoice, 'grant_clue', 'clue-a', null)
  await effect('node', clue, 'grant_resource', 'insight', 1)
  await effect('node', clue, 'unlock_skill', 'test_effect', null)
  await effect('node', end, 'complete_chapter', '', null)
  await effect('node', end, 'unlock_ending', 'end-a', null)
  await effect('node', end, 'set_variable', 'finished', true)
}
