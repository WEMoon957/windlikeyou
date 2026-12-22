import { useNavigate } from 'react-router-dom'
import EventPromo from '../components/EventPromo'
import MapleLeaves from '../components/MapleLeaves'
import { asset } from '../lib/asset'

export default function Home() {
  const navigate = useNavigate()

  return (
    <div className="cover">
      <img className="cover-bg" src={asset('images/scenes/home-maple.webp')} alt="" />
      <div className="cover-veil" />
      <MapleLeaves />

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
      </div>

      <p className="cover-vertical" aria-hidden="true">
        枫国纪事
      </p>

      <EventPromo />
    </div>
  )
}
