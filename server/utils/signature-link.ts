import type { H3Event } from 'h3'
import { deriveSecret } from 'nuxt/server'
import { signatureLinkQuerySchema } from '#shared/schemas/documents'
import type { SignerAccess } from '../domain/signatures'

let key: Promise<string> | undefined

/**
 * The key of the links of who signs without an account (server/domain/signature-links.ts): derived once from the
 * app's secret (NUXT_APP_SECRET) for this purpose alone. A new secret changes it, and with it every link already sent.
 */
export function signatureLinkKey(): Promise<string> {
  key ??= deriveSecret('invictus-camp:signature-link').catch((error: unknown) => {
    key = undefined
    throw error
  })
  return key
}

/**
 * The access of the link of who signs without an account, when the address carries its token (`?t=`): the domain
 * checks it against the request, 404 for any other.
 */
export async function linkAccess(event: H3Event): Promise<SignerAccess | null> {
  const { t } = parseQuery(event, signatureLinkQuerySchema)
  return t ? { linkToken: t, linkKey: await signatureLinkKey() } : null
}

/**
 * Who opens a request to sign or read (docs/spec.md 3.6, 3.8): whoever has the link of a request signed without an
 * account (linkAccess), otherwise the signed-in family or staff member. The access check of the signing endpoints, in
 * place of requireFamily / requireStaff: the link opens nothing else. `rateKey` names them for the limits: the
 * request for a link, the account otherwise.
 */
export async function requireSigner(
  event: H3Event,
  requestId: string,
): Promise<{ access: SignerAccess; rateKey: string }> {
  const access = await linkAccess(event)
  if (access) return { access, rateKey: `link:${requestId}` }
  const user = await requireRole(event, 'family', 'staff')
  return { access: { userId: user.id }, rateKey: user.id }
}
