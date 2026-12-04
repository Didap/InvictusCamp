// The link of who signs without an account (docs/spec.md 3.8): an adult of a family who signs their own release
// opens it from their email, `/firma/<request id>?t=<token>`. The token is the HMAC-SHA256 of the request id with a
// key of the server (server/utils/signature-link.ts derives it from the app's secret), so nothing is stored: the
// same link serves the first email and the reminders, and it opens the request while it exists. Explicit imports
// only, so the database tests can load it.
import { createHmac, timingSafeEqual } from 'node:crypto'

/** The token of the link of a request, base64url. */
export function signatureLinkToken(key: string, requestId: string): string {
  return createHmac('sha256', key).update(`signature-link:${requestId}`).digest('base64url')
}

/** Whether `token` is the one of this request, compared in constant time. */
export function isSignatureLinkToken(key: string, requestId: string, token: string): boolean {
  const expected = Buffer.from(signatureLinkToken(key, requestId))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

/** The path of the link, as the emails write it after the app's address. */
export function signatureLinkPath(key: string, requestId: string): string {
  return `/firma/${requestId}?t=${signatureLinkToken(key, requestId)}`
}
