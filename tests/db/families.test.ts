import { and, eq, inArray } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  addFamilyMember,
  addPersonalDocument,
  adminFamilyDetail,
  adminFamilyHealth,
  familyHome,
  familyProfile,
  guestAgeNotice,
  listFamilies,
  listPersonalDocuments,
  ownFamilyMembers,
  removeFamilyMember,
  removePersonalDocument,
  requireFamilyMember,
  saveFamilyData,
  setHealthConsent,
  setMemberReferent,
  updateFamilyDataByAdmin,
  updateFamilyMember,
} from '../../server/domain/families'
import {
  adminFamilyListQuerySchema,
  MAX_MEMBERS_OF_A_KIND,
  memberSchema,
  type FamilyDataInput,
  type MemberInput,
} from '../../shared/schemas/families'
import {
  ADULT_RELEASE_DATA,
  EMERGENCY_ANSWERS,
  holderCardOf,
  makeAdmin,
  makeDocument,
  makeFamily,
  makeSession,
  RELEASE_DATA,
  t,
  useTestDb,
} from './helpers'

const db = useTestDb()

const child = (values: Partial<MemberInput> = {}): MemberInput => ({
  firstName: 'Matteo',
  lastName: 'Prova',
  birthDate: '2015-04-12',
  gender: 'male',
  relationship: 'sibling',
  kind: 'young',
  ...RELEASE_DATA,
  ...values,
})

/** An adult other than the holder: without email and phone, as signing alone needs them. */
const adult = (values: Partial<MemberInput> = {}): MemberInput =>
  child({ kind: 'adult', relationship: 'parent', birthDate: '1982-01-01', ...values })
/** An adult who signs their own release, with email and phone. */
const paoloAdult = adult({ firstName: 'Paolo', ...ADULT_RELEASE_DATA })

const WEEKEND = 'Sessioni nel weekend (2 notti)'
const WEEK = 'Sessioni settimanali estive (4 notti)'
const ANSWERS = {
  howDidYouHear: 'Passaparola',
  sessionPreferences: [WEEKEND],
  dog: false,
  photoUse: 'private',
  ...EMERGENCY_ANSWERS,
}

/** The family data as /famiglia/profilo sends it: the account holder and one young person. */
const familyData = (values: Partial<FamilyDataInput> = {}): FamilyDataInput => ({
  name: 'Famiglia Prova',
  address: 'Via Roma 1',
  city: 'Taranto',
  postalCode: '74121',
  province: 'TA',
  region: 'Puglia',
  phone: '',
  composition: { adults: 1, youngWithCondition: 0, youngWithoutCondition: 1 },
  guests: [],
  healthConsent: false,
  answers: ANSWERS,
  ...values,
})

const DETAILS = {
  conditions: ['autism'],
  support: ['none'],
  mobility: ['autonomous'],
  communication: ['speaks'],
  care: ['none'],
  notes: 'Descrizione riservata',
}
const withDisability = { hasDisability: true, disability: DETAILS }

/** A family with its account holder's card; its data already confirmed unless `formStatus` says otherwise. */
async function familyWithReferent(values: Parameters<typeof makeFamily>[1] = {}, { holder = false } = {}) {
  const { user, family } = await makeFamily(db, { formStatus: 'submitted', ...values })
  const [referent] = await db
    .insert(t.familyMembers)
    .values({
      familyId: family.id,
      firstName: 'Anna',
      lastName: 'Prova',
      relationship: 'parent',
      isReferent: true,
      // The card of the account holder, as the registration makes it.
      userId: holder ? user.id : null,
    })
    .returning()
  return { user, family, referent: referent!, actor: { userId: user.id, ip: '127.0.0.1' } }
}

/** A card the family data form made, not filled in yet. */
async function emptyCard(familyId: string, values: Partial<typeof t.familyMembers.$inferInsert> = {}) {
  const [card] = await db
    .insert(t.familyMembers)
    .values({ familyId, filledAt: null, ...values })
    .returning()
  return card!
}

async function makeFile(ownerUserId: string) {
  const [file] = await db
    .insert(t.files)
    .values({
      storageKey: `test/${crypto.randomUUID()}.pdf`,
      originalName: 'certificato.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      sha256: '0'.repeat(64),
      purpose: 'personal_document',
      ownerUserId,
      uploadedBy: ownerUserId,
    })
    .returning()
  return file!
}

const auditRows = (action: string) => db.select().from(t.auditLog).where(eq(t.auditLog.action, action))

