/**
 * 历史大事件的页面美术：全部是手写 SVG 装饰，内联在代码里。
 *
 * 不落成静态文件是有意为之——静态产物有 99 个文件上限（见 docs/art-spec.md §9.1），
 * 装饰不占名额；颜色跟随 currentColor，深浅底色通用。
 */
import { asset } from '../lib/asset'

/** 回纹角花：贴在卷首图画框的四角，同一份图形靠 CSS 镜像复用 */
export function HistoryCorner({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 34V8h26" />
      <path d="M15 29V15h14v9h-8v-4h3.5" />
    </svg>
  )
}

export interface HistoryFigureProps {
  /** 相对站点根目录的图片路径 */
  image: string
  alt: string
  caption?: string
}

/** 卷首图：裱画式画框（深色绫边 + 四角回纹角花）+ 题注 */
export function HistoryFigure({ image, alt, caption }: HistoryFigureProps) {
  return (
    <figure className="history-figure">
      <div className="history-figure-frame">
        <img src={asset(image)} alt={alt} width={1920} height={1080} decoding="async" />
        <HistoryCorner className="history-figure-corner is-tl" />
        <HistoryCorner className="history-figure-corner is-tr" />
        <HistoryCorner className="history-figure-corner is-bl" />
        <HistoryCorner className="history-figure-corner is-br" />
      </div>
      {caption && <figcaption className="history-figure-caption">{caption}</figcaption>}
    </figure>
  )
}

/** 时间轴节点：菱形金环，悬停时亮起内芯 */
export function TimelineNode() {
  return (
    <span className="timeline-node" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path className="timeline-node-ring" d="M12 2.5 21.5 12 12 21.5 2.5 12Z" />
        <path className="timeline-node-core" d="M12 7.6 16.4 12 12 16.4 7.6 12Z" />
      </svg>
    </span>
  )
}

/** 「今日无大事记」空状态：一卷未启的史册与一片枫叶 */
export function HistoryEmptyArt() {
  return (
    <svg
      className="today-empty-art"
      viewBox="0 0 160 96"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M36 22h88v52H36z" />
      <path d="M30 14v68M130 14v68" strokeWidth="3" />
      <path d="M50 38h36M50 48h60M50 58h44" opacity="0.5" />
      <path d="M104 66c2-9 9-14 18-14-1 9-8 15-18 14Z" />
      <path d="M105 65l11-9" opacity="0.6" />
    </svg>
  )
}
