import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { asset } from '../../lib/asset'
import { gameApi } from '../api'
import { SAVE_SLOTS } from '../api/localGameApi'
import type { SaveSlot } from '../api/contract'
import { useGame } from '../GameContext'

const CARDS = [
  {
    to: '/game/story',
    title: '剧情主线',
    desc: '章节列表与改编进度。',
    img: 'images/scenes/chapter-01-cover.webp',
    alt: '第一章封面：沉寂的宫殿与箜篌',
  },
  {
    to: '/game/world',
    title: '世界探索',
    desc: '如意坊、落枫山、枫国王城与摘星台。',
    img: 'images/scenes/falling-maple-mountain.webp',
    alt: '月色下的落枫山',
  },
  {
    to: '/game/characters',
    title: '角色图鉴',
    desc: '八位人物的立绘、身份与经历。',
    img: 'images/characters/ruokui.webp',
    alt: '若葵立绘',
  },
  {
    to: '/game/clues',
    title: '线索档案',
    desc: '已确认的线索与出处。',
    img: 'images/scenes/ruyi-workshop.webp',
    alt: '如意坊书房',
  },
  {
    to: '/game/endings',
    title: '结局收藏',
    desc: '已解锁的结局。',
    img: 'images/scenes/home-maple.webp',
    alt: '秋日枫林与远处的宫城',
  },
  {
    to: '/game/progress',
    title: '我的进度',
    desc: '游客档案、存档与数据管理。',
    img: 'images/characters/li-junying.webp',
    alt: '李俊颖立绘',
  },
]

export default function GameHall() {
  const { session, profile, error } = useGame()
  const [saves, setSaves] = useState<SaveSlot[]>([])
  const [clueTotal, setClueTotal] = useState(0)

  useEffect(() => {
    let alive = true
    void (async () => {
      const [s, c] = await Promise.all([gameApi.listSaves(), gameApi.listClues()])
      if (!alive) return
      setSaves(s)
      setClueTotal(c.length)
    })()
    return () => {
      alive = false
    }
  }, [])

  const latest = [...saves].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  const collected = profile?.collectedClueIds.length ?? 0
  // 「继续」应直接回到正在进行的章节：优先用当前档案位置，其次用最近存档所在的章节
  const resumeChapterId = profile?.currentChapterId ?? latest?.chapterId ?? null

  return (
    <section>
      {error && <p className="g-notice">读取本地数据失败：{error}</p>}

      <div className="g-status">
        <span>
          游客 ID（本地）：<b>{session ? session.guestId.slice(0, 8) : '—'}</b>
        </span>
        <span>
          已收录线索：<b>{collected} / {clueTotal}</b>
        </span>
        <span>
          存档：<b>{saves.length} / {SAVE_SLOTS.length}</b>
        </span>
        <span>
          账号：<b>{session?.account ? '已绑定' : '未绑定'}</b>
        </span>
      </div>

      <div className="g-cta">
        {resumeChapterId ? (
          <Link className="g-btn primary" to={`/game/story/${resumeChapterId}/play`}>
            {profile?.currentChapterId ? '继续当前剧情' : `继续：${latest?.name ?? '存档'}`}
          </Link>
        ) : (
          <Link className="g-btn primary" to="/game/story">
            进入剧情主线
          </Link>
        )}
      </div>

      <div className="g-grid">
        {CARDS.map((c) => (
          <Link key={c.to} to={c.to} className="g-card">
            <span className="g-card-img">
              <img src={asset(c.img)} alt={c.alt} width={1920} height={1080} loading="lazy" />
            </span>
            <span className="g-card-body">
              <span className="g-card-title">{c.title}</span>
              <span className="g-card-desc">{c.desc}</span>
              <span className="g-card-more">进入 →</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}