describe('ownership', () => {
  it('a family never reads, changes or removes the members of another family', async () => {
    const a = await familyWithReferent()
    const b = await familyWithReferent()
    const matteo = await addFamilyMember(db, { familyId: a.family.id, member: child(), actor: a.actor })

    const seenByB = await ownFamilyMembers(db, b.family.id)
    expect(seenByB.members.map(m => m.id)).not.toContain(matteo.id)
    await expect(requireFamilyMember(db, b.family.id, matteo.id)).rejects.toMatchObject({ statusCode: 404 })
    await expect(
      updateFamilyMember(db, {
        familyId: b.family.id,
        memberId: matteo.id,
        member: child({ firstName: 'Cambiato' }),
        actor: b.actor,
      }),
    ).rejects.toMatchObject({ statusCode: 404 })
    await expect(
      removeFamilyMember(db, { familyId: b.family.id, memberId: matteo.id, actor: b.actor }),
    ).rejects.toMatchObject({ statusCode: 404 })

    const [still] = await db.select().from(t.familyMembers).where(eq(t.familyMembers.id, matteo.id))
    expect(still!.firstName).toBe('Matteo')
  })

  it('an identity document names a filled card of the same family, titled by the server, removed only by its account', async () => {
    const a = await familyWithReferent()
    const b = await familyWithReferent()
    const fileA = await makeFile(a.user.id)
    const upload = (familyMemberId: string) =>
      addPersonalDocument(db, {
        familyId: a.family.id,
        userId: a.user.id,
        document: { kind: 'Patente', familyMemberId },
        fileId: fileA.id,
        uploadedBy: a.user.id,
      })
    await expect(upload(b.referent.id)).rejects.toMatchObject({ statusCode: 404 })
    // A card still to fill in has no name for the title.
    const [blank] = await db
      .insert(t.familyMembers)
      .values({ familyId: a.family.id, kind: 'young', filledAt: null })
      .returning({ id: t.familyMembers.id })
    await expect(upload(blank!.id)).rejects.toMatchObject({ statusCode: 400 })

    const { id } = await upload(a.referent.id)
    const listed = await listPersonalDocuments(db, a.user.id)
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ category: 'id_document', title: 'Patente di Anna Prova' })
    expect(listed[0]!.member?.id).toBe(a.referent.id)
    expect(await listPersonalDocuments(db, b.user.id)).toHaveLength(0)

    await expect(removePersonalDocument(db, { userId: b.user.id, documentId: id })).rejects.toMatchObject({
      statusCode: 404,
    })
    // The record goes, the bytes after the commit (their key comes back).
    expect(await removePersonalDocument(db, { userId: a.user.id, documentId: id })).toEqual([fileA.storageKey])
    expect(await listPersonalDocuments(db, a.user.id)).toHaveLength(0)
    expect(await db.select().from(t.files).where(eq(t.files.id, fileA.id))).toHaveLength(0)
  })
})

