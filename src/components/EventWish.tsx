/**
 * 心愿记录：只写本机，不上传，也不进剧情存档。
 * 支持新增、编辑、删除；写入成功后才更新界面，存储不可用时保留原状态并提示玩家。
 * 活动结束后（locked）只读陈列，不再允许新增 / 修改 / 删除。
 */
import { useCallback, useState } from 'react'
import type { FestivalEvent, FestivalWish } from '../data/events'
import {
  addWish,
  browserStore,
  normalizeWishText,
  readWishes,
  removeWish,
  updateWish,
  writeWishes,
} from '../lib/eventPlay'
import type { KeyValueStore, WishItem } from '../lib/eventPlay'
import { useNotice } from '../lib/useNotice'

interface EventWishProps {
  event: FestivalEvent
  wish: FestivalWish
  locked?: boolean
  store?: KeyValueStore
}

export default function EventWish({ event, wish, locked = false, store = browserStore }: EventWishProps) {
  const [items, setItems] = useState<WishItem[]>(() => readWishes(store, event.id))
  const [text, setText] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [notice, setNotice] = useNotice()

  const commit = useCallback(
    (next: WishItem[]): boolean => {
      if (!writeWishes(store, event.id, next)) {
        setNotice('浏览器拒绝写入本地存储，心愿没能保存。')
        return false
      }
      setItems(next)
      return true
    },
    [event.id, setNotice, store],
  )

  const submit = useCallback(() => {
    const next = addWish(items, text, new Date(), wish.maxLength)
    if (next.length === items.length) {
      setNotice('先写下一句心愿再保存。')
      return
    }
    if (!commit(next)) return
    setNotice('')
    setText('')
  }, [commit, items, setNotice, text, wish.maxLength])

  const startEdit = useCallback((item: WishItem) => {
    setNotice('')
    setEditingId(item.id)
    setEditingText(item.text)
  }, [setNotice])

  const cancelEdit = useCallback(() => {
    setEditingId(null)
    setEditingText('')
  }, [])

  const saveEdit = useCallback(() => {
    if (!editingId) return
    const current = items.find((item) => item.id === editingId)
    const normalized = normalizeWishText(editingText, wish.maxLength)
    if (!normalized) {
      setNotice('心愿不能为空。')
      return
    }
    if (current && current.text === normalized) {
      setNotice('')
      cancelEdit()
      return
    }
    const next = updateWish(items, editingId, editingText, new Date(), wish.maxLength)
    if (!commit(next)) return
    setNotice('')
    cancelEdit()
  }, [cancelEdit, commit, editingId, editingText, items, setNotice, wish.maxLength])

  const remove = useCallback(
    (id: string) => {
      if (!commit(removeWish(items, id))) return
      setNotice('')
      if (editingId === id) cancelEdit()
    },
    [cancelEdit, commit, editingId, items, setNotice],
  )

  return (
    <section className="event-block wish-block" id={`${event.id}-wish`}>
      <div className="event-block-head">
        <h2 className="event-block-title">{wish.title}</h2>
        <p className="event-countdown">{locked ? '往期记录' : '只留在这台设备上'}</p>
      </div>
      <p className="event-block-desc">{wish.desc}</p>

      {locked ? (
        items.length === 0 ? (
          <p className="wish-empty">{wish.emptyText}</p>
        ) : (
          <ul className="wish-list">
            {items.map((item) => (
              <li className="wish-item" key={item.id}>
                <p className="wish-text">{item.text}</p>
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          <div className="wish-form">
            <label className="sr-only" htmlFor={`${event.id}-wish-input`}>
              写下心愿
            </label>
            <textarea
              id={`${event.id}-wish-input`}
              className="wish-input"
              maxLength={wish.maxLength}
              placeholder={wish.placeholder}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="wish-form-foot">
              <span className="wish-count">
                {text.trim().length} / {wish.maxLength}
              </span>
              <button className="btn btn-primary" type="button" onClick={submit}>
                写下心愿
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <p className="wish-empty">{wish.emptyText}</p>
          ) : (
            <ul className="wish-list">
              {items.map((item) => (
                <li className="wish-item" key={item.id}>
                  {editingId === item.id ? (
                    <div className="wish-edit">
                      <label className="sr-only" htmlFor={`${event.id}-wish-edit`}>
                        修改心愿
                      </label>
                      <textarea
                        id={`${event.id}-wish-edit`}
                        className="wish-input"
                        maxLength={wish.maxLength}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                      />
                      <div className="wish-actions">
                        <button className="btn btn-sm btn-primary" type="button" onClick={saveEdit}>
                          保存
                        </button>
                        <button className="btn btn-sm" type="button" onClick={cancelEdit}>
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="wish-text">{item.text}</p>
                      <div className="wish-actions">
                        <button className="btn btn-sm" type="button" onClick={() => startEdit(item)}>
                          修改
                        </button>
                        <button className="btn btn-sm danger" type="button" onClick={() => remove(item.id)}>
                          删除
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {notice && <p className="toast">{notice}</p>}
    </section>
  )
}
