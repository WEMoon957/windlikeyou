import { useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { chapters } from '../data/chapters'
import { asset, assetSrcSet } from '../lib/asset'
import { readingPercent, readingSuggestion } from '../lib/readingProgress'

const ENTRIES = [
  {
    to: '/story',
    title: '故事',
    sub: `共 ${chapters.length} 章 · ${chapters.map((c) => c.title).join(' / ')}`,
    desc: '枫国已经十二年没有听过乐声了。成人礼那日，李俊颖先去了听雨殿。',
    img: 'images/scenes/chapter-01-cover.webp',
    alt: '第一章封面：沉寂的宫殿与箜篌',
  },
  {
    to: '/characters',
    title: '人物志',
    sub: '八位人物',
    desc: '皇子、医女、王后与妖王——每个人都有自己的来处与去处。',
    img: 'images/characters/li-junying.webp',
    alt: '李俊颖立绘',
  },
  {
    to: '/lore',
    title: '枫国秘闻',
    sub: '六卷卷宗',
    desc: '枫国、玄霄、罗幻丹、妖化、焱国、苍皇国。',
    img: 'images/scenes/falling-maple-mountain.webp',
    alt: '月色下的落枫山',
  },
  {
    to: '/ruyi',
    title: '如意坊',
    sub: '写信 · 传信',
    desc: '有人想见，有人想说，有人想道歉，便由她替他们递个话。',
    img: 'images/scenes/ruyi-workshop.webp',
    alt: '如意坊书房',
  },
]

export default function Hall() {
  const [resume, setResume] = useState<ReturnType<typeof readingSuggestion>>(null)
  // 上一页的阅读器卸载时才写入最后一次滚动。
  useLayoutEffect(() => {
    setResume(readingSuggestion())
  }, [])

  return (
    <div className="page">
      <header className="page-head">
        <p className="page-kicker">枫国纪事 · 如意坊</p>
        <h1 className="page-title">秋枫若葵</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="page-desc">
          漫山遍野的枫叶红得似火，风过时，万千红叶纷纷扬扬，落在宫墙之上，落在青石阶前，也落在那座沉寂了十余年的听雨殿中。
        </p>
      </header>

      {resume && (
        <Link className="hall-resume" to={`/story/${resume.chapter.id}`}>
          <span className="hall-bookmark" aria-hidden="true">◆</span>
          <span>
            <small>
              {resume.next ? '下一章' : '上次读到'} · {resume.ratio === 1 ? '已读完' : resume.ratio ? `${readingPercent(resume.ratio)}%` : '未读'}
            </small>
            <strong>{resume.chapter.number}　{resume.chapter.title}</strong>
          </span>
          <span>{resume.ratio === 1 ? '回看章末' : '继续阅读'} →</span>
          <i aria-hidden="true" style={{ width: `${resume.ratio * 100}%` }} />
        </Link>
      )}

      <section className="hub-grid">
        {ENTRIES.map((e) => (
          <Link key={e.to} to={e.to} className="hub-card">
            <img
              src={asset(e.img)}
              srcSet={assetSrcSet(e.img)}
              sizes="(max-width: 760px) 100vw, 33vw"
              alt={e.alt}
              loading="lazy"
              decoding="async"
            />
            <div className="hub-body">
              <p className="hub-sub">{e.sub}</p>
              <h2 className="hub-title">{e.title}</h2>
              <p className="hub-desc">{e.desc}</p>
              <span className="hub-more">进入 →</span>
            </div>
          </Link>
        ))}
      </section>

      <section className="hall-quote">
        <p>「有些心意，终究需要一个人替你送达。」</p>
        <Link to="/story" className="btn btn-primary">
          开始阅读第一章
        </Link>
      </section>
    </div>
  )
}
