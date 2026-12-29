import { Link } from 'react-router-dom'
import { findCharacter } from '../data/characters'
import { asset } from '../lib/asset'
import type { HistoricalEventCharacter } from './types'

export interface HistoryCharacterLinkProps {
  character: HistoricalEventCharacter
  showPortrait?: boolean
}

/**
 * 历史事件里的关联人物：在人物志中有档案则链到 /characters/:id（可带头像），
 * 未入册的人物只显示姓名快照；显示文本一律用事件里的姓名，保证历史档案不被后续改名影响。
 */
export function HistoryCharacterLink({ character, showPortrait = false }: HistoryCharacterLinkProps) {
  const profile = findCharacter(character.id)

  if (!profile) {
    return <span className="history-person is-plain">{character.name}</span>
  }

  return (
    <Link
      className={`history-person${showPortrait ? ' has-portrait' : ''}`}
      to={`/characters/${profile.id}`}
    >
      {showPortrait && (
        <img
          className="history-person-portrait"
          src={asset(profile.image)}
          alt=""
          width={1350}
          height={1800}
          loading="lazy"
          decoding="async"
        />
      )}
      <span>{character.name}</span>
    </Link>
  )
}
