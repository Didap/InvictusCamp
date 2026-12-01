import type { ContactSubscription } from '#shared/types/contacts'
import { contactSubscription } from '../../domain/contacts'

/** The contact of an unsubscribe link, its address masked (spec 3.16). Anyone with the link. */
export default defineEventHandler((event): Promise<ContactSubscription> => {
  rateLimit(`unsubscribe:${clientIp(event)}`, 60, 60 * 60_000)
  return contactSubscription(useDb(), requireUuidParam(event, 'id'))
})
