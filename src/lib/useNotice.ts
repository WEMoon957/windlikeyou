/**
 * 页面内的短提示：出现后自动清掉，避免一直盖在内容上。
 */
import { useEffect, useState } from 'react'

export function useNotice(): [string, (value: string) => void] {
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 2400)
    return () => window.clearTimeout(id)
  }, [notice])

  return [notice, setNotice]
}
