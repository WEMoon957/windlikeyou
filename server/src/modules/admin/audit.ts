import type { Queryable } from '../../database/client'

export type AuditAction =
  | 'create'
  | 'update'
  | 'review'
  | 'publish'
  | 'retire'
  | 'rollback'
  | 'role_change'
  | 'player_data'
  | 'migration_override'
  | 'create_redeem_code'
  | 'grant_entitlement'

export interface AuditEntry {
  actorUserId: string
  action: AuditAction
  entityType: string
  entityId?: string | null
  before?: unknown
  after?: unknown
  requestIp?: string | null
}

/** 写入管理审计日志。表上装有触发器，记录一经写入不可修改、不可删除 */
export async function writeAuditLog(tx: Queryable, entry: AuditEntry): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO admin_audit_logs (actor_user_id, action, entity_type, entity_id, before, after, request_ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      entry.actorUserId,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      entry.requestIp ?? null,
    ],
  )
  return rows[0].id
}
