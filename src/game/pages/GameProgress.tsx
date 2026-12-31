import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ensureSession, gameApi } from '../api'
import type {
  LocalMigrationPayload,
  NotifyStatus,
  MigrationPreview,
  MigrationSelection,
  MigrationSelectionAction,
  SaveSlot,
} from '../api/contract'
import { collectLocalMigrationPayload } from '../api/localMigration'
import { backupFileName, exportLocalBackup, importLocalBackup, parseLocalBackup } from '../api/localBackup'
import { SAVE_SLOTS } from '../api/localGameApi'
import { browserStore } from '../api/storage'
import { GameError, GameLoading } from '../components/AsyncState'
import { useGame } from '../GameContext'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'

type AuthTab = 'login' | 'register' | 'bind'

const AUTH_TABS: { key: AuthTab; label: string }[] = [
  { key: 'login', label: '登录' },
  { key: 'register', label: '注册' },
  { key: 'bind', label: '绑定当前游客' },
]

const formatTime = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false })
}

export default function GameProgress() {
  const { session, profile, ready, error: contextError, mode, refresh } = useGame()
  const copy = gameModeCopy(mode)
  const [saveName, setSaveName] = useState('')
  const [toast, setToast] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  // 账号（仅 HTTP 模式）
  const [authTab, setAuthTab] = useState<AuthTab>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [resetPassword, setResetPassword] = useState('')

  // 本机数据迁移向导（仅 HTTP 模式）
  const [localPayload, setLocalPayload] = useState<LocalMigrationPayload | null>(null)
  const [preview, setPreview] = useState<MigrationPreview | null>(null)
  const [selections, setSelections] = useState<Record<number, MigrationSelectionAction>>({})
  const [migrationDone, setMigrationDone] = useState('')
  const backupInput = useRef<HTMLInputElement | null>(null)

  /** 导出本机游戏数据为 JSON 文件（单机备份） */
  const exportBackup = () => {
    void run(async () => {
      const backup = exportLocalBackup(browserStore())
      if (!backup) return '本机没有可导出的游戏数据'
      const name = backupFileName()
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      return `已导出存档文件：${name}`
    })
  }

  /** 从备份文件整体恢复本机游戏数据；不合法时说明原因，不写任何数据 */
  const importBackup = (file: File) => {
    void run(async () => {
      const parsed = parseLocalBackup(await file.text())
      if (!parsed.ok) throw new Error(`导入失败：${parsed.reason}`)
      if (!window.confirm('导入会覆盖本机当前的游戏进度与存档，确定继续？')) return '已取消导入'
      const result = importLocalBackup(browserStore(), parsed.backup)
      window.setTimeout(() => window.location.reload(), 800)
      return `已导入 ${result.written} 项数据${result.removed > 0 ? `，清理 ${result.removed} 项旧数据` : ''}，正在重新载入…`
    })
  }
  // 章节更新邮件提醒：只有云端模式的账号能订阅
  const [notify, setNotify] = useState<NotifyStatus | null>(null)

  useEffect(() => {
    if (mode !== 'http' || !session?.account) {
      setNotify(null)
      return
    }
    let cancelled = false
    void gameApi
      .getNotify()
      .then((status) => {
        if (!cancelled) setNotify(status)
      })
      .catch(() => {
        if (!cancelled) setNotify(null)
      })
    return () => {
      cancelled = true
    }
  }, [mode, session?.account?.accountId])

  const toggleNotify = (next: boolean) => {
    void run(async () => {
      const status = next ? await gameApi.subscribeNotify() : await gameApi.unsubscribeNotify()
      setNotify(status)
      return next ? '已订阅章节更新提醒' : '已取消章节更新提醒'
    })
  }

  const {
    data: savesData,
    loading: savesLoading,
    error: savesError,
    reload,
  } = useAsyncResource<{ saves: SaveSlot[]; clueTotal: number }>(
    useCallback(async () => {
      await ensureSession()
      const [saves, clues] = await Promise.all([gameApi.listSaves(), gameApi.listClues()])
      return { saves, clueTotal: clues.length }
    }, []),
    [],
    { fallbackError: '存档与线索统计载入失败' },
  )
  const saves = savesData?.saves ?? []
  const clueTotal = savesData?.clueTotal ?? null
  const anyError = contextError ?? savesError
  const statsReady = ready && !contextError && !savesLoading && !savesError && savesData !== null
  const retryAll = useCallback(() => {
    void Promise.all([reload(), refresh()])
  }, [reload, refresh])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(id)
  }, [toast])

  const run = async (task: () => Promise<string>) => {
    setBusy(true)
    try {
      setToast(await task())
    } catch (e) {
      setToast(e instanceof Error ? e.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  const create = (slot: number) => {
    const existing = saves.find((s) => s.slot === slot)
    if (existing && !window.confirm(`覆盖槽位 ${slot} 的存档「${existing.name}」？`)) return
    void run(async () => {
      // 覆盖已有槽位必须显式传 overwrite，服务端不会自动覆盖
      const save = await gameApi.createSave(slot, saveName || undefined, existing ? true : undefined)
      await Promise.all([reload(), refresh()])
      setSaveName('')
      return `已保存到槽位 ${slot}：${save.name}`
    })
  }

  const load = (slot: number) => {
    // 读取存档会覆盖当前进度，必须由用户显式确认
    if (!window.confirm(`读取槽位 ${slot} 的存档会覆盖当前进度，确定继续？`)) return
    void run(async () => {
      const save = await gameApi.loadSave(slot)
      await Promise.all([reload(), refresh()])
      const notes: string[] = []
      if (save.contentUpdated) notes.push('章节内容已更新，已按新版本继续')
      if (save.cluesSkipped) notes.push(`${save.cluesSkipped} 条已下架线索被跳过`)
      return [`已读取槽位 ${slot} 的存档`, ...notes].join('；')
    })
  }

  const remove = (slot: number) => {
    if (!window.confirm(`删除槽位 ${slot} 的存档？`)) return
    void run(async () => {
      await gameApi.deleteSave(slot)
      await reload()
      return `已删除槽位 ${slot} 的存档`
    })
  }

  const sendCode = (purpose: 'register' | 'bind') =>
    void run(async () => {
      setFormError('')
      try {
        await gameApi.sendVerificationCode(email, purpose)
        return '验证码已发送，请查收邮件（15 分钟内有效）'
      } catch (e) {
        // 表单错误就地显示：不再只靠一闪而过的提示条
        setFormError(e instanceof Error ? e.message : '验证码发送失败，请稍后重试')
        return ''
      }
    })

  const submitAuth = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setFormError('')
      if (authTab !== 'login' && !/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) {
        setFormError('密码至少 8 位，且需同时包含字母与数字')
        return ''
      }
      try {
        if (authTab === 'login') {
          await gameApi.login(email, password)
          await Promise.all([reload(), refresh()])
          return '已登录'
        }
        if (authTab === 'register') {
          await gameApi.register(email, password, code)
          await Promise.all([reload(), refresh()])
          return '注册成功，已登录'
        }
        await gameApi.bind(email, password, code)
        await Promise.all([reload(), refresh()])
        return '已绑定账号，当前游客数据保留在账号下'
      } catch (err) {
        setFormError(err instanceof Error ? err.message : '操作失败，请稍后重试')
        return ''
      }
    })
  }

  const logout = () =>
    void run(async () => {
      await gameApi.logout()
      await Promise.all([reload(), refresh()])
      return '已退出登录'
    })

  const startMigration = () =>
    void run(async () => {
      const payload = collectLocalMigrationPayload(browserStore())
      if (!payload) return '本机没有可迁移的游戏数据'
      const p = await gameApi.previewMigration(payload)
      const initial: Record<number, MigrationSelectionAction> = {}
      for (const c of p.conflicts) if (c.type === 'SAVE_SLOT') initial[c.slot] = 'skip'
      setLocalPayload(payload)
      setPreview(p)
      setSelections(initial)
      setMigrationDone('')
      return '已生成迁移预览，请确认后提交'
    })

  const commitMigration = () =>
    void run(async () => {
      if (!preview || !localPayload) return '请先生成迁移预览'
      const list: MigrationSelection[] = Object.entries(selections).map(([slot, action]) => ({
        slot: Number(slot),
        action,
      }))
      const conflictPolicy = list.some((s) => s.action === 'overwrite') ? 'overwrite' : 'skip'
      const res = await gameApi.commitMigration({
        idempotencyKey: preview.idempotencyKey,
        conflictPolicy,
        selections: list,
        payload: localPayload,
      })
      setPreview(null)
      setLocalPayload(null)
      await Promise.all([reload(), refresh()])
      const r = res.result
      const message = `迁移完成：线索 ${r.cluesGranted} 条、存档 ${r.savesWritten} 个、变量 ${r.variablesWritten} 项、跳过冲突 ${r.conflictsSkipped} 个`
      setMigrationDone(res.replayed ? `${message}（重复提交，未重复写入）` : message)
      return message
    })

  const reset = () => {
    const isAccount = mode === 'http' && !!session?.account
    const message = isAccount
      ? '注销账号并清除云端全部游戏数据？该操作不可撤销。'
      : mode === 'http'
        ? '清除云端游客数据？该操作不可撤销。'
        : '清除本机的全部游戏数据？如意坊信件与阅读进度不受影响。'
    if (!window.confirm(message)) return
    void run(async () => {
      await gameApi.resetAll(isAccount ? resetPassword : undefined)
      setResetPassword('')
      await Promise.all([reload(), refresh()])
      if (mode !== 'http') return '已清除本地游戏数据'
      return isAccount ? '账号已注销，云端数据已清除' : '已清除云端游客数据'
    })
  }

  const collected = profile?.collectedClueIds.length ?? 0

  return (
    <section>
      {anyError ? (
        <GameError title={copy.loadErrorTitle} message={anyError} onRetry={retryAll} />
      ) : null}

      <div className="g-panel">
        <h2>{mode === 'http' ? '当前主体' : '游客档案'}</h2>
        <dl className="g-kv">
          <dt>{mode === 'http' ? '玩家 ID' : '游客 ID'}</dt>
          <dd>
            {session?.guestId ?? '—'}（{copy.playerIdSource}）
          </dd>
          <dt>创建时间</dt>
          <dd>{session ? formatTime(session.createdAt) : '—'}</dd>
          <dt>账号</dt>
          <dd>
            {!ready || contextError ? '—' : session?.account ? `已绑定 ${session.account.maskedEmail}` : '未绑定'}
          </dd>
        </dl>
      </div>

      {mode === 'http' ? (
        <div className="g-panel">
          <h2>账号</h2>
          {session?.account ? (
            <>
              <dl className="g-kv">
                <dt>邮箱</dt>
                <dd>{session.account.maskedEmail}</dd>
              </dl>
              <button className="g-btn" onClick={logout} disabled={busy}>
                退出登录
              </button>
              <p className="g-note">退出后会签发新的游客会话；账号数据保留，可再次登录。</p>
              {notify?.supported ? (
                <>
                  <dl className="g-kv">
                    <dt>更新提醒</dt>
                    <dd>{notify.subscribed ? `已订阅（${notify.maskedEmail ?? '当前账号'}）` : '未订阅'}</dd>
                  </dl>
                  <button className="g-btn" onClick={() => toggleNotify(!notify.subscribed)} disabled={busy}>
                    {notify.subscribed ? '取消章节更新提醒' : '订阅章节更新提醒'}
                  </button>
                  <p className="g-note">新章节上线时发一封邮件提醒，随时可退订。</p>
                </>
              ) : null}
            </>
          ) : (
            <>
              <div className="g-filter" role="group" aria-label="账号操作">
                {AUTH_TABS.map((t) => (
                  <button
                    type="button"
                    key={t.key}
                    className={authTab === t.key ? 'active' : undefined}
                    onClick={() => setAuthTab(t.key)}
                    aria-pressed={authTab === t.key}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <form className="g-bind" onSubmit={submitAuth}>
                <div className="g-field">
                  <label htmlFor="auth-email">邮箱</label>
                  <input
                    id="auth-email"
                    className="g-input"
                    type="email"
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="g-field">
                  <label htmlFor="auth-password">密码（至少 8 位，含字母与数字）</label>
                  <input
                    id="auth-password"
                    className="g-input"
                    type="password"
                    autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                {authTab !== 'login' && (
                  <div className="g-field">
                    <label htmlFor="auth-code">邮箱验证码（15 分钟内有效）</label>
                    <input
                      id="auth-code"
                      className="g-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                    <button
                      className="g-btn"
                      type="button"
                      onClick={() => sendCode(authTab === 'register' ? 'register' : 'bind')}
                      disabled={busy || email.trim() === ''}
                    >
                      发送验证码
                    </button>
                  </div>
                )}
                <button className="g-btn" type="submit" disabled={busy || email.trim() === '' || password === ''}>
                  {authTab === 'login' ? '登录' : authTab === 'register' ? '注册并登录' : '绑定账号'}
                </button>
              </form>
              {formError && (
                <p className="g-form-error" role="alert">
                  {formError}
                </p>
              )}
              <p className="g-note">
                绑定会把当前游客数据原地升级为账号。已有账号请先登录，再用下方迁移向导把本机数据迁入账号。
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="g-panel">
          <h2>账号</h2>
          <p className="g-note">当前为本地模式：进度保存在本机浏览器，账号绑定与跨设备同步需切换云端模式后使用。</p>
        </div>
      )}

      {mode === 'http' && (
        <div className="g-panel">
          <h2>本机数据迁移</h2>
          <p className="g-note">
            只迁移本机游戏数据，不影响如意坊信件与阅读进度；云端存档默认不被覆盖。
          </p>
          {migrationDone && <p className="g-note">{migrationDone}</p>}
          {!preview ? (
            <button className="g-btn" onClick={startMigration} disabled={busy}>
              检测并预览本机数据
            </button>
          ) : (
            <>
              <dl className="g-kv">
                <dt>可迁移线索</dt>
                <dd>{preview.accepted.clues.length}</dd>
                <dt>可迁移存档</dt>
                <dd>{preview.accepted.saves.join('、') || '无'}</dd>
                <dt>可迁移变量</dt>
                <dd>{preview.accepted.variables.join('、') || '无'}</dd>
                <dt>当前位置</dt>
                <dd>
                  {preview.accepted.position
                    ? `${preview.accepted.position.chapterId ?? '—'} / ${preview.accepted.position.nodeId ?? '—'}`
                    : '无'}
                </dd>
                <dt>无效项</dt>
                <dd>{preview.rejected.length}</dd>
              </dl>
              {preview.rejected.length > 0 && (
                <ul className="g-pending">
                  {preview.rejected.map((r) => (
                    <li key={r.path}>
                      {r.path}：{r.reason}
                    </li>
                  ))}
                </ul>
              )}
              {preview.conflicts.map((c) =>
                c.type === 'SAVE_SLOT' ? (
                  <div className="g-field" key={`slot-${c.slot}`}>
                    <label htmlFor={`sel-${c.slot}`}>
                      槽位 {c.slot} 已被云端存档「{c.cloud.name}」占用
                    </label>
                    <select
                      id={`sel-${c.slot}`}
                      className="g-input"
                      value={selections[c.slot] ?? 'skip'}
                      onChange={(e) =>
                        setSelections((prev) => ({ ...prev, [c.slot]: e.target.value as MigrationSelectionAction }))
                      }
                    >
                      <option value="skip">保留云端存档</option>
                      <option value="write_empty_slot">写入空槽位</option>
                      <option value="overwrite">覆盖云端存档</option>
                    </select>
                  </div>
                ) : (
                  <p className="g-note" key="progress">
                    云端已有进度（{c.cloud.chapterId ?? '—'} / {c.cloud.nodeId ?? '—'}），本地位置不会覆盖云端进度。
                  </p>
                ),
              )}
              <button className="g-btn" onClick={commitMigration} disabled={busy}>
                确认迁移
              </button>
            </>
          )}
        </div>
      )}

      <div className="g-panel">
        <h2>进度</h2>
        <dl className="g-kv">
          <dt>已收录线索</dt>
          <dd>{statsReady ? `${collected} / ${clueTotal ?? 0}` : '—'}</dd>
          <dt>已解锁结局</dt>
          <dd>{profile ? profile.stats.endingsUnlocked : '—'}</dd>
          <dt>已完成章节</dt>
          <dd>{profile ? profile.stats.chaptersCompleted : '—'}</dd>
          <dt>存档</dt>
          <dd>{statsReady ? `${saves.length} / ${SAVE_SLOTS.length}` : '—'}</dd>
        </dl>
      </div>

      <div className="g-panel">
        <h2>存档槽位</h2>
        {savesLoading ? (
          <GameLoading label="正在读取存档…" />
        ) : savesError ? (
          <p className="g-note">存档列表暂不可用，请点击上方「重试」重新载入。</p>
        ) : (
          <>
            <div className="g-field">
              <label htmlFor="save-name">存档名称（可选）</label>
              <input
                id="save-name"
                className="g-input"
                type="text"
                maxLength={20}
                placeholder="例：落枫山调查前"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
              />
            </div>
            {SAVE_SLOTS.map((slot) => {
              const save = saves.find((s) => s.slot === slot)
              return (
                <div className="g-slot" key={slot}>
                  <div>
                    <p className="g-slot-title">槽位 {slot}</p>
                    {save ? (
                      <>
                        <p className="g-slot-name">{save.name}</p>
                        <p className="g-slot-meta">
                          已收录线索 {save.collectedClueIds.length} · 更新于 {formatTime(save.updatedAt)}
                        </p>
                      </>
                    ) : (
                      <p className="g-slot-empty">空</p>
                    )}
                  </div>
                  <div className="g-slot-actions">
                    <button className="g-btn" onClick={() => create(slot)} disabled={busy}>
                      {save ? '覆盖' : '新建存档'}
                    </button>
                    {save && (
                      <>
                        <button className="g-btn" onClick={() => load(slot)} disabled={busy}>
                          读取
                        </button>
                        <button className="g-btn danger" onClick={() => remove(slot)} disabled={busy}>
                          删除
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </>
        )}
        <p className="g-note">
          {mode === 'http'
            ? '存档保存在服务端当前主体下；读取存档会覆盖当前进度。'
            : '存档仅保存在本机浏览器；清除浏览器数据即丢失。'}
        </p>
      </div>

      <div className="g-panel">
        <h2>数据管理</h2>
        {mode === 'http' && session?.account && (
          <div className="g-field">
            <label htmlFor="reset-password">账号密码（注销需校验）</label>
            <input
              id="reset-password"
              className="g-input"
              type="password"
              autoComplete="current-password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
            />
          </div>
        )}
        <button className="g-btn danger" onClick={reset} disabled={busy}>
          {mode === 'http'
            ? session?.account
              ? '注销账号并清除云端数据'
              : '清除云端游客数据'
            : '清除本地游戏数据'}
        </button>
        <p className="g-note">
          {mode === 'http'
            ? '只清理当前主体的云端游戏数据；如意坊信件与阅读进度不受影响。'
            : '只清理游戏数据，不影响如意坊信件与阅读进度。'}
        </p>

        <p className="g-note">
          <b>存档备份</b>：单机模式没有云端存档，换设备或清理浏览器数据前请先导出备份文件。
        </p>
        <div className="g-item-actions">
          <button className="g-btn" onClick={exportBackup} disabled={busy}>
            导出存档文件
          </button>
          <button className="g-btn" onClick={() => backupInput.current?.click()} disabled={busy}>
            导入存档文件
          </button>
        </div>
        <input
          ref={backupInput}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) importBackup(file)
          }}
        />
        <p className="g-note">导入会整体替换本机的游戏进度与存档（不影响如意坊信件与阅读进度），导入后页面会自动重新载入。</p>
      </div>

      {toast && <p className="g-toast">{toast}</p>}
    </section>
  )
}
