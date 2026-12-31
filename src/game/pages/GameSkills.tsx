import { useCallback, useMemo, useState } from 'react'
import { gameApi } from '../api'
import type { PlayerSkill, SkillResource, SkillSummary } from '../api/contract'
import { findSkillResource } from '../content/skills'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { useGame } from '../GameContext'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'
import { telemetry, TELEMETRY_EVENTS } from '../../lib/telemetry'

interface SkillPageData {
  catalog: SkillSummary[]
  owned: PlayerSkill[]
  resources: SkillResource[]
}

const KIND_LABEL: Record<string, string> = {
  offense: '攻伐',
  defense: '守御',
  heal: '疗愈',
  support: '辅助',
}

export default function GameSkills() {
  const { mode, ready, error: contextError, refresh } = useGame()
  const copy = gameModeCopy(mode)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const {
    data,
    loading: resourceLoading,
    error: resourceError,
    reload,
  } = useAsyncResource<SkillPageData>(
    useCallback(async () => {
      const [catalog, owned, resources] = await Promise.all([
        gameApi.listSkills(),
        gameApi.listMySkills(),
        gameApi.listSkillResources(),
      ])
      return { catalog, owned, resources }
    }, []),
    [],
    { fallbackError: '技能档案载入失败' },
  )

  const catalog = data?.catalog ?? []
  const owned = data?.owned ?? []
  const resources = data?.resources ?? []

  const ownedById = useMemo(() => new Map(owned.map((s) => [s.skillId, s])), [owned])
  const balance = useMemo(() => new Map(resources.map((r) => [r.code, r.amount])), [resources])

  const upgrade = useCallback(
    async (skillId: string) => {
      setBusy(skillId)
      setActionError(null)
      try {
        const result = await gameApi.upgradeSkill(skillId)
        // 升级成功事件只带技能与等级，不带任何身份字段
        telemetry.track(TELEMETRY_EVENTS.skillUpgrade, { skillId, level: result.skill.level })
        // 升级会改写派生数值（玩家变量），档案一并刷新
        await reload()
        await refresh()
      } catch (e) {
        setActionError(e instanceof Error ? e.message : '升级失败')
      } finally {
        setBusy(null)
      }
    },
    [reload, refresh],
  )

  const anyError = contextError ?? resourceError
  const loading = resourceLoading || (!ready && !contextError)

  return (
    <section>
      <h2 className="g-section-title">
        技能{loading || anyError ? '' : `（已获得 ${owned.length} / ${catalog.length}）`}
      </h2>
      <p className="g-note">
        {mode === 'http'
          ? '技能随剧情推进解锁：完成特定任务、达成关键节点或剧情标记达标后获得。升级消耗心得，技能数值与角色数值联动。'
          : '技能随剧情推进解锁：完成特定任务、达成关键节点或剧情标记达标后获得。本地模式的技能与心得记录保存在本机。'}
      </p>

      {anyError ? (
        <GameError title={copy.loadErrorTitle} message={anyError} onRetry={() => void reload()} />
      ) : loading ? (
        <GameLoading label="正在读取技能档案…" />
      ) : (
        <>
          <div className="g-panel">
            <h2>心得</h2>
            <p className="g-note">查证线索、推进剧情所得的心得，用于升级已获得的技能。</p>
            <div className="g-tags">
              {resources.length === 0 ? (
                <span className="g-tag">暂无心得</span>
              ) : (
                resources.map((r) => (
                  <span className="g-tag" key={r.code}>
                    {findSkillResource(r.code)?.name ?? r.code} × {r.amount}
                  </span>
                ))
              )}
            </div>
          </div>

          {actionError ? (
            <p className="g-form-error" role="alert">
              {actionError}
            </p>
          ) : null}

          {catalog.length === 0 ? (
            <GameEmpty title="暂无技能" note="技能随剧情推进逐步解锁。" />
          ) : (
            <div className="g-list">
              {catalog.map((skill) => {
                const mine = ownedById.get(skill.id)
                if (!mine) {
                  return (
                    <article className="g-item g-clue-locked" key={skill.id}>
                      <div className="g-item-head">
                        <h3 className="g-item-title">未解锁技能</h3>
                        <span className="g-badge">未获得</span>
                        <span className="g-item-meta">{KIND_LABEL[skill.kind] ?? skill.kind}</span>
                      </div>
                      <p className="g-item-text">{skill.unlockHint}</p>
                    </article>
                  )
                }

                const resourceName = findSkillResource(skill.resourceCode)?.name ?? skill.resourceCode
                return (
                  <article className="g-item" key={skill.id}>
                    <div className="g-item-head">
                      <h3 className="g-item-title">{mine.name}</h3>
                      <span className="g-badge">Lv.{mine.level}</span>
                      <span className="g-item-meta">
                        {KIND_LABEL[skill.kind] ?? skill.kind} · 最高 {mine.maxLevel} 级
                      </span>
                    </div>
                    <p className="g-item-text">{mine.description}</p>
                    <dl className="g-kv">
                      <dt>伤害</dt>
                      <dd>{mine.damage}</dd>
                      <dt>治疗</dt>
                      <dd>{mine.heal}</dd>
                      <dt>冷却</dt>
                      <dd>{mine.cooldown} 回合</dd>
                    </dl>
                    <div className="g-item-actions">
                      {mine.nextCost === null ? (
                        <span className="g-badge">已满级</span>
                      ) : (
                        <button
                          type="button"
                          className={mine.canUpgrade ? 'g-btn primary' : 'g-btn'}
                          disabled={!mine.canUpgrade || busy !== null}
                          onClick={() => void upgrade(skill.id)}
                        >
                          {busy === skill.id ? '升级中…' : `升级（消耗 ${mine.nextCost} ${resourceName}）`}
                        </button>
                      )}
                      {!mine.canUpgrade && mine.nextCost !== null ? (
                        <span className="g-item-meta">
                          {resourceName}不足（现有 {balance.get(skill.resourceCode) ?? 0}）
                        </span>
                      ) : null}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
