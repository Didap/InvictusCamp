import { auditLog } from '../db/schema'
import type { DbOrTx } from './db'

export interface AuditEntry {
  actorUserId?: string | null
  /** e.g. 'session.status', 'staff.review', 'signature.sign', 'member.health_update', 'user.invite'. */
  action: string
  entityType: string
  entityId?: string | null
  /** What changed. Never passwords, tokens, codes or health details. */
  data?: Record<string, unknown>
  ip?: string | null
}

/** Writes one entry, or the entries of a bulk action in one insert. */
export async function writeAudit(db: DbOrTx, entry: AuditEntry | AuditEntry[]): Promise<void> {
  const entries = Array.isArray(entry) ? entry : [entry]
  if (!entries.length) return
  await db.insert(auditLog).values(
    entries.map(item => ({
      actorUserId: item.actorUserId ?? null,
      action: item.action,
      entityType: item.entityType,
      entityId: item.entityId ?? null,
      data: item.data ?? null,
      ip: item.ip ?? null,
    })),
  )
}
