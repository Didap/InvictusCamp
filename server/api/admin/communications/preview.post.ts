import { randomUUID } from 'node:crypto'
import { emailPreviewSchema } from '#shared/schemas/communications'
import type { EmailPreview } from '#shared/types/communications'
import { communicationEmail, messageContent } from '../../../emails/communications'

/** The email as the recipients will see it, rendered by the real template. */
export default defineEventHandler(async (event): Promise<EmailPreview> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  const { subject, body, values, mailing } = await parseBody(event, emailPreviewSchema)
  const message = communicationEmail(appEmailContext(), {
    to: admin.email,
    content: messageContent(
      subject || 'Oggetto del messaggio',
      body || '<p>Il testo del messaggio comparirà qui.</p>',
      values,
    ),
    // A contact that does not exist: the link of the preview stops nobody's messages.
    contactId: mailing ? randomUUID() : null,
  })
  return { subject: message.subject, html: message.html }
})
