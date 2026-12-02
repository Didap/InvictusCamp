// The forms of the families against a real database: the form of the code until the first save, the revision
// that stops two people overwriting each other, the questions the code reads, kinds of answer that keep the
// answers, options and questions taken out, conditions, and a new required question for a family that had
// already confirmed.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  addFamilyMember,
  adminFamilyDetail,
  adminFamilyHealth,
  familyHome,
  ownFamilyMembers,
  saveFamilyData,
  updateFamilyMember,
} from '../../server/domain/families'
import { canteenOf } from '../../server/domain/canteen'
import { familyFeedbackForm, feedbackYear, submitFeedback } from '../../server/domain/feedback'
import { getForm, listForms, saveForm } from '../../server/domain/questionnaires'
import { PHOTO_USE } from '../../shared/content/family-form'
import { FORMS } from '../../shared/content/forms'
import { memberSchema, type FamilyDataInput } from '../../shared/schemas/families'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import { MEMBER_FORMS, type FormContent, type FormKey, type FormSection } from '../../shared/types/forms'
import { OTHER, formQuestions, optionOf } from '../../shared/utils/forms'
import {
  ADULT_RELEASE_DATA,
  EMERGENCY_ANSWERS,
  makeAdmin,
  makeFamily,
  makeSession,
  RELEASE_DATA,
  t,
  useTestDb,
} from './helpers'

const db = useTestDb()

const WEEKEND = 'Sessioni nel weekend (2 notti)'
const WEEK = 'Sessioni settimanali estive (4 notti)'
const ANSWERS = {
  howDidYouHear: 'Passaparola',
  association: 'Associazione Insieme',
  sessionPreferences: [WEEK, WEEKEND],
  dog: false,
  photoUse: 'private',
  ...EMERGENCY_ANSWERS,
}

const familyData = (answers: FamilyDataInput['answers'] = ANSWERS): FamilyDataInput => ({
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
  answers,
})

/** The starting form, to change in a test. */
const sections = (key: FormKey = 'family'): FormSection[] => structuredClone(FORMS[key].content.sections)
const question = (form: FormSection[], id: string) => formQuestions(form).find(item => item.id === id)!

async function save(form: FormSection[], revision: number, key: FormKey = 'family', texts: FormContent['texts'] = {}) {
  const admin = await makeAdmin(db)
  const values = formSaveSchema.parse({ key, revision, sections: form, texts })
  return saveForm(db, { values, actor: { userId: admin.id, ip: null } })
}

async function confirmedFamily() {
  const { user, family } = await makeFamily(db)
  await saveFamilyData(db, { familyId: family.id, data: familyData(), actor: { userId: user.id, ip: null } })
  return { user, family }
}

const answersOf = async (familyId: string) =>
  (await db.select().from(t.families).where(eq(t.families.id, familyId)))[0]!.formAnswers

