// «Invia la convocazione» (docs/spec.md, 3.5). Apart from staff.ts: it reads the catalogue of the automatic emails,
// which the pages of the staff do not load.
import { z } from 'zod'
import { emailFieldIssue } from '../utils/automatic-emails'
import { EMAIL_BODY_MAX } from '../utils/constants'
import { richTextChecked } from '../utils/rich-text'
import { zUuid } from './common'
import { zOptionalRichText } from './rich-text'

/** POST /api/admin/convocations/send. The message holds only the fields the email of the convocation fills. */
export const convocationSendSchema = z.object({
  sessionId: zUuid,
  ids: z.array(zUuid).min(1, { error: 'Scegli almeno una convocazione' }).max(200),
  message: zOptionalRichText(EMAIL_BODY_MAX).superRefine((message, ctx) => {
    const issue = message && emailFieldIssue('staff.convocation', richTextChecked(message))
    if (issue) ctx.addIssue({ code: 'custom', message: issue })
  }),
})
export type ConvocationSendInput = z.infer<typeof convocationSendSchema>
