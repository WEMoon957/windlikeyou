import { useEffect, useState } from 'react'
import { gameApi } from '../api'
import BattleView from '../battle/BattleView'
import { toBattleSkill } from '../battle/skills'
import type { BattleConfig, BattleSkill } from '../battle/types'
import '../styles/vn.css'

// 临时预览入口：剧情接入点确定前的查看方式，确定后删除或改成正式入口。
// 地址后可加：?foe=beast 换成妖兽；?w=390 框进手机竖屏尺寸；?stage=2d 强制 2D 兜底舞台。
const FOES = {
  shadow: { name: '黑影', assetId: 'char-shadow-assassin' },
  beast: { name: '妖兽', assetId: 'char-yaoguai-beast' },
} as const

const makeConfig = (foe: keyof typeof FOES): BattleConfig => ({
  id: `preview-${foe}`,
  title: foe === 'beast' ? '落枫山·妖兽' : '落枫山伏击',
  backgroundAssetId: 'bg-luofeng-night',
  backgroundFocus: { x: 0.58, y: 0.45 },
  player: { name: '李俊颖', hp: 100, assetId: 'char-lijunying-alert-turn', flip: true },
  enemy: { ...FOES[foe], hp: 100 },
  previewAccuracy: 0.5,
  maxRounds: 6,
  outcomes: { win: 'win', lose: 'lose' },
})

const FRAME_CSS = `
.bt-preview-frame { position: fixed; top: 0; left: 50%; transform: translateX(-50%); z-index: 100; overflow: hidden; outline: 1px solid #333; }
.bt-preview-frame .bt-root { position: absolute; inset: 0; }
`

export default function GameBattlePreview() {
  const [result, setResult] = useState<string | null>(null)
  const [skills, setSkills] = useState<BattleSkill[] | null>(null)

  // 玩家技能：预览页也用真实数据，方便在剧情接入前验证技能在对决里的效果
  useEffect(() => {
    let cancelled = false
    void gameApi
      .listMySkills()
      .then((list) => {
        if (!cancelled) setSkills(list.map(toBattleSkill))
      })
      .catch(() => {
        if (!cancelled) setSkills([])
      })
    return () => {
      cancelled = true
    }
  }, [])
  const query = window.location.hash.split('?')[1] ?? ''
  const params = new URLSearchParams(query)
  const frameWidth = Number(params.get('w')) || 0
  const stage = params.get('stage') === '2d' ? '2d' : 'auto'
  const foe = params.get('foe') === 'beast' ? 'beast' : 'shadow'

  if (result) {
    return (
      <div className="g-loading">
        <p>结果：{result}</p>
        <button type="button" className="vn-btn" onClick={() => setResult(null)}>
          再来
        </button>
      </div>
    )
  }

  if (skills === null) {
    return (
      <div className="g-loading">
        <p>载入对决中…</p>
      </div>
    )
  }

  const battle = (
    <BattleView
      config={makeConfig(foe)}
      intro="他拔剑迎上。黑影自四面合围——"
      chapterTitle="预览"
      busy={false}
      stage={stage}
      skills={skills}
      onFinish={async (outcome) => {
        setResult(outcome)
        return true
      }}
      onExit={() => setResult('exit')}
    />
  )

  if (!frameWidth) return battle
  return (
    <div className="bt-preview-frame" style={{ width: frameWidth, height: Math.min(844, window.innerHeight) }}>
      <style>{FRAME_CSS}</style>
      {battle}
    </div>
  )
}