describe('family form', () => {
  it('is the form of the code until the first save, then the saved one with its revision', async () => {
    expect(await getForm(db, 'family')).toMatchObject({ revision: 0, updatedAt: null, content: FORMS.family.content })

    const form = sections()
    question(form, 'dog').label = 'Viaggiate con un cane?'
    const saved = await save(form, 0, 'family', { name: { label: 'Cognome', help: 'Come nei documenti' } })
    expect(saved).toMatchObject({ revision: 1, updatedByName: 'Giulia Conte' })
    expect(question(saved.content.sections, 'dog').label).toBe('Viaggiate con un cane?')
    expect(saved.content.texts).toEqual({ name: { label: 'Cognome', help: 'Come nei documenti' } })
    // The other forms are still the code's.
    expect((await listForms(db)).map(item => [item.key, item.updatedAt === null])).toEqual([
      ['family', false],
      ['adults', true],
      ['youngWithCondition', true],
      ['youngWithoutCondition', true],
      ['feedback', true],
      ['staff', true],
      ['volunteer', true],
    ])

    // Saved by someone else meanwhile: the old revision is refused, the first save stays.
    await expect(save(sections(), 0)).rejects.toMatchObject({ statusCode: 409 })
    await expect(save(sections(), 5)).rejects.toMatchObject({ statusCode: 409 })
    expect((await save(sections(), 1)).revision).toBe(2)

    const audit = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'family_form.update'))
    expect(audit.map(row => row.data?.revision).sort()).toEqual([1, 2])
    // The audit keeps the form before each save.
    const first = audit.find(row => row.data?.revision === 1)!.data!
    expect(first).toMatchObject({ key: 'family', changed: ['dog'], added: [], removed: [] })
    expect(question(first.previous as FormSection[], 'dog').label).toBe('Avete un cane che viaggia con voi?')
  })

  it('reads a form saved when the options were texts, and the answers that hold them', async () => {
    const { user, family } = await confirmedFamily()
    const legacy = structuredClone(FORMS.family.content.sections).map(section => ({
      ...section,
      questions: section.questions.map(({ options, ...item }) => ({
        ...item,
        ...(options ? { options: options.map(option => option.label) } : {}),
      })),
    }))
    await db
      .insert(t.questionnaires)
      .values({ key: 'family', content: { sections: legacy, retired: [] } as unknown as FormContent })
    const form = await getForm(db, 'family')
    expect(question(form.content.sections, 'howDidYouHear').options![0]).toEqual(optionOf('Passaparola'))
    const actor = { userId: user.id, ip: null }
    await saveFamilyData(db, { familyId: family.id, data: familyData(), actor })
    expect(await answersOf(family.id)).toMatchObject({ howDidYouHear: 'Passaparola' })
  })

  it('keeps the questions the code reads, with what the code needs of them', async () => {
    const release = (all: FormSection[]) => all.find(section => section.id === 'release')!
    const without = sections()
    release(without).questions = [{ id: 'other', label: 'Altro', type: 'text' }]
    await expect(save(without, 0)).rejects.toMatchObject({ statusCode: 400 })

    // Moved, with new texts, options renamed and one more: fine. The rest is the code's once saved.
    const moved = sections()
    const consent = release(moved).questions.shift()!
    moved[0]!.questions.push({ ...consent, label: 'Possiamo fotografarvi?', help: 'Per il sito.' })
    release(moved).questions.push({ id: 'other', label: 'Altro', type: 'text' })
    const needs = question(moved, 'accommodationNeeds')
    needs.options = [
      { id: 'Cucina', label: 'Angolo cottura' },
      { id: 'o1', label: 'Aria condizionata' },
    ]
    needs.type = 'dropdown'
    const photos = question(moved, 'photoUse')
    delete photos.required
    photos.type = 'multiselect'
    photos.menu = true
    photos.options!.pop()
    photos.showIf = { match: 'all', rules: [{ question: '@adults', op: 'atLeast', values: ['2'] }] }
    const saved = (await save(moved, 0)).content.sections
    expect(question(saved, 'accommodationNeeds')).toMatchObject({ type: 'multiselect' })
    expect(question(saved, 'photoUse')).not.toHaveProperty('menu')
    expect(question(saved, 'accommodationNeeds').options!.map(option => option.label)).toEqual([
      'Angolo cottura',
      'Aria condizionata',
      'Bagno senza barriere architettoniche',
      'Microonde',
    ])
    expect(question(saved, 'photoUse')).toMatchObject({
      type: 'select',
      required: true,
      label: 'Possiamo fotografarvi?',
    })
    expect(question(saved, 'photoUse').options!.map(option => option.id)).toEqual(['none', 'private', 'promotional'])
    expect(question(saved, 'photoUse').showIf).toBeUndefined()
  })

  it('puts the question on photos in the place of the two of before, whose answers stay', async () => {
    const { user, family } = await confirmedFamily()
    // As the administration saved it before: two questions, one with its own words and one in a section of its own.
    // Before the emergency contacts too: they come back in their own section, before the one on photos.
    const before = sections()
      .filter(section => section.id !== 'emergency')
      .map(section => ({ ...section, questions: section.questions.filter(item => item.id !== 'photoUse') }))
    before[2] = {
      id: 'release',
      title: 'Le nostre autorizzazioni',
      questions: [{ id: 'photoConsent', label: 'Testo di Nicola', type: 'boolean', required: true }],
    }
    const publication = { id: 'publicationConsent', label: 'Pubblicazione?', type: 'boolean' as const, required: true }
    before.push({ id: 'last', title: 'Altro', questions: [publication] })
    await db.insert(t.questionnaires).values({ key: 'family', content: { sections: before, retired: [], texts: {} } })
    const { photoUse: _, ...old } = ANSWERS
    const answered = { ...old, photoConsent: true, publicationConsent: false }
    await db.update(t.families).set({ formAnswers: answered }).where(eq(t.families.id, family.id))

    const form = (await getForm(db, 'family')).content
    expect(form.sections.map(section => section.title)).toContain('Le nostre autorizzazioni')
    expect(form.sections.map(section => section.title)).not.toContain('Altro')
    expect(form.sections.find(section => section.id === 'release')!.questions).toEqual([PHOTO_USE])
    expect(form.sections.map(section => section.id).slice(-2)).toEqual(['emergency', 'release'])
    expect(form.retired.map(item => [item.id, item.label])).toEqual([
      ['photoConsent', 'Testo di Nicola'],
      ['publicationConsent', 'Pubblicazione?'],
    ])
    // It is asked of who had answered the others, and their answers are kept.
    const home = () => familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id })
    expect((await home()).questionsToAnswer).toBe(1)
    const actor = { userId: user.id, ip: null }
    await expect(
      saveFamilyData(db, { familyId: family.id, data: familyData({ ...old }), actor }),
    ).rejects.toMatchObject({ data: { missing: ['photoUse'] } })
    await saveFamilyData(db, { familyId: family.id, data: familyData({ ...old, photoUse: 'none' }), actor })
    expect(await answersOf(family.id)).toMatchObject({
      photoUse: 'none',
      photoConsent: true,
      publicationConsent: false,
    })
    // Saved by the administration, it stays so.
    const saved = await save(form.sections, 1)
    expect(saved.content.retired.map(item => item.id)).toEqual(['photoConsent', 'publicationConsent'])
    expect(question(saved.content.sections, 'photoUse').options).toEqual(PHOTO_USE.options)
  })

  it('changes the kind of answer only where the answers given still fit', async () => {
    const { user, family } = await confirmedFamily()
    const changed = sections()
    Object.assign(question(changed, 'howDidYouHear'), { type: 'text', options: undefined })
    await expect(save(changed, 0)).rejects.toMatchObject({ statusCode: 400 })

    // One choice becomes several, several become one: the answers are still there.
    const wider = sections()
    question(wider, 'association').type = 'textarea'
    question(wider, 'howDidYouHear').type = 'multiselect'
    question(wider, 'sessionPreferences').type = 'dropdown'
    await save(wider, 0)
    const home = () => familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id })
    // Two sessions chosen are too many for a single choice: that one is to answer again.
    expect((await home()).questionsToAnswer).toBe(1)
    const actor = { userId: user.id, ip: null }
    const answers = { ...ANSWERS, howDidYouHear: ['Altro', 'Passaparola'], sessionPreferences: WEEK }
    await saveFamilyData(db, { familyId: family.id, data: familyData(answers), actor })
    expect(await answersOf(family.id)).toMatchObject({
      howDidYouHear: ['Passaparola', 'Altro'],
      sessionPreferences: WEEK,
    })
  })

  it('refuses ids objects already have', () => {
    const form = sections()
    form[0]!.questions.push({ id: 'constructor', label: 'Domanda', type: 'text' })
    expect(formSaveSchema.safeParse({ key: 'family', revision: 0, sections: form }).success).toBe(false)
  })

  it('renames options without touching the answers, and remembers those taken out', async () => {
    const { family } = await confirmedFamily()
    const form = sections()
    question(form, 'howDidYouHear').options![0]!.label = 'Amici e parenti'
    question(form, 'sessionPreferences').options!.splice(0, 1, { id: 'o1', label: 'Capodanno' })
    const saved = (await save(form, 0)).content.sections
    expect(await answersOf(family.id)).toMatchObject({ howDidYouHear: 'Passaparola' })
    expect(question(saved, 'howDidYouHear').options![0]).toEqual({ id: 'Passaparola', label: 'Amici e parenti' })
    expect(question(saved, 'sessionPreferences').retiredOptions).toEqual([optionOf(WEEKEND)])
    // Back among the options, it is no longer retired; the one that went out now is.
    const back = (await save(sections(), 1)).content.sections
    expect(question(back, 'sessionPreferences').retiredOptions).toEqual([{ id: 'o1', label: 'Capodanno' }])
    expect(question(back, 'howDidYouHear').retiredOptions).toBeUndefined()
  })

  it('asks a conditional question only when its condition holds, and drops its answer otherwise', async () => {
    const { user, family } = await makeFamily(db)
    const actor = { userId: user.id, ip: null }
    const form = sections()
    form[1]!.questions.push(
      {
        id: 'dogSize',
        label: 'Che taglia è il cane?',
        type: 'select',
        required: true,
        other: true,
        options: [
          { id: 'small', label: 'Piccola' },
          // Only for who comes in summer: an option with a condition of its own.
          {
            id: 'big',
            label: 'Grande',
            showIf: { match: 'all', rules: [{ question: 'sessionPreferences', op: 'is', values: [WEEK] }] },
          },
        ],
        showIf: { match: 'all', rules: [{ question: 'dog', op: 'is', values: ['true'] }] },
      },
      {
        id: 'dogName',
        label: 'Come si chiama?',
        type: 'text',
        required: true,
        showIf: { match: 'all', rules: [{ question: 'dogSize', op: 'is', values: ['small', OTHER] }] },
      },
    )
    await save(form, 0)
    const put = (answers: FamilyDataInput['answers']) =>
      saveFamilyData(db, { familyId: family.id, data: familyData({ ...ANSWERS, ...answers }), actor })

    // No dog: the two questions are not asked, what is sent for them does not stay.
    await put({ dog: false, dogSize: 'small', dogName: 'Argo' })
    expect(await answersOf(family.id)).not.toHaveProperty('dogSize')
    expect(await answersOf(family.id)).not.toHaveProperty('dogName')

    // The admin record knows what was not asked: it does not read «Non indicato».
    expect((await adminFamilyDetail(db, family.id)).hiddenQuestions).toEqual(['dogSize', 'dogName'])

    // A dog: they become required, one after the other.
    await expect(put({ dog: true })).rejects.toMatchObject({ statusCode: 400, data: { missing: ['dogSize'] } })
    await expect(put({ dog: true, dogSize: 'small' })).rejects.toMatchObject({ data: { missing: ['dogName'] } })
    await put({ dog: true, dogSize: 'big' })
    expect(await answersOf(family.id)).toMatchObject({ dog: true, dogSize: 'big' })
    await put({ dog: true, dogSize: `${OTHER}  Enorme `, dogName: 'Argo' })
    expect(await answersOf(family.id)).toMatchObject({ dogSize: `${OTHER}Enorme`, dogName: 'Argo' })
    await expect(put({ dog: true, dogSize: OTHER, dogName: 'Argo' })).rejects.toMatchObject({ statusCode: 400 })
    // The option with a condition is not among the answers when it does not show.
    await expect(put({ dog: true, dogSize: 'big', sessionPreferences: [WEEKEND] })).rejects.toMatchObject({
      statusCode: 400,
    })

    // A condition can only read what comes before it, and answers that exist.
    const wrong = structuredClone(form)
    wrong[1]!.questions.reverse()
    expect(formSaveSchema.safeParse({ key: 'family', revision: 1, sections: wrong }).success).toBe(false)
    const unknown = structuredClone(form)
    question(unknown, 'dogName').showIf!.rules[0]!.values = ['enormous']
    expect(formSaveSchema.safeParse({ key: 'family', revision: 1, sections: unknown }).success).toBe(false)
  })

  it('reads the composition of the family in the conditions', async () => {
    const { user, family } = await makeFamily(db)
    const actor = { userId: user.id, ip: null }
    const form = sections()
    form[1]!.questions.push({
      id: 'siblings',
      label: 'I fratelli partecipano?',
      type: 'boolean',
      required: true,
      showIf: { match: 'all', rules: [{ question: '@youngWithoutCondition', op: 'atLeast', values: ['1'] }] },
    })
    await save(form, 0)
    await expect(saveFamilyData(db, { familyId: family.id, data: familyData(), actor })).rejects.toMatchObject({
      data: { missing: ['siblings'] },
    })
    const alone = { ...familyData(), composition: { adults: 2, youngWithCondition: 0, youngWithoutCondition: 0 } }
    await saveFamilyData(db, { familyId: family.id, data: alone, actor })
  })

  it('checks numbers, dates, scales and how many options are picked', async () => {
    const { user, family } = await makeFamily(db)
    const actor = { userId: user.id, ip: null }
    const form = sections()
    question(form, 'sessionPreferences').max = 1
    form[1]!.questions.push(
      { id: 'nights', label: 'Notti', type: 'number', min: 1, max: 7 },
      { id: 'arrival', label: 'Arrivo', type: 'date' },
      { id: 'hour', label: 'Ora', type: 'time' },
      { id: 'wish', label: 'Voglia', type: 'scale', scale: { min: 0, max: 10 } },
      { id: 'note', label: 'Nota', type: 'info', required: true },
    )
    const saved = await save(form, 0)
    expect(question(saved.content.sections, 'note').required).toBeUndefined()
    const one = { ...ANSWERS, sessionPreferences: [WEEK] }
    const put = (answers: FamilyDataInput['answers']) =>
      saveFamilyData(db, { familyId: family.id, data: familyData({ ...one, ...answers }), actor })
    for (const wrong of [
      { nights: 9 },
      { nights: 'due' },
      { arrival: '2027-02-30' },
      { hour: '25:00' },
      { wish: 11 },
      { sessionPreferences: [WEEK, WEEKEND] },
    ]) {
      await expect(put(wrong)).rejects.toMatchObject({ statusCode: 400 })
    }
    await put({ nights: 2, arrival: '2027-06-01', hour: '09:30', wish: 0 })
    expect(await answersOf(family.id)).toMatchObject({ nights: 2, arrival: '2027-06-01', hour: '09:30', wish: 0 })
  })

  it('keeps the answers to a question taken out, also when the family saves again', async () => {
    const { user, family } = await confirmedFamily()
    const form = sections()
    form[0]!.questions = form[0]!.questions.filter(item => item.id !== 'association')
    const saved = await save(form, 0)
    // After the two questions on photos of before, which the code took out.
    expect(saved.content.retired.map(item => item.id)).toEqual(['photoConsent', 'publicationConsent', 'association'])

    // An answer to an id the form never had (an old version of the code) does not survive the save.
    await db
      .update(t.families)
      .set({ formAnswers: { ...(await answersOf(family.id)), dietaryNeeds: 'Senza glutine' } })
      .where(eq(t.families.id, family.id))
    const { association: _, ...rest } = ANSWERS
    await saveFamilyData(db, { familyId: family.id, data: familyData(rest), actor: { userId: user.id, ip: null } })
    const stored = await answersOf(family.id)
    expect(stored).toMatchObject({ association: 'Associazione Insieme', howDidYouHear: 'Passaparola' })
    expect(stored).not.toHaveProperty('dietaryNeeds')

    // Back in the form, it keeps its type (its answers are still there) and leaves `retired`.
    const back = sections()
    Object.assign(question(back, 'association'), { type: 'select', options: [optionOf('Sì'), optionOf('No')] })
    await expect(save(back, 1)).rejects.toMatchObject({ statusCode: 400 })
    expect((await save(sections(), 1)).content.retired.map(item => item.id)).not.toContain('association')
  })

  it('asks a family that had confirmed for a new required question, without undoing the confirmation', async () => {
    const { user, family } = await confirmedFamily()
    const form = sections()
    form[1]!.questions.push({ id: 'arrival', label: 'Come arrivate al camp?', type: 'text', required: true })
    await save(form, 0)

    const home = () => familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id })
    expect(await home()).toMatchObject({ formStatus: 'submitted', questionsToAnswer: 1 })

    const actor = { userId: user.id, ip: null }
    await expect(saveFamilyData(db, { familyId: family.id, data: familyData(), actor })).rejects.toMatchObject({
      statusCode: 400,
    })
    await saveFamilyData(db, { familyId: family.id, data: familyData({ ...ANSWERS, arrival: 'In auto' }), actor })
    expect(await home()).toMatchObject({ questionsToAnswer: 0 })

    // An option taken out leaves the families that chose it with a question to answer again.
    const fewer = structuredClone(form)
    question(fewer, 'howDidYouHear').options = [optionOf('Social network'), optionOf('Altro')]
    await save(fewer, 1)
    expect(await home()).toMatchObject({ formStatus: 'submitted', questionsToAnswer: 1 })
  })

  it('refuses a family save made against an older form', async () => {
    const { user, family } = await confirmedFamily()
    const form = await save(sections(), 0)
    const actor = { userId: user.id, ip: null }
    await expect(
      saveFamilyData(db, { familyId: family.id, data: { ...familyData(), formRevision: 0 }, actor }),
    ).rejects.toMatchObject({ statusCode: 409, data: { reason: 'form_changed' } })
    await saveFamilyData(db, { familyId: family.id, data: { ...familyData(), formRevision: form.revision }, actor })
  })
})

