import type { UserRole } from '#shared/utils/constants'

export interface ContactConfig {
  email?: string
  phone?: string
  hours?: string
}

interface ContactPart {
  text: string
  href?: string
}

/**
 * How to reach the camp, as one sentence of text and links: "Se cambi idea, scrivi a info@… o chiama il
 * 099… (orari)." Only the contacts that are set appear; with none, it names the administration.
 */
export function contactParts(contact: ContactConfig, lead?: string): ContactPart[] {
  const email = contact.email?.trim()
  const phone = contact.phone?.trim()
  const hours = contact.hours?.trim()
  const start = (verb: string) => (lead ? `${lead}, ${verb}` : verb.charAt(0).toUpperCase() + verb.slice(1))
  if (!email && !phone) return [{ text: `${start('scrivici')}.` }]
  const parts: ContactPart[] = []
  if (email) parts.push({ text: `${start('scrivi a')} ` }, { text: email, href: `mailto:${email}` })
  if (phone) {
    parts.push(
      { text: email ? ' o chiama il ' : `${start('chiama il')} ` },
      { text: phone, href: `tel:${phone.replace(/[^\d+]/g, '')}` },
    )
    if (hours) parts.push({ text: ` (${hours})` })
  }
  parts.push({ text: '.' })
  return parts
}

/** The look of a mailto: or tel: link in a sentence (<IcContactLine>, the page Scrivici). */
export const CONTACT_LINK_CLASS =
  'rounded-sm font-semibold break-words text-primary underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

/** The same sentence as plain text, for places that take no links (the description of a confirmation). */
export function contactSentence(contact: ContactConfig, lead?: string): string {
  return contactParts(contact, lead)
    .map(part => part.text)
    .join('')
}

/** Whether a role is shown how to reach the camp (the help box of the menu, the end of the guide). */
export function showsContact(role: UserRole | undefined): boolean {
  return role === 'family' || role === 'staff'
}

/** How families or staff reach the camp, with the question the help box asks. */
export interface Contact extends ContactConfig {
  question: string
}

/**
 * How to reach the camp (runtimeConfig.public.contact): families, staff and v-team write to their own address,
 * everyone else to the general one. `families` for a public page; signed in, the role and the team decide.
 */
export function useContact(families?: MaybeRefOrGetter<boolean | undefined>) {
  const { user, session } = useUserSession()
  const { familiesEmail, staffEmail, volunteersEmail, ...contact } = useRuntimeConfig().public.contact
  return computed<Contact>(() => {
    if ((toValue(families) || user.value?.role === 'family') && familiesEmail) {
      return { ...contact, email: familiesEmail, question: 'Ti occorre supporto per la registrazione?' }
    }
    const teamEmail = (session.value?.staffTeam === 'volunteer' && volunteersEmail) || staffEmail
    return {
      ...contact,
      email: (user.value?.role === 'staff' && teamEmail) || contact.email,
      question: 'Serve aiuto?',
    }
  })
}

/** Every address to write to, with who it is for: the page Scrivici for guests and the administration. */
export function useContactAddresses(): { label: string; email: string }[] {
  const { email, familiesEmail, staffEmail, volunteersEmail } = useRuntimeConfig().public.contact
  return [
    { label: 'Famiglie', email: familiesEmail },
    { label: 'Staff', email: staffEmail },
    { label: 'V-team', email: volunteersEmail },
    { label: 'Per tutto il resto', email },
  ].filter(row => row.email)
}
