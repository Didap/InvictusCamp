import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { rewriteAccessEmail } from '../../server/domain/access-emails'
import {
  canSendAccessEmail,
  claimEmailSlots,
  claimQueuedEmails,
  emailQuotaResetTime,
  getEmailQueue,
  hasQueueWork,
  planDepartures,
  providerRefusal,
  recordEmailOutcomes,
  recordUndelivered,
  recoverInterruptedEmails,
  withdrawQueuedEmails,
} from '../../server/domain/email-quota'
import { deleteContact, setUnsubscribed } from '../../server/domain/contacts'
import { peekToken } from '../../server/domain/tokens'
import type { EmailMessage } from '../../server/emails/types'
import { makeSession, makeUser, t, useTestDb } from './helpers'

const db = useTestDb()

const MONDAY_10 = new Date('2026-11-23T10:00:00+01:00')
const MONDAY_21 = new Date('2026-11-23T21:00:00+01:00')
const MONDAY_2359 = new Date('2026-11-23T23:59:10+01:00')
const TUESDAY_0030 = new Date('2026-11-24T00:30:00+01:00')
const TUESDAY_0100 = new Date('2026-11-24T01:00:00+01:00')
const TUESDAY_09 = new Date('2026-11-24T09:00:00+01:00')
const TUESDAY_2359 = new Date('2026-11-24T23:59:10+01:00')

function messages(size: number, extra: Partial<EmailMessage> = {}): EmailMessage[] {
  return Array.from({ length: size }, (_, index) => ({
    to: `persona${index}@example.test`,
    template: 'communication',
    subject: `Messaggio ${index}`,
    html: '<p>Ciao</p>',
    text: 'Ciao',
    ...extra,
  }))
}

/** Signature codes: access emails that cannot wait. */
const codes = (size: number) => messages(size, { template: 'signature.otp', sensitive: true })

/** A confirmation link to an account: an access email that waits when the day is full. */
const confirmation = (user: { id: string; email: string }): EmailMessage => ({
  ...messages(1)[0]!,
  template: 'auth.verify_email',
  to: user.email,
  toUserId: user.id,
  sensitive: true,
})

/** All the 100 places of Monday taken: 50 ordinary emails and 50 codes. */
async function fullMonday() {
  await claimEmailSlots(db, messages(50), MONDAY_10)
  await claimEmailSlots(db, codes(50), MONDAY_10)
}

const statusCount = async (status: 'queued' | 'sending' | 'failed' | 'withdrawn') =>
  (await db.select().from(t.emailLog).where(eq(t.emailLog.status, status))).length