describe('health data consent', () => {
  it('refuses health details before the consent', async () => {
    const { family, actor } = await familyWithReferent()
    await expect(
      addFamilyMember(db, { familyId: family.id, member: child({ health: withDisability }), actor }),
    ).rejects.toMatchObject({ statusCode: 403 })
    // No health in the body (or an empty one) is fine.
    const member = await addFamilyMember(db, {
      familyId: family.id,
      member: child({ health: { hasDisability: false, disability: null } }),
      actor,
    })
    expect(member.health).toBeNull()
    await expect(
      updateFamilyMember(db, {
        familyId: family.id,
        memberId: member.id,
        member: child({ health: { hasDisability: false, info: { allergies: ['gluten'] } } }),
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(await auditRows('member.health_update')).toHaveLength(0)
  })

  it('stores the details after the consent and audits the change without the values', async () => {
    const { family, actor } = await familyWithReferent()
    await setHealthConsent(db, { familyId: family.id, given: true, actor })
    const member = await addFamilyMember(db, { familyId: family.id, member: child({ health: withDisability }), actor })
    expect(member.health).toEqual({
      hasDisability: true,
      disability: DETAILS,
      info: null,
      answers: {},
    })

    const [audit] = await auditRows('member.health_update')
    expect(audit!.entityId).toBe(member.id)
    expect(audit!.data).toEqual({ familyId: family.id, fields: ['hasDisability', ...Object.keys(DETAILS)] })
    expect(JSON.stringify(audit!.data)).not.toContain('Descrizione riservata')

    // Without `health` the details stay as they are, and nothing is audited.
    await updateFamilyMember(db, {
      familyId: family.id,
      memberId: member.id,
      member: child({ firstName: 'Matteo Luca' }),
      actor,
    })
    const [row] = await db.select().from(t.familyMembers).where(eq(t.familyMembers.id, member.id))
    expect(row!.hasDisability).toBe(true)
    expect(row!.disability).toEqual(DETAILS)
    expect(await auditRows('member.health_update')).toHaveLength(1)

    // The flag is who the card is about: it stays as the card was made, and so do the details.
    await expect(
      updateFamilyMember(db, {
        familyId: family.id,
        memberId: member.id,
        member: child({ health: { hasDisability: false, disability: { notes: 'resta?' } } }),
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 409 })
    const [kept] = await db.select().from(t.familyMembers).where(eq(t.familyMembers.id, member.id))
    expect(kept).toMatchObject({ hasDisability: true, disability: DETAILS })
    expect(await auditRows('member.health_update')).toHaveLength(1)
  })

  it('withdrawing the consent deletes every health detail and hides the fields', async () => {
    const { family, actor } = await familyWithReferent()
    await setHealthConsent(db, { familyId: family.id, given: true, actor })
    const again = await setHealthConsent(db, { familyId: family.id, given: true, actor })
    expect(again.cleared).toBe(0)
    expect(await auditRows('family.health_consent')).toHaveLength(1)
    await addFamilyMember(db, { familyId: family.id, member: child({ health: withDisability }), actor })
    const sofia = await addFamilyMember(db, {
      familyId: family.id,
      member: child({ firstName: 'Sofia', health: { hasDisability: false, info: { allergies: ['milk'] } } }),
      actor,
    })
    expect(sofia.health?.info).toEqual({ allergies: ['milk'] })

    const result = await setHealthConsent(db, { familyId: family.id, given: false, actor })
    expect(result).toEqual({ healthDataConsentAt: null, cleared: 2, documentsRemoved: 0, storageKeys: [] })
    const rows = await db.select().from(t.familyMembers).where(eq(t.familyMembers.familyId, family.id))
    expect(rows.every(row => !row.hasDisability && row.disability === null && row.usefulInfo === null)).toBe(true)
    const own = await ownFamilyMembers(db, family.id)
    expect(own.healthDataConsentAt).toBeNull()
    expect(own.members.every(member => member.health === null)).toBe(true)

    const withdrawn = await db
      .select()
      .from(t.auditLog)
      .where(and(eq(t.auditLog.action, 'member.health_update'), eq(t.auditLog.entityType, 'family_member')))
    expect(withdrawn.map(row => (row.data as { reason?: string }).reason)).toContain('consent_withdrawn')
    expect(await adminFamilyHealth(db, family.id)).toMatchObject({ healthDataConsentAt: null, members: [] })
  })
})

describe('health documents', () => {
  it('withdrawing the consent deletes the certificates and diagnoses uploaded before, with their files', async () => {
    const { user, family, referent, actor } = await familyWithReferent()
    // Families uploaded them until 04/12/2026: now they only stay, so the test writes them as they were.
    const upload = async (category: 'diagnosis' | 'medical_certificate' | 'id_document') => {
      const file = await makeFile(user.id)
      await db.insert(t.personalDocuments).values({
        userId: user.id,
        familyMemberId: referent.id,
        category,
        title: category,
        fileId: file.id,
        uploadedBy: user.id,
      })
      return file
    }
    await upload('id_document')

    await setHealthConsent(db, { familyId: family.id, given: true, actor })
    const health = [await upload('diagnosis'), await upload('medical_certificate')]
    expect((await ownFamilyMembers(db, family.id)).healthDocuments).toBe(2)

    const result = await setHealthConsent(db, { familyId: family.id, given: false, actor })
    expect(result).toMatchObject({ healthDataConsentAt: null, cleared: 0, documentsRemoved: 2 })
    expect([...result.storageKeys].sort()).toEqual(health.map(file => file.storageKey).sort())
    expect((await listPersonalDocuments(db, user.id)).map(document => document.category)).toEqual(['id_document'])
    const ids = health.map(file => file.id)
    expect(await db.select().from(t.files).where(inArray(t.files.id, ids))).toEqual([])
    const withdrawn = (await auditRows('family.health_consent')).find(row => !(row.data as { given: boolean }).given)
    expect(withdrawn!.data).toEqual({ given: false, cleared: 0, documentsRemoved: 2 })
  })
})

describe('members', () => {
  it('keep the holder’s card, and email and phone only of who signs their own release', async () => {
    const { family, referent, actor } = await familyWithReferent({}, { holder: true })
    await expect(removeFamilyMember(db, { familyId: family.id, memberId: referent.id, actor })).rejects.toMatchObject({
      statusCode: 409,
    })
    const holder = await updateFamilyMember(db, {
      familyId: family.id,
      memberId: referent.id,
      member: adult({ firstName: 'Anna', email: 'anna@example.com', phone: '1' }),
      actor,
    })
    expect(holder).toMatchObject({ isHolder: true, email: null, phone: null, fiscalCode: RELEASE_DATA.fiscalCode })
    const minor = await addFamilyMember(db, { familyId: family.id, member: child({ email: 'm@example.com' }), actor })
    expect(minor).toMatchObject({ isHolder: false, email: null, phone: null })
    await expect(
      addFamilyMember(db, { familyId: family.id, member: adult({ firstName: 'Paolo' }), actor }),
    ).rejects.toMatchObject({ statusCode: 400 })
    const paolo = await addFamilyMember(db, {
      familyId: family.id,
      member: adult({ firstName: 'Paolo', email: 'paolo@example.com', phone: '333 1' }),
      actor,
    })
    expect(paolo).toMatchObject({ email: 'paolo@example.com', phone: '333 1', underGuardianship: false })
  })

  it('take no referent from the family: the account holder stays one, and the cards added never are', async () => {
    const { family, referent, actor } = await familyWithReferent({}, { holder: true })
    // As /api/family/members reads them: a referent sent by the family is not even read.
    const asSent = (values: object) => memberSchema.parse({ ...adult(), ...values })
    const holder = await updateFamilyMember(db, {
      familyId: family.id,
      memberId: referent.id,
      member: asSent({ firstName: 'Anna', isReferent: false }),
      actor,
    })
    expect(holder).toMatchObject({ firstName: 'Anna', isReferent: true })
    const added = await addFamilyMember(db, {
      familyId: family.id,
      member: asSent({ firstName: 'Paolo', isReferent: true, email: 'paolo@example.com', phone: '333 1' }),
      actor,
    })
    expect(added.isReferent).toBe(false)
  })

  it('keep who the card is about: the family never changes it once the card is made', async () => {
    const { family, actor } = await familyWithReferent({ healthDataConsentAt: new Date() })
    const matteo = await addFamilyMember(db, { familyId: family.id, member: child(), actor })
    const update = (member: MemberInput) =>
      updateFamilyMember(db, { familyId: family.id, memberId: matteo.id, member, actor })
    await expect(update(adult())).rejects.toMatchObject({ statusCode: 409 })
    await expect(update(child({ relationship: null, health: withDisability }))).rejects.toMatchObject({
      statusCode: 409,
    })
    // An empty card made from the family data keeps its kind too.
    const empty = await emptyCard(family.id, { kind: 'young', hasDisability: true })
    await expect(
      updateFamilyMember(db, {
        familyId: family.id,
        memberId: empty.id,
        member: child({ health: { hasDisability: false } }),
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 409 })

    expect(await update(child({ firstName: 'Mattia' }))).toMatchObject({ firstName: 'Mattia', kind: 'young' })
    const [row] = await db.select().from(t.familyMembers).where(eq(t.familyMembers.id, matteo.id))
    expect(row).toMatchObject({ kind: 'young', hasDisability: false })
  })

  it('the administration makes an adult a referent or no longer one, audited, and a family always keeps one', async () => {
    const { family, referent, actor } = await familyWithReferent()
    const admin = await makeAdmin(db)
    const set = (memberId: string, isReferent: boolean, familyId = family.id) =>
      setMemberReferent(db, { familyId, memberId, isReferent, actor: { userId: admin.id, ip: '127.0.0.1' } })
    const paolo = await addFamilyMember(db, { familyId: family.id, member: paoloAdult, actor })
    const matteo = await addFamilyMember(db, { familyId: family.id, member: child(), actor })
    const empty = await emptyCard(family.id, { kind: 'adult' })

    await expect(set(referent.id, false)).rejects.toMatchObject({ statusCode: 409 })
    await expect(set(empty.id, true)).rejects.toMatchObject({ statusCode: 409 })
    await expect(set(matteo.id, true)).rejects.toMatchObject({ statusCode: 409 })
    const other = await familyWithReferent()
    await expect(set(paolo.id, true, other.family.id)).rejects.toMatchObject({ statusCode: 404 })

    expect(await set(paolo.id, true)).toMatchObject({ id: paolo.id, isReferent: true })
    expect(await set(referent.id, false)).toMatchObject({ id: referent.id, isReferent: false })
    await expect(set(paolo.id, false)).rejects.toMatchObject({ statusCode: 409 })
    // The same again changes nothing and records nothing.
    expect(await set(paolo.id, true)).toMatchObject({ isReferent: true })
    const audits = (await auditRows('member.referent')).map(row => [row.entityId, row.actorUserId, row.data])
    expect(audits).toHaveLength(2)
    expect(audits).toEqual(
      expect.arrayContaining([
        [paolo.id, admin.id, { familyId: family.id, isReferent: true }],
        [referent.id, admin.id, { familyId: family.id, isReferent: false }],
      ]),
    )
  })

  it('give the referent back to the account holder when the family removes the only one', async () => {
    const { user, family, referent, actor } = await familyWithReferent({}, { holder: true })
    const paolo = await addFamilyMember(db, { familyId: family.id, member: paoloAdult, actor })
    const admin = { userId: (await makeAdmin(db)).id, ip: null }
    await setMemberReferent(db, { familyId: family.id, memberId: paolo.id, isReferent: true, actor: admin })
    await setMemberReferent(db, { familyId: family.id, memberId: referent.id, isReferent: false, actor: admin })

    await removeFamilyMember(db, { familyId: family.id, memberId: paolo.id, actor })
    const own = await ownFamilyMembers(db, family.id)
    expect(own.members).toMatchObject([{ id: referent.id, isReferent: true }])
    const byFamily = (await auditRows('member.referent')).filter(row => row.actorUserId === user.id)
    expect(byFamily).toMatchObject([{ entityId: referent.id, data: { familyId: family.id, isReferent: true } }])

    // Without a card of the account holder to take it, the only referent stays.
    const other = await familyWithReferent()
    await expect(
      removeFamilyMember(db, { familyId: other.family.id, memberId: other.referent.id, actor: other.actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('family data', () => {
  it('keeps only known questions and valid values, and refuses a missing or wrong answer', async () => {
    const { family, actor } = await familyWithReferent({ formStatus: 'draft' })
    await expect(
      saveFamilyData(db, {
        familyId: family.id,
        data: familyData({ answers: { howDidYouHear: 'Passaparola' } }),
        actor,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      data: { missing: ['sessionPreferences', 'dog', 'emergencyName1', 'emergencyPhone1', 'photoUse'] },
    })
    await expect(
      saveFamilyData(db, {
        familyId: family.id,
        data: familyData({ answers: { ...ANSWERS, howDidYouHear: 'Televisione' } }),
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 400 })

    const { family: saved } = await saveFamilyData(db, {
      familyId: family.id,
      data: familyData({
        answers: {
          howDidYouHear: 'Passaparola',
          unknownQuestion: 'x',
          association: '   ',
          sessionPreferences: [WEEK, WEEKEND, WEEK],
          dog: true,
          photoUse: 'none',
          ...EMERGENCY_ANSWERS,
        },
      }),
      actor,
    })
    expect(saved.formAnswers).toEqual({
      howDidYouHear: 'Passaparola',
      sessionPreferences: [WEEKEND, WEEK],
      dog: true,
      photoUse: 'none',
      ...EMERGENCY_ANSWERS,
    })
    expect(saved).toMatchObject({ postalCode: '74121', region: 'Puglia', formStatus: 'submitted' })
  })

  it('creates one empty card per person declared, counting the cards already there', async () => {
    const { family, actor } = await familyWithReferent({ formStatus: 'draft' })
    const first = await saveFamilyData(db, {
      familyId: family.id,
      data: familyData({ composition: { adults: 2, youngWithCondition: 0, youngWithoutCondition: 2 } }),
      actor,
    })
    expect(first.cardsCreated).toBe(3)
    expect(first.family.formSubmittedAt).toBeInstanceOf(Date)
    const own = await ownFamilyMembers(db, family.id)
    expect(own.members.map(member => [member.kind, member.firstName])).toEqual([
      ['adult', 'Anna'],
      ['adult', null],
      ['young', null],
      ['young', null],
    ])
    const home = await familyHome(db, { userId: actor.userId, firstName: 'Anna', familyId: family.id })
    // The three new cards, and Anna's: an adult without the birth date.
    expect(home).toMatchObject({ memberCount: 4, cardsToComplete: 4 })

    // Saving again creates only what is missing, and the date of the first confirmation stays.
    const again = await saveFamilyData(db, {
      familyId: family.id,
      data: familyData({ composition: { adults: 3, youngWithCondition: 0, youngWithoutCondition: 2 } }),
      actor,
    })
    expect(again.cardsCreated).toBe(1)
    expect(again.family.formSubmittedAt).toEqual(first.family.formSubmittedAt)
    expect(await auditRows('family.form_submit')).toHaveLength(1)

    // The «-»: an empty card goes away, the last one first.
    const fewer = await saveFamilyData(db, {
      familyId: family.id,
      data: familyData({ composition: { adults: 2, youngWithCondition: 0, youngWithoutCondition: 2 } }),
      actor,
    })
    expect(fewer).toMatchObject({ cardsCreated: 0, cardsRemoved: 1 })

    // A filled card stays: going below it is refused, an empty one beside it goes.
    const [young] = (await ownFamilyMembers(db, family.id)).members.filter(member => member.kind === 'young')
    await updateFamilyMember(db, { familyId: family.id, memberId: young!.id, member: child(), actor })
    await expect(
      saveFamilyData(db, {
        familyId: family.id,
        data: familyData({ composition: { adults: 2, youngWithCondition: 0, youngWithoutCondition: 0 } }),
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 409 })
    const one = await saveFamilyData(db, {
      familyId: family.id,
      data: familyData({ composition: { adults: 2, youngWithCondition: 0, youngWithoutCondition: 1 } }),
      actor,
    })
    expect(one.cardsRemoved).toBe(1)
    expect(await familyProfile(db, one.family)).toMatchObject({
      cards: { adults: 2, youngWithCondition: 0, youngWithoutCondition: 1 },
      filledCards: { adults: 1, youngWithCondition: 0, youngWithoutCondition: 1 },
    })
    const kept = (await ownFamilyMembers(db, family.id)).members.filter(member => member.kind === 'young')
    expect(kept.map(member => member.firstName)).toEqual(['Matteo'])
  })

  it('keeps no relationship for the young person with a condition, and asks it of everyone else', async () => {
    const { family, actor } = await familyWithReferent()
    await setHealthConsent(db, { familyId: family.id, given: true, actor })
    const guest = await addFamilyMember(db, { familyId: family.id, member: child({ health: withDisability }), actor })
    expect(guest.relationship).toBeNull()
    await expect(
      addFamilyMember(db, { familyId: family.id, member: child({ relationship: null }), actor }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('stores the surname as «Famiglia …»', async () => {
    const { family, actor } = await familyWithReferent()
    const { family: saved } = await saveFamilyData(db, {
      familyId: family.id,
      data: familyData({ name: 'Rossi' }),
      actor,
    })
    expect(saved.name).toBe('Famiglia Rossi')
    const same = await updateFamilyDataByAdmin(db, {
      familyId: family.id,
      data: familyData({ name: 'famiglia Rossi' }),
      actor,
    })
    expect(same.name).toBe('famiglia Rossi')
  })

  it('needs the health consent to declare a young person with a condition, and gives it with the form', async () => {
    const { family, actor } = await familyWithReferent({ formStatus: 'draft' })
    const data = familyData({ composition: { adults: 1, youngWithCondition: 1, youngWithoutCondition: 0 } })
    await expect(saveFamilyData(db, { familyId: family.id, data, actor })).rejects.toMatchObject({
      statusCode: 400,
      data: { missing: ['healthConsent'] },
    })
    expect((await ownFamilyMembers(db, family.id)).members).toHaveLength(1)

    // The young person with a condition comes with a name: without it, nothing is saved.
    await expect(
      saveFamilyData(db, { familyId: family.id, data: { ...data, healthConsent: true }, actor }),
    ).rejects.toMatchObject({ statusCode: 400, data: { missing: ['guests'] } })
    // Refused before anything is written: no consent recorded either.
    const [refused] = await db.select().from(t.families).where(eq(t.families.id, family.id))
    expect(refused!.healthDataConsentAt).toBeNull()

    const saved = await saveFamilyData(db, {
      familyId: family.id,
      data: { ...data, healthConsent: true, guests: [{ firstName: 'Matteo' }] },
      actor,
    })
    expect(saved.cardsCreated).toBe(1)
    expect(saved.family.healthDataConsentAt).toBeInstanceOf(Date)
    const card = (await ownFamilyMembers(db, family.id)).members[1]!
    expect(card).toMatchObject({
      kind: 'young',
      firstName: 'Matteo',
      lastName: 'Prova',
      relationship: null,
      health: { hasDisability: true },
    })
    expect(await auditRows('family.health_consent')).toHaveLength(1)
    expect(await auditRows('member.health_update')).toHaveLength(1)

    // The form shows the names already on the cards, and corrects them; none can be left empty.
    const { guests } = await familyProfile(db, saved.family)
    expect(guests).toEqual([{ id: card.id, firstName: 'Matteo', filled: false }])
    const two = { adults: 1, youngWithCondition: 2, youngWithoutCondition: 0 }
    await expect(
      saveFamilyData(db, {
        familyId: family.id,
        data: { ...data, composition: two, guests: [] },
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 400, data: { missing: ['guests'] } })
    const renamed = await saveFamilyData(db, {
      familyId: family.id,
      data: { ...data, composition: two, guests: [{ id: card.id, firstName: 'Mattia' }, { firstName: 'Sara' }] },
      actor,
    })
    expect((await familyProfile(db, renamed.family)).guests.map(guest => guest.firstName)).toEqual(['Mattia', 'Sara'])
    // A card of before names were asked has none: the form asks it too.
    await db.update(t.familyMembers).set({ firstName: null, lastName: null }).where(eq(t.familyMembers.id, card.id))
    await expect(
      saveFamilyData(db, { familyId: family.id, data: { ...data, composition: two }, actor }),
    ).rejects.toMatchObject({ statusCode: 400, data: { missing: ['guests'] } })
    await saveFamilyData(db, {
      familyId: family.id,
      data: { ...data, composition: two, guests: [{ id: card.id, firstName: 'Mattia' }] },
      actor,
    })
    const [named] = await db.select().from(t.familyMembers).where(eq(t.familyMembers.id, card.id))
    expect(named).toMatchObject({ firstName: 'Mattia', lastName: 'Prova' })
    // A page left open: it adds someone whose card came meanwhile, or names a card that went away.
    for (const guests of [[{ firstName: 'Luca' }], [{ id: crypto.randomUUID(), firstName: 'Luca' }]]) {
      await expect(
        saveFamilyData(db, { familyId: family.id, data: { ...data, composition: two, guests }, actor }),
      ).rejects.toMatchObject({ statusCode: 409, data: { reason: 'guests_changed' } })
    }
    // The last one leaves, and an id that is not among the cards left changes nobody.
    const sara = renamed.cards.find(row => row.firstName === 'Sara')!
    const back = await saveFamilyData(db, {
      familyId: family.id,
      data: { ...data, guests: [{ id: sara.id, firstName: 'Nessuno' }] },
      actor,
    })
    expect((await familyProfile(db, back.family)).guests.map(guest => guest.firstName)).toEqual(['Mattia'])

    // A card with only the name the form asked is still the form's: the «-» takes it away, then it comes back.
    const fewer = await saveFamilyData(db, {
      familyId: family.id,
      data: { ...data, composition: { adults: 1, youngWithCondition: 0, youngWithoutCondition: 0 } },
      actor,
    })
    expect(fewer.cardsRemoved).toBe(1)
    await saveFamilyData(db, { familyId: family.id, data: { ...data, guests: [{ firstName: 'Matteo' }] }, actor })

    // Withdrawing the consent deletes the health data: the card stays, without the condition.
    await setHealthConsent(db, { familyId: family.id, given: false, actor })
    const [row] = await db.select().from(t.families).where(eq(t.families.id, family.id))
    expect((await familyProfile(db, row!)).cards).toEqual({
      adults: 1,
      youngWithCondition: 0,
      youngWithoutCondition: 1,
    })
  })

  it('adds a card by hand only after the family data is confirmed, and within the limit of the form', async () => {
    const draft = await familyWithReferent({ formStatus: 'draft' })
    await expect(
      addFamilyMember(db, { familyId: draft.family.id, member: child(), actor: draft.actor }),
    ).rejects.toMatchObject({ statusCode: 409 })

    const { family, actor } = await familyWithReferent()
    await db
      .insert(t.familyMembers)
      .values(
        Array.from({ length: MAX_MEMBERS_OF_A_KIND - 1 }, () => ({ familyId: family.id, kind: 'adult' as const })),
      )
    await expect(
      addFamilyMember(db, { familyId: family.id, member: child({ kind: 'adult', relationship: 'parent' }), actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    await addFamilyMember(db, { familyId: family.id, member: child(), actor })
  })
})

describe('administration', () => {
  it('lists families with filters and never with health details', async () => {
    const rossi = await familyWithReferent({ name: 'Famiglia Rossi', city: 'Taranto', province: 'TA' })
    await setHealthConsent(db, { familyId: rossi.family.id, given: true, actor: rossi.actor })
    await addFamilyMember(db, {
      familyId: rossi.family.id,
      member: child({ firstName: 'Matteo', lastName: 'Rossi', health: withDisability }),
      actor: rossi.actor,
    })
    // Back to unconfirmed, for the filter by status below.
    await db.update(t.families).set({ formStatus: 'draft' }).where(eq(t.families.id, rossi.family.id))
    const bianchi = await familyWithReferent({ name: 'Famiglia Bianchi', city: 'Bari', province: 'BA' })
    await saveFamilyData(db, {
      familyId: bianchi.family.id,
      data: familyData({
        name: 'Famiglia Bianchi',
        city: 'Bari',
        province: 'BA',
        composition: { adults: 1, youngWithCondition: 0, youngWithoutCondition: 0 },
      }),
      actor: bianchi.actor,
    })
    const session = await makeSession(db, {
      title: 'Sessione di luglio',
      startDate: '2027-07-05',
      endDate: '2027-07-11',
    })
    const older = await makeSession(db, { title: 'Sessione di giugno', startDate: '2027-06-01', endDate: '2027-06-07' })
    await db.insert(t.sessionFamilies).values([
      { sessionId: older.id, familyId: rossi.family.id, kind: 'slot', status: 'confirmed' },
      { sessionId: session.id, familyId: rossi.family.id, kind: 'reserve', reserveRank: 1, status: 'selected' },
    ])

    const query = (values: Record<string, string> = {}) => adminFamilyListQuerySchema.parse(values)
    const all = await listFamilies(db, query())
    expect(all.total).toBe(2)
    expect(all.items.map(item => item.name)).toEqual(['Famiglia Bianchi', 'Famiglia Rossi'])
    expect(all.provinces).toEqual(['BA', 'TA'])
    const rossiItem = all.items.find(item => item.id === rossi.family.id)!
    expect(rossiItem.memberCount).toBe(2)
    expect(rossiItem.phone).toBeNull()
    // The account's phone when the family has none, then the family's.
    const phoneOf = async () => (await listFamilies(db, query({ q: 'Rossi' }))).items[0]!.phone
    await db.update(t.users).set({ phone: '333 1234567' }).where(eq(t.users.id, rossi.family.userId))
    expect(await phoneOf()).toBe('333 1234567')
    await db.update(t.families).set({ phone: '348 7654321' }).where(eq(t.families.id, rossi.family.id))
    expect(await phoneOf()).toBe('348 7654321')
    expect(rossiItem.lastSession).toMatchObject({ title: 'Sessione di luglio', kind: 'reserve' })
    expect(JSON.stringify(all)).not.toMatch(/Descrizione riservata|hasDisability|disability/)

    expect((await listFamilies(db, query({ disability: 'yes' }))).items.map(i => i.id)).toEqual([rossi.family.id])
    expect((await listFamilies(db, query({ disability: 'many' }))).total).toBe(0)
    // Matteo: autism, born on 12/04/2015.
    const ids = async (values: Record<string, string>) => (await listFamilies(db, query(values))).items.map(i => i.id)
    expect(await ids({ condition: 'autism' })).toEqual([rossi.family.id])
    expect(await ids({ condition: 'epilepsy' })).toEqual([])
    expect(await ids({ ageRange: 'preteens' })).toEqual([rossi.family.id])
    expect(await ids({ ageRange: 'out' })).toEqual([])
    expect(await ids({ members: '2' })).toEqual([rossi.family.id])
    expect(await ids({ members: '1' })).toEqual([bianchi.family.id])
    expect(await ids({ members: '6' })).toEqual([])
    // A region narrows the provinces offered.
    await db.update(t.families).set({ region: 'Puglia' }).where(eq(t.families.id, bianchi.family.id))
    await db.update(t.families).set({ region: 'Basilicata' }).where(eq(t.families.id, rossi.family.id))
    expect((await listFamilies(db, query({ region: 'Puglia' }))).provinces).toEqual(['BA'])
    expect((await listFamilies(db, query({ formStatus: 'submitted' }))).items.map(i => i.id)).toEqual([
      bianchi.family.id,
    ])
    expect((await listFamilies(db, query({ province: 'ta' }))).items.map(i => i.id)).toEqual([rossi.family.id])
    expect((await listFamilies(db, query({ q: 'matteo ross' }))).items.map(i => i.id)).toEqual([rossi.family.id])
    expect((await listFamilies(db, query({ q: '100%' }))).total).toBe(0)
    const sorted = await listFamilies(db, query({ sort: 'members', order: 'desc' }))
    expect(sorted.items[0]!.id).toBe(rossi.family.id)
    // By application, the data sent: who has not sent them comes last, whichever the direction.
    const sentOn = (familyId: string, formSubmittedAt: Date | null) =>
      db
        .update(t.families)
        .set({ formSubmittedAt, formStatus: formSubmittedAt ? 'submitted' : 'draft' })
        .where(eq(t.families.id, familyId))
    await sentOn(rossi.family.id, null)
    await sentOn(bianchi.family.id, new Date('2026-11-05T10:00:00Z'))
    expect(await ids({ sort: 'submittedAt', order: 'desc' })).toEqual([bianchi.family.id, rossi.family.id])
    await sentOn(rossi.family.id, new Date('2026-11-02T10:00:00Z'))
    expect(await ids({ sort: 'submittedAt' })).toEqual([rossi.family.id, bianchi.family.id])
    expect(await ids({ sort: 'submittedAt', order: 'desc' })).toEqual([bianchi.family.id, rossi.family.id])
    const paged = await listFamilies(db, query({ pageSize: '1', page: '2' }))
    expect(paged.items.map(i => i.name)).toEqual(['Famiglia Rossi'])
    expect(paged.total).toBe(2)
  })

  it('sends the age notice once, when every card is complete and no young person with a condition fits', async () => {
    const { user, family, actor } = await familyWithReferent()
    await db
      .update(t.familyMembers)
      .set({ birthDate: '1980-01-01', ...holderCardOf(user) })
      .where(eq(t.familyMembers.familyId, family.id))
    await setHealthConsent(db, { familyId: family.id, given: true, actor })
    const ctx = { appUrl: 'http://localhost' }
    const today = '2026-11-13'
    await addFamilyMember(db, {
      familyId: family.id,
      member: child({ birthDate: '2001-05-01', health: withDisability, underGuardianship: true }),
      actor,
    })
    const [notice] = await guestAgeNotice(db, { familyId: family.id, ctx, today })
    expect(notice).toMatchObject({ template: 'family.age_notice' })
    expect(notice!.text).not.toMatch(/autism|disabilit|patologi/i)
    expect(await guestAgeNotice(db, { familyId: family.id, ctx, today })).toEqual([])

    // A brother or sister with a condition within the ages makes the family fit: no notice.
    await db.update(t.families).set({ ageNoticeAt: null }).where(eq(t.families.id, family.id))
    await addFamilyMember(db, {
      familyId: family.id,
      member: child({ firstName: 'Sara', birthDate: '2016-03-01', health: withDisability }),
      actor,
    })
    expect(await guestAgeNotice(db, { familyId: family.id, ctx, today })).toEqual([])
  })

  it('keeps health details out of the record and in the reserved endpoint only', async () => {
    const { family, actor } = await familyWithReferent()
    await setHealthConsent(db, { familyId: family.id, given: true, actor })
    const member = await addFamilyMember(db, { familyId: family.id, member: child({ health: withDisability }), actor })
    const detail = await adminFamilyDetail(db, family.id)
    expect(detail.members).toHaveLength(2)
    expect(JSON.stringify(detail)).not.toMatch(/Descrizione riservata|hasDisability/)
    const health = await adminFamilyHealth(db, family.id)
    expect(health.members.find(m => m.id === member.id)).toMatchObject({ hasDisability: true })
    await expect(adminFamilyDetail(db, crypto.randomUUID())).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('family data edited by the administration', () => {
  it('saves the data and audits the names of the changed fields', async () => {
    const { family } = await familyWithReferent({ name: 'Famiglia Verdi', city: 'Bari', address: 'Via Roma 1' })
    const admin = await makeAdmin(db)
    const row = await updateFamilyDataByAdmin(db, {
      familyId: family.id,
      data: { name: 'Famiglia Verdi', city: 'Lecce', province: 'LE', address: '' },
      actor: { userId: admin.id },
    })
    expect(row).toMatchObject({ name: 'Famiglia Verdi', city: 'Lecce', province: 'LE', address: null, phone: null })
    const [audit] = await auditRows('family.update_by_admin')
    expect(audit!.actorUserId).toBe(admin.id)
    expect(audit!.data).toEqual({ fields: ['address', 'city', 'province'] })
    await expect(
      updateFamilyDataByAdmin(db, { familyId: crypto.randomUUID(), data: { name: 'X' }, actor: { userId: admin.id } }),
    ).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('family home', () => {
  it('counts what is left and shows only a confirmed upcoming session', async () => {
    const { user, family } = await familyWithReferent({ formStatus: 'draft' })
    const invited = await makeSession(db, { status: 'inviting', startDate: '2027-06-01', endDate: '2027-06-07' })
    const confirmed = await makeSession(db, { status: 'confirmed', startDate: '2027-07-01', endDate: '2027-07-07' })
    await db.insert(t.sessionFamilies).values([
      { sessionId: invited.id, familyId: family.id, kind: 'slot', status: 'invited' },
      { sessionId: confirmed.id, familyId: family.id, kind: 'slot', status: 'confirmed' },
    ])
    const document = await makeDocument(db)
    const archived = await makeDocument(db, { archivedAt: new Date() })
    await db.insert(t.signatureRequests).values([
      { documentId: document.id, userId: user.id },
      { documentId: archived.id, userId: user.id },
    ])

    const home = await familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id, today: '2027-01-10' })
    expect(home).toMatchObject({ memberCount: 1, healthConsent: false, pendingSignatures: 1, formStatus: 'draft' })
    expect(home.nextSession?.id).toBe(confirmed.id)

    const later = await familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id, today: '2027-07-08' })
    expect(later.nextSession).toBeNull()
  })
})
