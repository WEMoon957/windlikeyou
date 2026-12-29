import { useNavigate } from 'react-router-dom'
import CoverLeaves from '../components/CoverLeaves'
import EventEntries from '../components/EventEntries'
import EventPromo from '../components/EventPromo'
import { asset, assetSrcSet } from '../lib/asset'

export default function Home() {
  const navigate = useNavigate()

  return (
    <main className="cover" id="main-content" tabIndex={-1}>
      <img
        className="cover-bg"
        src={asset('images/scenes/home-maple.webp')}
        srcSet={assetSrcSet('images/scenes/home-maple.webp')}
        sizes="100vw"
        alt=""
        width={1920}
        height={1080}
        decoding="async"
        fetchPriority="high"
      />
      <div className="cover-veil" />
      <CoverLeaves />

      <div className="cover-inner">
        <p className="cover-kicker">东方奇幻 · 原创小说</p>
        <h1 className="cover-title">
          <span>秋枫</span>
          <span>若葵</span>
        </h1>
        <p className="cover-sub">枫国纪事 · 如意坊</p>
        <p className="cover-quote">「有些心意，终究需要一个人替你送达。」</p>
        <button className="btn-enter" onClick={() => navigate('/hall')}>
          推开如意坊的门
        </button>

        {/* 正在进行的活动入口：多个活动并列，不靠弹窗打断 */}
        <EventEntries />
      </div>

      <p className="cover-vertical" aria-hidden="true">
        枫国纪事
      </p>

      <EventPromo />
    </main>
  )
}
