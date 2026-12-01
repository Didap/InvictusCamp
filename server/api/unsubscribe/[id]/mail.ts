import { unsubscribePath } from '#shared/utils/routes'
import { setUnsubscribed } from '../../../domain/contacts'

/**
 * Stops the messages to a contact: the button of its page, and the address of the List-Unsubscribe header. Mail clients that follow RFC 8058 call it by themselves with a POST,
 * without a session, so nothing in the body is read; the others open it in the browser, which goes to the page.
 */
export default defineEventHandler(async event => {
  assertMethod(event, ['GET', 'HEAD', 'POST'])
  rateLimit(`unsubscribe:${clientIp(event)}`, 60, 60 * 60_000)
  const id = requireUuidParam(event, 'id')
  if (event.method !== 'POST') return sendRedirect(event, unsubscribePath(id))
  await useDb().transaction(tx => setUnsubscribed(tx, id, true, { ip: clientIp(event) }))
  return { ok: true }
})
