import { setUnsubscribed } from '../../domain/contacts'

/** Stops the messages to a contact: the button of its page. */
export default defineEventHandler(async event => {
  rateLimit(`unsubscribe:${clientIp(event)}`, 60, 60 * 60_000)
  const id = requireUuidParam(event, 'id')
  await useDb().transaction(tx => setUnsubscribed(tx, id, true, { ip: clientIp(event) }))
  return { ok: true }
})
