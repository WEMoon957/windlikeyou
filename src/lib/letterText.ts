/** 如意坊信件的纯文本排版（复制与预览共用，抽出来便于单测） */
export interface LetterLike {
  to: string
  title: string
  body: string
  from: string
  date: string
}

export function letterText(l: LetterLike): string {
  return [
    '【如意坊 · 传信】',
    `致：${l.to}`,
    `标题：${l.title}`,
    '',
    l.body,
    '',
    `—— ${l.from || '无名氏'}　顿首`,
    `枫国 · ${l.date}`,
  ].join('\n')
}