describe('daily email limit', () => {
  it('sends the first 50 ordinary emails and queues the rest with their content', async () => {
    const claim = await claimEmailSlots(db, messages(65), MONDAY_10)
    expect(claim).toMatchObject({ queued: 15, refused: 0 })
    expect(claim.toSend).toHaveLength(50)
    const [queued] = await db.select().from(t.emailLog).where(eq(t.emailLog.status, 'queued')).limit(1)
    expect(queued).toMatchObject({ html: '<p>Ciao</p>', textBody: 'Ciao', sentAt: null })
  })

  it('keeps the other 50 for access emails and never passes 100: a code over it is refused', async () => {
    await claimEmailSlots(db, messages(50), MONDAY_10)
    const access = await claimEmailSlots(db, codes(55), MONDAY_10)
    expect(access).toMatchObject({ queued: 0, refused: 5 })
    expect(access.toSend).toHaveLength(50)
    expect((await getEmailQueue(db, MONDAY_10)).used).toBe(100)
    const [refused] = await db.select().from(t.emailLog).where(eq(t.emailLog.status, 'failed')).limit(1)
    expect(refused).toMatchObject({ html: null, textBody: null, error: expect.stringContaining('alle 01:00') })
  })

  it('lets new ordinary emails leave while older ones wait for 23:59', async () => {
    await claimEmailSlots(db, messages(55), MONDAY_10)
    const tuesday = await claimEmailSlots(db, messages(1), TUESDAY_09)
    expect(tuesday.toSend).toHaveLength(1)
  })

  it('does not pass the limit when sends run together', async () => {
    await Promise.all(Array.from({ length: 6 }, () => claimEmailSlots(db, messages(30), MONDAY_10)))
    expect((await getEmailQueue(db, MONDAY_10)).used).toBe(50)
    expect(await statusCount('queued')).toBe(130)
  })

  it('leaves the queue only at 23:59, with what is left of the day up to 100', async () => {
    await claimEmailSlots(db, messages(110), MONDAY_10)
    expect(await claimQueuedEmails(db, MONDAY_21)).toHaveLength(0)
    expect(await claimQueuedEmails(db, MONDAY_2359)).toHaveLength(50)
    expect((await getEmailQueue(db, MONDAY_2359)).used).toBe(100)
    expect(await claimQueuedEmails(db, MONDAY_2359)).toHaveLength(0)
    // Not in the morning, with the day still empty: at 23:59 again.
    expect(await claimQueuedEmails(db, TUESDAY_09)).toHaveLength(0)
    expect(await claimQueuedEmails(db, TUESDAY_2359)).toHaveLength(10)
  })

  it('uses the current address and skips disabled accounts', async () => {
    const moved = await makeUser(db, { email: 'nuovo@example.test' })
    const disabled = await makeUser(db, { email: 'via@example.test', status: 'disabled' })
    await claimEmailSlots(db, messages(50), MONDAY_10)
    await claimEmailSlots(
      db,
      [
        { ...messages(1)[0]!, to: 'vecchio@example.test', toUserId: moved.id },
        { ...messages(1)[0]!, to: 'via@example.test', toUserId: disabled.id },
      ],
      MONDAY_10,
    )
    const leaving = await claimQueuedEmails(db, MONDAY_2359)
    expect(leaving.map(item => item.to)).toEqual(['nuovo@example.test'])
    expect(await statusCount('withdrawn')).toBe(1)
    const [stored] = await db.select().from(t.emailLog).where(eq(t.emailLog.id, leaving[0]!.id))
    expect(stored?.toEmail).toBe('nuovo@example.test')
  })

  it('puts a queued email back with its text when the provider has a temporary problem', async () => {
    await claimEmailSlots(db, messages(51), MONDAY_10)
    const [item] = await claimQueuedEmails(db, MONDAY_2359)
    const outcome = providerRefusal(item!, { message: 'quota', statusCode: 429 })
    expect(outcome.status).toBe('queued')
    await recordEmailOutcomes(db, [outcome])
    const [again] = await claimQueuedEmails(db, MONDAY_2359)
    expect(again).toMatchObject({ id: item!.id, text: 'Ciao' })
  })

  it('reads provider errors: lost answer, refusal, and a code that cannot wait while a link can', () => {
    const item = { id: 'a', to: 'a@example.test', template: 'x', subject: 's', html: 'h', text: 't' }
    expect(providerRefusal(item, { message: 'rete', statusCode: null })).toMatchObject({
      status: 'failed',
      uncertain: true,
    })
    expect(providerRefusal(item, { message: 'indirizzo', statusCode: 422 }).status).toBe('failed')
    const code = { ...item, template: 'signature.otp', sensitive: true }
    expect(providerRefusal(code, { message: 'giù', statusCode: 503 }).status).toBe('failed')
    const link = { ...item, template: 'auth.reset_password', sensitive: true }
    expect(providerRefusal(link, { message: 'giù', statusCode: 503 }).status).toBe('queued')
  })

  it('does not count simulated emails against the limit', async () => {
    const { toSend } = await claimEmailSlots(db, messages(3), MONDAY_10)
    await recordEmailOutcomes(
      db,
      toSend.map(item => ({ id: item.id, status: 'simulated' as const })),
    )
    expect((await getEmailQueue(db, MONDAY_10)).used).toBe(0)
  })

  it('withdraws what is still waiting for that person and session, and logs unclaimed messages', async () => {
    const person = await makeUser(db)
    const session = await makeSession(db)
    await claimEmailSlots(db, messages(50), MONDAY_10)
    await claimEmailSlots(
      db,
      messages(1, { template: 'staff.convocation', toUserId: person.id, sessionId: session.id }),
      MONDAY_10,
    )
    const input = { template: 'staff.convocation', toUserId: person.id, sessionId: session.id }
    expect(await withdrawQueuedEmails(db, input)).toBe(1)
    expect(await withdrawQueuedEmails(db, input)).toBe(0)
    await recordUndelivered(db, messages(2), 'non verificabile')
    expect(await statusCount('failed')).toBe(2)
  })

  it('says when no access email can leave today', async () => {
    await claimEmailSlots(db, messages(50), MONDAY_10)
    expect(await canSendAccessEmail(db, MONDAY_10)).toBe(true)
    await claimEmailSlots(db, codes(50), MONDAY_10)
    expect(await canSendAccessEmail(db, MONDAY_10)).toBe(false)
  })

  it('gives back the place of a refused email and keeps the one of an uncertain send', async () => {
    const { toSend } = await claimEmailSlots(db, messages(2), MONDAY_10)
    await recordEmailOutcomes(db, [
      { id: toSend[0]!.id, status: 'failed', error: 'indirizzo rifiutato' },
      { id: toSend[1]!.id, status: 'failed', error: 'timeout', uncertain: true },
    ])
    expect((await getEmailQueue(db, MONDAY_10)).used).toBe(1)
  })

  it('closes a send interrupted by a crash and keeps it counted', async () => {
    await claimEmailSlots(db, messages(1), MONDAY_10)
    await recoverInterruptedEmails(db, new Date(MONDAY_10.getTime() + 20 * 60 * 1000))
    expect(await statusCount('failed')).toBe(1)
    expect((await getEmailQueue(db, MONDAY_10)).used).toBe(1)
  })

  it('shows the queue in order with the expected departure', async () => {
    await claimEmailSlots(db, messages(75), MONDAY_10)
    const queue = await getEmailQueue(db, MONDAY_10)
    expect(queue).toMatchObject({ used: 50, ordinaryLeft: 0, queued: 25 })
    expect(queue.departures).toEqual([{ day: '2026-11-23', time: 'last', count: 25 }])
    expect(queue.items[24]).toMatchObject({ departure: { day: '2026-11-23', time: 'last' } })
  })
})

