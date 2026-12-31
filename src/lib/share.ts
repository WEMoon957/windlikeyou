/**
 * 分享能力封装：按 Web Share API → 剪贴板 API → 临时 textarea + execCommand 的顺序降级，
 * 全部不可用时返回 manual，由界面提示用户手动复制。依赖均可注入，方便测试。
 */

export type ShareMethod = 'web-share' | 'clipboard' | 'manual'

export interface ShareInput {
  title: string
  text: string
  url?: string
}

export interface ShareResult {
  method: ShareMethod
  ok: boolean
}

export interface ShareDeps {
  /** 自定义 navigator.share；传 null 表示视为不可用 */
  share?: ((data: { title: string; text: string; url: string }) => Promise<void> | void) | null
  /** 自定义 navigator.clipboard.writeText；传 null 表示视为不可用 */
  clipboard?: ((text: string) => Promise<void>) | null
  /** 自定义临时 textarea + execCommand('copy') 降级；传 null 表示视为不可用 */
  fallbackCopy?: ((text: string) => boolean | Promise<boolean>) | null
  /** 自定义当前页面地址（默认 window.location.href） */
  href?: string
}

/** 拼接复制 / 手动分享用的纯文本：标题、正文、链接各占一行，空行省略 */
export function shareText({ title, text, url }: ShareInput): string {
  return [title, text, url]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join('\n')
}

function currentHref(deps: ShareDeps): string {
  if (typeof deps.href === 'string') return deps.href
  if (typeof window !== 'undefined' && window.location) return window.location.href
  return ''
}

function defaultShare(): ShareDeps['share'] {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    return (data) => navigator.share(data)
  }
  return null
}

function defaultClipboard(): ShareDeps['clipboard'] {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    return (text) => navigator.clipboard.writeText(text)
  }
  return null
}

function defaultFallbackCopy(): NonNullable<ShareDeps['fallbackCopy']> {
  return (text) => {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.top = '-9999px'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      textarea.setSelectionRange(0, textarea.value.length)
      const ok = document.execCommand('copy')
      document.body.removeChild(textarea)
      return ok
    } catch {
      return false
    }
  }
}

/**
 * 分享一段内容：web-share → clipboard → execCommand → manual。
 * 任何一步抛错都不外抛，只会继续降级。
 */
export async function shareContent(input: ShareInput, deps: ShareDeps = {}): Promise<ShareResult> {
  const url = input.url ?? currentHref(deps)
  const share = deps.share === undefined ? defaultShare() : deps.share
  if (share) {
    try {
      await share({ title: input.title, text: input.text, url })
      return { method: 'web-share', ok: true }
    } catch {
      /* 用户取消或系统分享不可用：继续走复制降级 */
    }
  }

  const text = shareText({ ...input, url })
  const clipboard = deps.clipboard === undefined ? defaultClipboard() : deps.clipboard
  if (clipboard) {
    try {
      await clipboard(text)
      return { method: 'clipboard', ok: true }
    } catch {
      /* 剪贴板权限被拒：继续走 execCommand 降级 */
    }
  }

  const fallback = deps.fallbackCopy === undefined ? defaultFallbackCopy() : deps.fallbackCopy
  if (fallback) {
    try {
      if (await fallback(text)) return { method: 'clipboard', ok: true }
    } catch {
      /* 忽略：落到 manual */
    }
  }

  return { method: 'manual', ok: false }
}