describe('member cards form', () => {
  const DETAILS = {
    conditions: ['autism'],
    support: ['none'],
    mobility: ['autonomous'],
    communication: ['speaks'],
    care: ['none'],
  }
  const child = (health: object, extra: object = {}) =>
    memberSchema.parse({
      firstName: 'Matteo',
      lastName: 'Prova',
      birthDate: '2015-04-01',
      gender: 'male',
      kind: 'young',
      ...RELEASE_DATA,
      health: { hasDisability: true, ...health },
      ...extra,
    })

  async function familyWithConsent() {
    const { user, family } = await confirmedFamily()
    await db.update(t.families).set({ healthDataConsentAt: new Date() }).where(eq(t.families.id, family.id))
    return { family, actor: { userId: user.id, ip: null }, user }
  }

  it('asks the questions the administration built, with conditions, options of its own and canteen words', async () => {
    const { family, actor, user } = await familyWithConsent()
    const form = sections('youngWithCondition')
    question(form, 'conditions').options!.push({ id: 'rare', label: 'Malattia rara' })
    question(form, 'allergies').options!.push({ id: 'kiwi', label: 'Kiwi', canteen: 'senza kiwi' })
    question(form, 'allergies').other = true
    form[0]!.questions.push({
      id: 'crises',
      label: 'Ogni quanto ha una crisi?',
      type: 'text',
      required: true,
      showIf: { match: 'all', rules: [{ question: 'conditions', op: 'is', values: ['epilepsy'] }] },
    })
    form[1]!.questions.push({
      id: 'size',
      label: 'Taglia della maglietta',
      type: 'dropdown',
      options: [optionOf('S'), optionOf('M')],
    })
    const { revision } = await save(form, 0, 'youngWithCondition')
    const adultForm = sections('adults')
    adultForm[0]!.questions.push({ id: 'job', label: 'Professione', type: 'text' })
    await save(adultForm, 0, 'adults')

    const add = (health: object) => addFamilyMember(db, { familyId: family.id, member: child(health), actor })
    await expect(add({ disability: { ...DETAILS, support: [] } })).rejects.toMatchObject({
      statusCode: 400,
      data: { missing: ['support'] },
    })
    await expect(add({ disability: { ...DETAILS, care: ['none', 'seizures'] } })).rejects.toMatchObject({
      statusCode: 400,
    })
    await expect(add({ disability: { ...DETAILS, conditions: ['epilepsy'] } })).rejects.toMatchObject({
      data: { missing: ['crises'] },
    })
    await expect(
      addFamilyMember(db, { familyId: family.id, member: child({ disability: DETAILS }, { formRevision: 0 }), actor }),
    ).rejects.toMatchObject({ statusCode: 409, data: { reason: 'form_changed' } })

    const member = await addFamilyMember(db, {
      familyId: family.id,
      member: child(
        {
          disability: { ...DETAILS, conditions: ['epilepsy', 'rare'] },
          info: { allergies: ['kiwi', `${OTHER}Fragole`] },
          // `crises` goes with the details; an id the form does not have goes.
          answers: { crises: 'Una al mese', size: 'M', nope: 'x' },
        },
        { formRevision: revision },
      ),
      actor,
    })
    expect(member.health).toEqual({
      hasDisability: true,
      disability: { ...DETAILS, conditions: ['epilepsy', 'rare'] },
      info: { allergies: ['kiwi', `${OTHER}Fragole`] },
      answers: { crises: 'Una al mese', size: 'M' },
    })

    const session = await makeSession(db)
    await db
      .insert(t.sessionFamilies)
      .values({ sessionId: session.id, familyId: family.id, kind: 'slot', status: 'confirmed' })
    const canteen = await canteenOf(db, session.id)
    expect(canteen.needs).toEqual([{ label: 'senza kiwi', people: ['Matteo Prova'] }])
    expect(canteen.notes).toEqual([{ name: 'Matteo Prova', text: 'Fragole' }])

    // An adult answers the adults' form only: none of the other's questions.
    const adult = await addFamilyMember(db, {
      familyId: family.id,
      member: memberSchema.parse({
        firstName: 'Anna',
        lastName: 'Prova',
        birthDate: '1980-04-01',
        gender: 'female',
        kind: 'adult',
        relationship: 'parent',
        ...ADULT_RELEASE_DATA,
        health: { hasDisability: false, disability: DETAILS, answers: { crises: 'no', size: 'S', job: 'Maestra' } },
      }),
      actor,
    })
    expect(adult.health).toEqual({ hasDisability: false, disability: null, info: null, answers: { job: 'Maestra' } })

    // A new required question: the card stays complete, the family is told.
    const more = structuredClone(form)
    question(more, 'size').required = true
    more[1]!.questions.push({ id: 'shoe', label: 'Numero di scarpe', type: 'number', required: true })
    await save(more, revision, 'youngWithCondition')
    const own = await ownFamilyMembers(db, family.id)
    const health = await adminFamilyHealth(db, family.id)
    expect(health.members.find(item => item.id === member.id)!.hiddenQuestions).toEqual([])
    expect(health.members.find(item => item.id === adult.id)!.hiddenQuestions).toEqual([])
    expect(formQuestions(health.forms.adults.sections).map(item => item.id)).toContain('job')
    const card = own.members.find(item => item.id === member.id)!
    expect(card).toMatchObject({ toComplete: false, questionsToAnswer: 1 })
    expect(own.members.find(item => item.id === adult.id)).toMatchObject({ questionsToAnswer: 0 })
    expect(own.forms.youngWithCondition.revision).toBe(revision + 1)
    expect(own.forms.youngWithoutCondition.revision).toBe(0)
    expect(JSON.stringify(own.forms)).not.toContain('canteen')
    const home = await familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id })
    expect(home.cardsToUpdate).toBe(1)
  })

  it('asks the gender of everyone, also without the consent and of the cards filled in before it', async () => {
    const { user, family } = await confirmedFamily()
    const actor = { userId: user.id, ip: null }
    const fields = {
      firstName: 'Anna',
      lastName: 'Prova',
      birthDate: '1980-04-01',
      kind: 'adult',
      relationship: 'parent',
      ...ADULT_RELEASE_DATA,
    }
    expect(memberSchema.safeParse(fields).error!.issues.map(issue => [issue.path[0], issue.message])).toEqual([
      ['gender', 'Scegli il genere'],
    ])
    expect(memberSchema.safeParse({ ...fields, gender: 'f' }).success).toBe(false)
    const member = await addFamilyMember(db, {
      familyId: family.id,
      member: memberSchema.parse({ ...fields, gender: 'other' }),
      actor,
    })
    expect(member).toMatchObject({ gender: 'other', health: null })
    const cardOf = async () => (await ownFamilyMembers(db, family.id)).members.find(item => item.id === member.id)!
    expect(await cardOf()).toMatchObject({ toComplete: false, questionsToAnswer: 0 })

    // A card filled in before: complete as it was, with a question to answer.
    await db.update(t.familyMembers).set({ gender: null }).where(eq(t.familyMembers.id, member.id))
    expect(await cardOf()).toMatchObject({ toComplete: false, questionsToAnswer: 1 })
    const home = async () => familyHome(db, { userId: user.id, firstName: 'Anna', familyId: family.id })
    const before = (await home()).cardsToUpdate
    await updateFamilyMember(db, {
      familyId: family.id,
      memberId: member.id,
      member: memberSchema.parse({ ...fields, gender: 'female', isReferent: true }),
      actor,
    })
    expect(await cardOf()).toMatchObject({ gender: 'female', questionsToAnswer: 0 })
    expect((await home()).cardsToUpdate).toBe(before - 1)
  })

  it('keeps the answers to a question taken out of the cards', async () => {
    const { family, actor } = await familyWithConsent()
    const member = await addFamilyMember(db, {
      familyId: family.id,
      member: child({ disability: { ...DETAILS, notes: 'Altro' } }),
      actor,
    })
    const form = sections('youngWithCondition')
    form[0]!.questions = form[0]!.questions.filter(item => item.id !== 'support')
    await save(form, 0, 'youngWithCondition')
    const { support: _, ...rest } = DETAILS
    const updated = await updateFamilyMember(db, {
      familyId: family.id,
      memberId: member.id,
      member: child({ disability: rest }),
      actor,
    })
    expect(updated.health!.disability).toEqual(DETAILS)
  })

  it('keeps the questions the canteen and the list read', async () => {
    for (const key of MEMBER_FORMS) {
      const form = sections(key)
      form.at(-1)!.questions = form.at(-1)!.questions.filter(item => item.id !== 'allergies')
      await expect(save(form, 0, key), key).rejects.toMatchObject({ statusCode: 400 })
    }
  })

  it('checks a card against the form of the group it goes to, and the canteen reads each form with its words', async () => {
    const { family, actor } = await familyWithConsent()
    const siblings = sections('youngWithoutCondition')
    question(siblings, 'allergies').options!.find(option => option.id === 'gluten')!.canteen = 'celiaco'
    siblings[0]!.questions.push({ id: 'school', label: 'Che scuola fa?', type: 'text', required: true })
    const { revision } = await save(siblings, 0, 'youngWithoutCondition')

    const member = await addFamilyMember(db, {
      familyId: family.id,
      member: child({ disability: DETAILS, info: { allergies: ['gluten'] } }, { formRevision: 0 }),
      actor,
    })
    const asSibling = (answers: object, formRevision = revision) =>
      updateFamilyMember(db, {
        familyId: family.id,
        memberId: member.id,
        member: memberSchema.parse({
          firstName: 'Matteo',
          lastName: 'Prova',
          birthDate: '2016-04-01',
          gender: 'male',
          kind: 'young',
          relationship: 'sibling',
          ...RELEASE_DATA,
          health: { hasDisability: false, disability: DETAILS, info: { allergies: ['gluten'] }, answers },
          formRevision,
        }),
        actor,
      })
    await expect(asSibling({})).rejects.toMatchObject({ statusCode: 400, data: { missing: ['school'] } })
    await expect(asSibling({ school: 'Media' }, 0)).rejects.toMatchObject({ statusCode: 409 })
    expect((await asSibling({ school: 'Media' })).health).toEqual({
      hasDisability: false,
      disability: null,
      info: { allergies: ['gluten'] },
      answers: { school: 'Media' },
    })

    await addFamilyMember(db, {
      familyId: family.id,
      member: child({ disability: DETAILS, info: { allergies: ['gluten'] } }, { firstName: 'Luca' }),
      actor,
    })
    const session = await makeSession(db)
    await db
      .insert(t.sessionFamilies)
      .values({ sessionId: session.id, familyId: family.id, kind: 'slot', status: 'confirmed' })
    expect((await canteenOf(db, session.id)).needs).toEqual([
      { label: 'celiaco', people: ['Matteo Prova'] },
      { label: 'senza glutine', people: ['Luca Prova'] },
    ])
  })

  it('starts each group from the one form saved before', async () => {
    const guest = FORMS.youngWithCondition.content
    const admin = await makeAdmin(db)
    const onlyGuests = {
      match: 'all' as const,
      rules: [{ question: '@withCondition', op: 'is' as const, values: ['true'] }],
    }
    const content: FormContent = {
      sections: [{ ...guest.sections[0]!, showIf: onlyGuests }, guest.sections[1]!],
      retired: [],
      texts: { kind: { label: 'È' } },
    }
    // As the migration 0039 leaves them.
    await db
      .insert(t.questionnaires)
      .values(MEMBER_FORMS.map(key => ({ key, content, revision: 4, updatedBy: admin.id })))
    const adults = await getForm(db, 'adults')
    expect(adults).toMatchObject({ revision: 4, updatedByName: 'Giulia Conte', content: { texts: {} } })
    expect(adults.content.sections.map(section => section.id)).toEqual(['info'])
    expect((await save(adults.content.sections, 4, 'adults')).revision).toBe(5)
    expect((await getForm(db, 'youngWithCondition')).content.sections).toEqual(guest.sections)
    expect((await getForm(db, 'youngWithCondition')).revision).toBe(4)
  })
})

