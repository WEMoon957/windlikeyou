/**
 * 如意坊的 URL 预填规则（纯函数）。
 *
 * 活动页通过 /ruyi?to=&title=&body= 预填信件。规则只有一条：玩家已经写下的内容绝不覆盖。
 * - 标题、正文：对应字段为空时才填；
 * - 收信人：只有玩家还没选过（仍是默认收信人）且预填对象在可选名单里时才填。
 */

export interface LetterDraft {
  to: string
  title: string
  body: string
}

export interface LetterPrefill {
  to?: string | null
  title?: string | null
  body?: string | null
}

export interface LetterPrefillResult {
  draft: LetterDraft
  /** 哪些字段真的被预填了 */
  applied: { to: boolean; title: boolean; body: boolean }
}

export function hasLetterPrefill(prefill: LetterPrefill): boolean {
  return Boolean(prefill.to || prefill.title || prefill.body)
}

export function resolveLetterPrefill(
  draft: LetterDraft,
  prefill: LetterPrefill,
  recipients: readonly string[],
  defaultTo: string,
): LetterPrefillResult {
  const applied = { to: false, title: false, body: false }
  const next: LetterDraft = { ...draft }

  if (prefill.title && !draft.title) {
    next.title = prefill.title
    applied.title = true
  }
  if (prefill.body && !draft.body) {
    next.body = prefill.body
    applied.body = true
  }
  if (prefill.to && recipients.includes(prefill.to) && (!draft.to || draft.to === defaultTo)) {
    next.to = prefill.to
    applied.to = true
  }

  return { draft: next, applied }
}
