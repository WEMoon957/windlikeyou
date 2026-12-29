import { Link, useParams } from 'react-router-dom'
import { characters, findCharacter } from '../data/characters'
import { asset, assetSrcSet } from '../lib/asset'
import NotFound from './NotFound'

export default function CharacterDetail() {
  const { id } = useParams()
  const character = findCharacter(id)

  if (!character) {
    return (
      <NotFound
        title="人物不存在"
        note="这位人物尚未载入人物志，或链接中的人物编号有误。"
        backTo="/characters"
        backLabel="返回人物志"
      />
    )
  }

  const index = characters.findIndex((c) => c.id === character.id)
  const prev = characters[(index - 1 + characters.length) % characters.length]
  const next = characters[(index + 1) % characters.length]

  return (
    <div className="page">
      <Link to="/characters" className="back-link">
        ← 返回人物志
      </Link>

      <div className="detail">
        <figure className="detail-figure">
          <img
            src={asset(character.image)}
            srcSet={assetSrcSet(character.image)}
            sizes="(max-width: 980px) 460px, 38vw"
            alt={`${character.name}立绘`}
            width={1350}
            height={1800}
            decoding="async"
          />
          <figcaption>
            {character.name} · {character.faction}
          </figcaption>
        </figure>

        <div className="detail-body">
          <p className="detail-appear">{character.appear}</p>
          <h1 className="detail-name">{character.name}</h1>
          <p className="detail-identity">{character.identity}</p>

          {character.quote && <blockquote className="detail-quote">「{character.quote}」</blockquote>}

          <section className="detail-section">
            <h2>人物</h2>
            {character.bio.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>

          <section className="detail-section">
            <h2>配色</h2>
            <div className="palette">
              {character.palette.map((p) => (
                <span className="chip" key={p.name}>
                  <i style={{ background: p.hex }} />
                  {p.name}
                </span>
              ))}
            </div>
          </section>

          <section className="detail-section">
            <h2>关键词</h2>
            <div className="tags">
              {character.keywords.map((k) => (
                <span className="tag" key={k}>
                  {k}
                </span>
              ))}
            </div>
          </section>

          <section className="detail-section">
            <h2>关联</h2>
            <ul className="relations">
              {character.relations.map((r) => (
                <li key={r.name}>
                  {r.id ? <Link to={`/characters/${r.id}`}>{r.name}</Link> : <span>{r.name}</span>}
                  <em>{r.note}</em>
                </li>
              ))}
            </ul>
          </section>

          <nav className="detail-nav" aria-label="人物切换">
            <Link to={`/characters/${prev.id}`}>← {prev.name}</Link>
            <Link to={`/characters/${next.id}`}>{next.name} →</Link>
          </nav>
        </div>
      </div>
    </div>
  )
}