describe('the question on photos', () => {
  it('has the options the release reads and no other, also in a form saved with more', async () => {
    const form = sections()
    const photos = question(form, 'photoUse')
    photos.options!.push({ id: 'newspapers', label: 'Giornali' })
    photos.other = true
    const { content, revision } = await save(form, 0)
    const saved = question(content.sections, 'photoUse')
    expect(saved.options!.map(option => option.id)).toEqual(['none', 'private', 'promotional'])
    expect(saved.other).toBeUndefined()

    // As it could be before: what was chosen still reads right.
    await db.update(t.questionnaires).set({ content: { sections: form, retired: [], texts: {}, fields: {} } })
    const read = question((await getForm(db, 'family')).content.sections, 'photoUse')
    expect(read.options!.map(option => option.id)).toEqual(['none', 'private', 'promotional'])
    expect(read.retiredOptions).toEqual([{ id: 'newspapers', label: 'Giornali' }])
    const again = await save((await getForm(db, 'family')).content.sections, revision)
    expect(question(again.content.sections, 'photoUse').retiredOptions).toEqual([
      { id: 'newspapers', label: 'Giornali' },
    ])
  })
})

describe('end-of-session questionnaire', () => {
  it('asks what the administration built and reads it in the year', async () => {
    const { user, family } = await makeFamily(db)
    const actor = { userId: user.id, ip: null }
    const session = await makeSession(db, { status: 'completed', startDate: '2027-06-07', endDate: '2027-06-11' })
    await db
      .insert(t.sessionFamilies)
      .values({ sessionId: session.id, familyId: family.id, kind: 'slot', status: 'confirmed' })
    const form = sections('feedback')
    form[0]!.questions.push({ id: 'food', label: 'La cucina', type: 'scale', scale: { min: 1, max: 5 } })
    form[1]!.questions.push(
      { id: 'again', label: 'Tornerete?', type: 'boolean', required: true },
      {
        id: 'whyNot',
        label: 'Perché no?',
        type: 'text',
        required: true,
        showIf: { match: 'all', rules: [{ question: 'again', op: 'is', values: ['false'] }] },
      },
    )
    await save(form, 0, 'feedback')
    const input = { familyId: family.id, sessionId: session.id, actor }
    expect((await familyFeedbackForm(db, input)).form.revision).toBe(1)
    const send = (answers: Record<string, string | number | boolean>) =>
      submitFeedback(db, { ...input, values: { votes: {}, answers } })
    await expect(send({ food: 4 })).rejects.toMatchObject({ statusCode: 400 })
    await expect(send({ food: 4, again: false })).rejects.toMatchObject({ statusCode: 400 })
    await send({ food: 4, staff: 5, again: false, whyNot: 'Troppo caldo' })

    const year = await feedbackYear(db, 2027)
    expect(year.items).toEqual([
      { label: 'Staff', kind: 'other' },
      { label: 'La cucina', kind: 'other' },
    ])
    expect(year.votes).toEqual([
      [1, 0, 5],
      [1, 1, 4],
    ])
    const text = (id: string) => year.comments.items.find(c => year.comments.questions[c.question] === id)?.text
    expect(text('Tornerete?')).toBe('No')
    expect(text('Perché no?')).toBe('Troppo caldo')
  })
})
