import { Link } from 'react-router-dom'
import { characters } from '../data/characters'
import { asset, assetSrcSet } from '../lib/asset'

export default function Characters() {
  return (
    <div className="page">
      <header className="page-head">
        <p className="page-kicker">枫国纪事</p>
        <h1 className="page-title">人物志</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="page-desc">八位人物，八种来处。点击卡片，查看人物详情。</p>
      </header>

      <figure className="banner">
        <img
          src={asset('images/scenes/tingyu-palace.webp')}
          srcSet={assetSrcSet('images/scenes/tingyu-palace.webp')}
          sizes="100vw"
          alt="听雨殿：窗前的箜篌与落枫"
          width={1920}
          height={1080}
          decoding="async"
        />
      </figure>

      <section className="char-grid">
        {characters.map((c) => (
          <Link key={c.id} to={`/characters/${c.id}`} className="char-card">
            <div className="char-thumb">
              <img
                src={asset(c.image)}
                srcSet={assetSrcSet(c.image)}
                sizes="(max-width: 760px) 45vw, (max-width: 980px) 30vw, 22vw"
                alt={`${c.name}立绘`}
                width={1350}
                height={1800}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="char-body">
              <h2 className="char-name">{c.name}</h2>
              <p className="char-identity">{c.identity}</p>
              <p className="char-short">{c.short}</p>
              <span className="char-more">查看详情 →</span>
            </div>
          </Link>
        ))}
      </section>
    </div>
  )
}