describe('access emails that find the day full', () => {
  const ctx = { appUrl: 'http://localhost:3080' }
  const unconfirmed = () => makeUser(db, { emailVerifiedAt: null, passwordHash: 'hash' })

  it('wait at the head of the queue without their link, one for each person', async () => {
    const [anna, bruno] = [await unconfirmed(), await unconfirmed()]
    await fullMonday()
    await claimEmailSlots(db, messages(1), MONDAY_10)
    expect(await claimEmailSlots(db, [confirmation(anna)], MONDAY_10)).toMatchObject({
      toSend: [],
      queued: 1,
      waitingLinks: 1,
    })
    // Asked again while it waits: it joins the one waiting, which leaves with a fresh link anyway.
    expect(await claimEmailSlots(db, [confirmation(anna)], MONDAY_10)).toMatchObject({
      queued: 1,
      waitingLinks: 1,
      refused: 0,
    })
    await claimEmailSlots(db, [confirmation(bruno)], MONDAY_10)

    const waiting = await db
      .select()
      .from(t.emailLog)
      .where(and(eq(t.emailLog.status, 'queued'), eq(t.emailLog.template, 'auth.verify_email')))
    expect(waiting.map(row => [row.toUserId, row.html, row.textBody])).toEqual(
      expect.arrayContaining([
        [anna.id, null, null],
        [bruno.id, null, null],
      ]),
    )
    expect(waiting).toHaveLength(2)
    const queue = await getEmailQueue(db, MONDAY_10)
    expect(queue.items.map(item => item.template)).toEqual(['auth.verify_email', 'auth.verify_email', 'communication'])
    expect(queue.departures).toEqual([
      { day: '2026-11-24', time: 'reset', count: 2 },
      { day: '2026-11-24', time: 'last', count: 1 },
    ])
  })

  it('leave as soon as the count restarts, the others only at 23:59', async () => {
    const anna = await unconfirmed()
    await fullMonday()
    await claimEmailSlots(db, messages(1), MONDAY_10)
    await db.update(t.emailLog).set({ status: 'sent' }).where(eq(t.emailLog.status, 'sending'))
    // A round of the queue has nothing to do by day while only the others wait.
    expect(await hasQueueWork(db, MONDAY_21)).toBe(false)
    expect(await hasQueueWork(db, MONDAY_2359)).toBe(true)
    await claimEmailSlots(db, [confirmation(anna)], MONDAY_10)
    expect(await hasQueueWork(db, MONDAY_21)).toBe(true)
    expect(await claimQueuedEmails(db, MONDAY_21)).toHaveLength(0)
    expect(await claimQueuedEmails(db, TUESDAY_0100)).toMatchObject([
      { template: 'auth.verify_email', toUserId: anna.id, to: anna.email, html: '', text: '' },
    ])
    expect(await claimQueuedEmails(db, TUESDAY_09)).toHaveLength(0)
    expect(await claimQueuedEmails(db, TUESDAY_2359)).toMatchObject([{ template: 'communication' }])
  })

  it('give way to the same one asked again once there is room, which leaves at once', async () => {
    const anna = await unconfirmed()
    await fullMonday()
    await claimEmailSlots(db, [confirmation(anna)], MONDAY_10)
    // Asked again after the count restarted: this one leaves, and the old copy would retire its link.
    expect(await claimEmailSlots(db, [confirmation(anna)], TUESDAY_0100)).toMatchObject({ queued: 0 })
    expect(await statusCount('queued')).toBe(0)
    expect(await statusCount('withdrawn')).toBe(1)
  })

  it('are written again with a fresh link when they leave, or not at all when nobody needs them', async () => {
    const anna = await unconfirmed()
    const message = await rewriteAccessEmail(db, ctx, { template: 'auth.verify_email', toUserId: anna.id })
    expect(message).toMatchObject({ template: 'auth.verify_email', to: anna.email, sensitive: true })
    const token = new URL(message!.devNote!).searchParams.get('token')!
    expect(await peekToken(db, token, 'verify_email')).toBe(anna.id)

    // Confirmed meanwhile: nothing leaves.
    await db.update(t.users).set({ emailVerifiedAt: new Date() }).where(eq(t.users.id, anna.id))
    expect(await rewriteAccessEmail(db, ctx, { template: 'auth.verify_email', toUserId: anna.id })).toBeNull()
    // A reset link, or an invitation to who never chose a password; nothing to a deleted account.
    const reset = { template: 'auth.reset_password', toUserId: anna.id }
    expect(await rewriteAccessEmail(db, ctx, reset)).toMatchObject({ template: 'auth.reset_password' })
    const invited = await makeUser(db, { status: 'invited' })
    expect(await rewriteAccessEmail(db, ctx, { ...reset, toUserId: invited.id })).toMatchObject({
      template: 'auth.invite_family',
    })
    const gone = await makeUser(db, { status: 'disabled', passwordHash: 'hash' })
    expect(await rewriteAccessEmail(db, ctx, { ...reset, toUserId: gone.id })).toBeNull()
    // An invitation whose password was chosen meanwhile does not become a reset link nobody asked for.
    expect(await rewriteAccessEmail(db, ctx, { template: 'auth.invite_family', toUserId: anna.id })).toBeNull()
  })

  it('give back their place when they do not leave after all', async () => {
    const anna = await unconfirmed()
    await fullMonday()
    await claimEmailSlots(db, [confirmation(anna)], MONDAY_10)
    const [item] = await claimQueuedEmails(db, TUESDAY_0100)
    expect((await getEmailQueue(db, TUESDAY_0100)).used).toBe(1)
    await recordEmailOutcomes(db, [{ id: item!.id, status: 'withdrawn', error: 'non serve più' }])
    expect((await getEmailQueue(db, TUESDAY_0100)).used).toBe(0)
    expect(await statusCount('withdrawn')).toBe(1)
  })
})

