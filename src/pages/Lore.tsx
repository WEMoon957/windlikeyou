import { loreEntries } from '../data/lore'
import { asset, assetSrcSet } from '../lib/asset'
import { prefersReducedMotion } from '../lib/viewport'

export default function Lore() {
  const jump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="page">
      <header className="page-head">
        <p className="page-kicker">枫国秘闻</p>
        <h1 className="page-title">卷宗</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="page-desc">六卷卷宗，记枫国、玄霄、罗幻丹、妖化、焱国与苍皇国。</p>
      </header>

      <div className="lore-wrap">
        <nav className="lore-toc" aria-label="卷宗目录">
          <p className="lore-toc-title">目录</p>
          <ol>
            {loreEntries.map((e) => (
              <li key={e.id}>
                <button onClick={() => jump(e.id)}>
                  <span>{e.volume}</span>
                  {e.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="lore-list">
          {loreEntries.map((e) => (
            <article className="lore-item" id={e.id} key={e.id}>
              <span className="lore-seal" aria-hidden="true">
                秘闻
              </span>
              <header className="lore-head">
                <p className="lore-vol">{e.volume}</p>
                <h2 className="lore-title">{e.title}</h2>
              </header>
              <p className="lore-sub">{e.subtitle}</p>
              <figure className="lore-figure">
                <img
                  src={asset(e.image)}
                  srcSet={assetSrcSet(e.image)}
                  sizes="(max-width: 980px) 100vw, 30vw"
                  alt={e.caption}
                  loading="lazy"
                  decoding="async"
                />
                <figcaption>{e.caption}</figcaption>
              </figure>
              {e.paragraphs.map((p, i) => (
                <p className="lore-p" key={i}>
                  {p}
                </p>
              ))}
              <p className="lore-source">{e.source}</p>
            </article>
          ))}
        </div>
      </div>
    </div>
  )
}
