import { and, count, desc, eq, gte, ilike, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import { emailLogQuery } from '#shared/schemas/communications'
import type { Paginated } from '#shared/types/api'
import type { EmailLogItem } from '#shared/types/communications'
import { emailsOfAreas } from '../../../domain/admin-areas'
import { recipientName } from '../../../domain/email-quota'
import { containsPattern } from '../../../domain/users'

/**
 * Every email the platform sent, automatic or written, the most recent first. Filters: template,
 * status, recipient (name or address), session, communication, last N days. Only the emails of the areas and those
 * to the admin's own address (docs/spec.md 3.18).
 */
export default defineEventHandler(async (event): Promise<Paginated<EmailLogItem>> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const query = parseQuery(event, emailLogQuery)
  const { emailLog, users, contacts, campSessions } = tables
  const pattern = query.q ? containsPattern(query.q) : null
  const conditions: (SQL | undefined)[] = [
    emailsOfAreas(admin.adminAreas, admin.email, emailLog),
    query.template ? eq(emailLog.template, query.template) : undefined,
    query.status ? eq(emailLog.status, query.status) : undefined,
    query.sessionId ? eq(emailLog.sessionId, query.sessionId) : undefined,
    query.communicationId ? eq(emailLog.communicationId, query.communicationId) : undefined,
    query.days ? gte(emailLog.createdAt, sql`now() - make_interval(days => ${query.days})`) : undefined,
    pattern
      ? or(ilike(emailLog.toEmail, pattern), ilike(recipientName, pattern), ilike(emailLog.subject, pattern))
      : undefined,
  ]
  const where = and(...conditions)
  const db = useDb()
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: emailLog.id,
        template: emailLog.template,
        toEmail: emailLog.toEmail,
        toUserId: emailLog.toUserId,
        toName: recipientName,
        subject: emailLog.subject,
        status: emailLog.status,
        error: emailLog.error,
        hasContent: isNotNull(emailLog.html).mapWith(Boolean),
        sessionId: emailLog.sessionId,
        sessionTitle: campSessions.title,
        communicationId: emailLog.communicationId,
        createdAt: emailLog.createdAt,
      })
      .from(emailLog)
      .leftJoin(users, eq(users.id, emailLog.toUserId))
      .leftJoin(contacts, eq(contacts.id, emailLog.contactId))
      .leftJoin(campSessions, eq(campSessions.id, emailLog.sessionId))
      .where(where)
      .orderBy(desc(emailLog.createdAt), desc(emailLog.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(emailLog)
      .leftJoin(users, eq(users.id, emailLog.toUserId))
      .leftJoin(contacts, eq(contacts.id, emailLog.contactId))
      .where(where),
  ])
  return {
    items: rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })),
    total: totals?.total ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
})