describe('messages to contacts', () => {
  const addContact = async (email: string) =>
    (await db.insert(t.contacts).values({ kind: 'supporter', email }).returning())[0]!.id

  it('always wait, and leave at 23:59 after the ordinary emails with what is left of the day', async () => {
    const contactId = await addContact('teresa@example.it')
    const mailing = await claimEmailSlots(db, messages(120, { contactId }), MONDAY_10)
    expect(mailing).toMatchObject({ toSend: [], queued: 120 })
    // An invitation leaves now, although 120 messages wait.
    const invite = await claimEmailSlots(db, messages(1, { template: 'session.invite' }), MONDAY_10)
    expect(invite.toSend).toHaveLength(1)
    const queue = await getEmailQueue(db, MONDAY_10)
    expect(queue).toMatchObject({ used: 1, ordinaryLeft: 49, queued: 120 })
    expect(queue.departures).toEqual([
      { day: '2026-11-23', time: 'last', count: 99 },
      { day: '2026-11-24', time: 'last', count: 21 },
    ])
    expect(await claimQueuedEmails(db, MONDAY_10)).toHaveLength(0)

    await claimEmailSlots(db, messages(60, { template: 'session.invite' }), MONDAY_10)
    const last = await claimQueuedEmails(db, MONDAY_2359)
    expect(last).toHaveLength(50)
    expect(last.slice(0, 11).map(item => item.template)).toEqual(Array(11).fill('session.invite'))
    expect(last[11]).toMatchObject({ to: 'teresa@example.it', contactId })
  })

  it('to thousands are recorded together, but the one of a contact deleted meanwhile', async () => {
    const contactId = await addContact('teresa@example.it')
    const deleted = messages(1, { to: 'via@example.it', contactId: '00000000-0000-4000-8000-000000000000' })
    const claim = await claimEmailSlots(db, [...deleted, ...messages(6000, { contactId })], MONDAY_10)
    expect(claim).toMatchObject({ toSend: [], queued: 6000, refused: 0 })
    const [row] = await db.select().from(t.emailLog).where(eq(t.emailLog.status, 'withdrawn'))
    expect(row).toMatchObject({ toEmail: 'via@example.it', contactId: null })
  })

  it('do not leave when the contact unsubscribes or is deleted while they wait', async () => {
    const actor = { userId: (await makeUser(db, { role: 'admin' })).id }
    const [gone, deleted, kept] = [await addContact('a@x.it'), await addContact('b@x.it'), await addContact('c@x.it')]
    for (const contactId of [gone, deleted, kept]) await claimEmailSlots(db, messages(1, { contactId }), MONDAY_10)
    await setUnsubscribed(db, gone, true, {})
    await deleteContact(db, deleted, actor)
    await db.update(t.contacts).set({ email: 'nuovo@x.it' }).where(eq(t.contacts.id, kept))

    expect((await claimQueuedEmails(db, MONDAY_2359)).map(item => item.to)).toEqual(['nuovo@x.it'])
    expect(await statusCount('withdrawn')).toBe(2)
  })
})

