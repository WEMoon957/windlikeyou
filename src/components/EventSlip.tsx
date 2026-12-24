/**
 * 签纸：冬至消寒签与平安夜祝签共用。
 *
 * 密封态（sealed）只渲染占位文案，签文与祝语在密封分支里根本不会被读取——
 * 抽签的意义就在拆开的那一刻，DOM 里不能提前出现签文。
 */
interface EventSlipProps {
  /** 签面印记，如「寒」「安」 */
  mark: string
  label: string
  /** 签文：仅在已拆开时传入 */
  verse?: string
  /** 祝语：仅在已拆开时传入 */
  wish?: string
  sealed?: boolean
  sealedVerse?: string
  sealedWish?: string
}

export default function EventSlip({
  mark,
  label,
  verse,
  wish,
  sealed = false,
  sealedVerse = '签还没有拆',
  sealedWish = '抽一支，看看今天的签写的是什么。',
}: EventSlipProps) {
  return (
    <div className={`event-slip${sealed ? ' is-sealed' : ''}`}>
      <span className="event-slip-mark" aria-hidden="true">
        {mark}
      </span>
      <p className="event-slip-label">{label}</p>
      {sealed ? (
        <>
          <p className="event-slip-verse">{sealedVerse}</p>
          <p className="event-slip-wish">{sealedWish}</p>
        </>
      ) : (
        <>
          <p className="event-slip-verse">{verse}</p>
          <p className="event-slip-wish">{wish}</p>
        </>
      )}
    </div>
  )
}
