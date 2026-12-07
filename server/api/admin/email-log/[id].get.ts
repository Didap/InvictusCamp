import { and, eq } from 'drizzle-orm'
import type { EmailLogDetail } from '#shared/types/communications'
import { emailsOfAreas } from '../../../domain/admin-areas'
import { recipientName } from '../../../domain/email-quota'

/** One email of the log the areas read (404 otherwise) with its content (null for access emails: links and codes are never kept). */
export default defineEventHandler(async (event): Promise<EmailLogDetail> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const id = requireUuidParam(event, 'id')
  const { emailLog, users, contacts, campSessions } = tables
  const [row] = await useDb()
    .select({
      id: emailLog.id,
      template: emailLog.template,
      toEmail: emailLog.toEmail,
      toUserId: emailLog.toUserId,
      toName: recipientName,
      subject: emailLog.subject,
      status: emailLog.status,
      error: emailLog.error,
      html: emailLog.html,
      sessionId: emailLog.sessionId,
      sessionTitle: campSessions.title,
      communicationId: emailLog.communicationId,
      createdAt: emailLog.createdAt,
    })
    .from(emailLog)
    .leftJoin(users, eq(users.id, emailLog.toUserId))
    .leftJoin(contacts, eq(contacts.id, emailLog.contactId))
    .leftJoin(campSessions, eq(campSessions.id, emailLog.sessionId))
    .where(and(eq(emailLog.id, id), emailsOfAreas(admin.adminAreas, admin.email, emailLog)))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Email non trovata nel registro' })
  return { ...row, hasContent: row.html !== null, createdAt: row.createdAt.toISOString() }
})