describe('the day of the limit follows Resend (UTC)', () => {
  it('restarts at 01:00 Italian time, not at midnight', async () => {
    await claimEmailSlots(db, messages(50), MONDAY_10)
    expect((await getEmailQueue(db, TUESDAY_0030)).used).toBe(50)
    expect((await getEmailQueue(db, TUESDAY_0100)).used).toBe(0)
  })

  it('says when the count restarts, in winter and in summer', () => {
    expect(emailQuotaResetTime(MONDAY_10)).toBe('01:00')
    expect(emailQuotaResetTime(new Date('2026-07-01T10:00:00Z'))).toBe('02:00')
  })

  it('just after midnight plans tonight with all its places free, and the waiting links at 01:00', () => {
    expect(planDepartures({ access: 2, rest: 30 }, 100, TUESDAY_0030)).toEqual([
      { day: '2026-11-24', time: 'reset', count: 2 },
      { day: '2026-11-24', time: 'last', count: 30 },
    ])
  })
})

describe('planDepartures', () => {
  it('spreads a long queue over the nights, with all the places of each day', () => {
    expect(planDepartures({ access: 0, rest: 230 }, 100, MONDAY_10)).toEqual([
      { day: '2026-11-24', time: 'last', count: 100 },
      { day: '2026-11-25', time: 'last', count: 100 },
      { day: '2026-11-26', time: 'last', count: 30 },
    ])
  })

  it('sends the waiting links first: now while the day has room, the others when the count restarts', () => {
    expect(planDepartures({ access: 3, rest: 15 }, 98, MONDAY_10)).toEqual([
      { day: '2026-11-23', time: 'now', count: 2 },
      { day: '2026-11-24', time: 'reset', count: 1 },
      { day: '2026-11-24', time: 'last', count: 15 },
    ])
  })

  it('tonight takes what the day left, and at 23:59 it is now', () => {
    expect(planDepartures({ access: 0, rest: 80 }, 40, MONDAY_21)).toEqual([
      { day: '2026-11-23', time: 'last', count: 60 },
      { day: '2026-11-24', time: 'last', count: 20 },
    ])
    expect(planDepartures({ access: 0, rest: 10 }, 40, MONDAY_2359)).toEqual([
      { day: '2026-11-23', time: 'now', count: 10 },
    ])
  })
})
