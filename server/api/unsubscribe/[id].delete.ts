import { setUnsubscribed } from '../../domain/contacts'

/** Takes back an unsubscription, from its page: the messages start again. */
export default defineEventHandler(async event => {
  rateLimit(`unsubscribe:${clientIp(event)}`, 60, 60 * 60_000)
  const id = requireUuidParam(event, 'id')
  await useDb().transaction(tx => setUnsubscribed(tx, id, false, { ip: clientIp(event) }))
  return { ok: true }
})
