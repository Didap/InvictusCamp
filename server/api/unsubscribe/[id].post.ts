import { setUnsubscribed } from '../../domain/contacts'

/**
 * Stops the messages to a contact: the button of the page, and the one mail clients show by themselves (the
 * List-Unsubscribe header, RFC 8058: a POST without a session, so nothing in the body is read).
 */
export default defineEventHandler(async event => {
  rateLimit(`unsubscribe:${clientIp(event)}`, 60, 60 * 60_000)
  await setUnsubscribed(useDb(), requireUuidParam(event, 'id'), true, { ip: clientIp(event) })
  return { ok: true }
})
