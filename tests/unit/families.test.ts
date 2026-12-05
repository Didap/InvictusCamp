import { describe, expect, it } from 'vitest'
import { registerFamilySchema, registerStaffSchema } from '#shared/schemas/auth'
import { DISABILITY_CHOICES, joinMemberAnswers, splitMemberAnswers } from '#shared/content/member-form'
import { FORMS, memberContext } from '#shared/content/forms'
import {
  adminFamilyListQuerySchema,
  compositionGroupOf,
  guestsMin,
  memberSchema,
  memberSchemaFor,
} from '#shared/schemas/families'
import type { FormAnswers } from '#shared/types/forms'
import { fitAnswers, formProblems, formQuestions, visibleSections } from '#shared/utils/forms'
import {
  cardSigner,
  familyNameOf,
  guestAgeStatus,
  isCardToComplete,
  isCardToFill,
  surnameOf,
} from '#shared/utils/format'

/** The names of the fields a parse refuses, as the form shows them. */
function refused(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map(issue => issue.path.join('.'))
}

describe('family registration', () => {
  const valid = {
    familyName: 'Famiglia Rossi',
    firstName: 'Anna',
    lastName: 'Rossi',
    birthDate: '1985-03-02',
    email: 'anna@example.com',
    phone: '+39 333 1234567',
    password: 'una-password-lunga',
    privacy: true,
  }

  it('needs the phone', () => {
    expect(registerFamilySchema.safeParse(valid).success).toBe(true)
    expect(refused(registerFamilySchema.safeParse({ ...valid, phone: '  ' }))).toEqual(['phone'])
    expect(refused(registerFamilySchema.safeParse({ ...valid, phone: undefined }))).toEqual(['phone'])
  })

  it('needs the birth date of the referent', () => {
    expect(refused(registerFamilySchema.safeParse({ ...valid, birthDate: '' }))).toEqual(['birthDate'])
    expect(refused(registerFamilySchema.safeParse({ ...valid, birthDate: '2999-01-01' }))).toEqual(['birthDate'])
    // The referent is an adult.
    expect(refused(registerFamilySchema.safeParse({ ...valid, birthDate: '2015-04-12' }))).toEqual(['birthDate'])
  })

  it('needs a young person with a condition at the first confirmation only', () => {
    expect(guestsMin('draft')).toBe(1)
    // Once confirmed, a withdrawn consent can leave none: the family still edits its data.
    expect(guestsMin('submitted')).toBe(0)
  })
})

describe('staff registration', () => {
  const valid = {
    firstName: 'Luca',
    lastName: 'Neri',
    email: 'luca@example.com',
    phone: '333 1234567',
    password: 'password',
    privacy: true,
  }

  it('applies for the staff unless the v-team link says otherwise', () => {
    expect(registerStaffSchema.parse(valid).team).toBe('staff')
    expect(registerStaffSchema.parse({ ...valid, team: 'volunteer' }).team).toBe('volunteer')
    expect(registerStaffSchema.safeParse({ ...valid, team: 'boss' }).success).toBe(false)
  })

  it('needs the phone and a password of 8 characters, and reads the tick of the multipart form', () => {
    expect(registerStaffSchema.safeParse({ ...valid, phone: '' }).success).toBe(false)
    expect(registerStaffSchema.safeParse({ ...valid, password: 'corta12' }).success).toBe(false)
    expect(registerStaffSchema.parse({ ...valid, privacy: 'true' }).privacy).toBe(true)
    expect(registerStaffSchema.safeParse({ ...valid, privacy: 'false' }).success).toBe(false)
  })
})

describe('family member', () => {
  const adult = {
    firstName: 'Anna',
    lastName: 'Rossi',
    relationship: 'parent',
    kind: 'adult',
    birthDate: '1985-03-02',
    gender: 'female',
    birthPlace: 'Taranto',
    fiscalCode: 'RSSMRA85T10A562S',
    email: 'anna@example.com',
    phone: '333 1234567',
  }
  const young = { ...adult, firstName: 'Luca', relationship: 'sibling', kind: 'young', birthDate: '2015-04-12' }
  const details = Object.fromEntries(DISABILITY_CHOICES.map(field => [field.key, [field.options[0].value]]))
  /** What isCardToComplete reads besides the person, as a card of a minor has it. */
  const releaseData = {
    filledAt: '2026-12-01T10:00:00.000Z',
    userId: null,
    birthPlace: 'Taranto',
    fiscalCode: 'RSSMRA85T10A562S',
    email: null,
    phone: null,
    underGuardianship: false,
  } as { userId: string | null; email: string | null; phone: string | null; fiscalCode: string | null } & Record<
    string,
    unknown
  >

  it('needs the birth date of everyone', () => {
    expect(memberSchema.safeParse(adult).success).toBe(true)
    expect(refused(memberSchema.safeParse({ ...adult, birthDate: '' }))).toEqual(['birthDate'])
    expect(refused(memberSchema.safeParse({ ...young, birthDate: null }))).toEqual(['birthDate'])
    const health = { hasDisability: true, disability: details }
    expect(refused(memberSchema.safeParse({ ...young, birthDate: '', health }))).toEqual(['birthDate'])
  })

  it('asks the relationship of everyone but the young person with a condition', () => {
    const health = { hasDisability: true, disability: details }
    expect(memberSchema.safeParse({ ...young, relationship: null, health }).success).toBe(true)
    expect(refused(memberSchema.safeParse({ ...adult, relationship: null }))).toEqual(['relationship'])
    // Without `health` (no consent) the server knows whether the card is the young person's.
    expect(memberSchema.safeParse({ ...young, relationship: null }).success).toBe(true)
  })

  it('counts a card without the relationship it needs as still to complete', () => {
    const card = {
      ...releaseData,
      firstName: 'Luca',
      kind: 'young',
      birthDate: '2015-04-12',
      relationship: null,
    } as const
    expect(isCardToComplete({ ...card, hasDisability: true })).toBe(false)
    // After the consent is withdrawn the young person is like the others: the relationship is missing.
    expect(isCardToComplete({ ...card, hasDisability: false })).toBe(true)
  })

  it('tells who signs the release of each card', () => {
    const today = '2026-12-02'
    const card = { holder: false, birthDate: '1985-03-02', hasDisability: false, underGuardianship: false }
    expect(cardSigner({ ...card, holder: true }, today)).toBe('holder')
    expect(cardSigner(card, today)).toBe('self')
    expect(cardSigner({ ...card, birthDate: '2008-12-03' }, today)).toBe('guardian')
    expect(cardSigner({ ...card, birthDate: '2008-12-02' }, today)).toBe('self')
    // An adult young person with a condition: the holder signs only as their guardian.
    const guest = { ...card, birthDate: '2006-01-01', hasDisability: true }
    expect(cardSigner(guest, today)).toBe('self')
    expect(cardSigner({ ...guest, underGuardianship: true }, today)).toBe('guardian')
    expect(cardSigner({ ...card, underGuardianship: true }, today)).toBe('self')
  })

  it('asks birthplace and codice fiscale of everyone, email and phone of who signs alone', () => {
    const { email: _, phone: __, ...withoutContacts } = adult
    const form = memberSchemaFor(false)
    expect(refused(form.safeParse(withoutContacts))).toEqual(['email', 'phone'])
    expect(form.safeParse({ ...adult, email: 'anna@' }).error!.issues[0]!.message).toBe('Indirizzo email non valido')
    // The holder's card asks neither; the API leaves them to the domain, which knows whose card it is.
    expect(memberSchemaFor(true).safeParse(withoutContacts).success).toBe(true)
    expect(memberSchema.safeParse(withoutContacts).success).toBe(true)
    // Hidden, as for a minor, what the fields hold never blocks a save.
    expect(form.safeParse({ ...young, email: 'non è un’email', phone: 'x' }).success).toBe(true)
    expect(refused(memberSchema.safeParse({ ...adult, birthPlace: ' ', fiscalCode: 'RSSMRA85T10A562X' }))).toEqual([
      'birthPlace',
      'fiscalCode',
    ])
    const card = { ...releaseData, firstName: 'Anna', kind: 'adult', birthDate: '1985-03-02', relationship: 'parent' }
    expect(isCardToComplete({ ...card, hasDisability: false })).toBe(true)
    expect(isCardToComplete({ ...card, hasDisability: false, userId: 'u1' })).toBe(false)
    expect(isCardToComplete({ ...card, hasDisability: false, email: 'a@b.it', phone: '1' })).toBe(false)
    expect(isCardToComplete({ ...card, hasDisability: false, userId: 'u1', fiscalCode: null })).toBe(true)
  })

  it('asks to fill in a card with questions to answer, the account holder’s too, and to edit it only when complete', () => {
    expect(isCardToFill({ toComplete: true, questionsToAnswer: 0 })).toBe(true)
    expect(isCardToFill({ toComplete: false, questionsToAnswer: 1 })).toBe(true)
    expect(isCardToFill({ toComplete: false, questionsToAnswer: 0 })).toBe(false)
  })

  it('fits the camp when one young person with a condition is 5 to 21', () => {
    const card = (birthDate: string | null, hasDisability = true) =>
      ({ kind: 'young', birthDate, hasDisability }) as const
    const today = '2026-11-13'
    expect(guestAgeStatus([card('2000-01-01')], today)).toBe('out')
    expect(guestAgeStatus([card('2000-01-01'), card('2016-03-01')], today)).toBe('in')
    expect(guestAgeStatus([card('2000-01-01'), card('2016-03-01', false)], today)).toBe('out')
    expect(guestAgeStatus([card(null)], today)).toBe('unknown')
    expect(guestAgeStatus([], today)).toBe('unknown')
  })

  it('writes the family as «Famiglia …» once', () => {
    expect(familyNameOf(' Rossi ')).toBe('Famiglia Rossi')
    expect(familyNameOf('Famiglia')).toBe('Famiglia')
    expect(familyNameOf('famiglia Rossi')).toBe('famiglia Rossi')
    expect(surnameOf('Famiglia De Luca')).toBe('De Luca')
  })

  it('refuses what is not a member, without throwing', () => {
    expect(memberSchema.safeParse(null).success).toBe(false)
    expect(memberSchema.safeParse(undefined).success).toBe(false)
  })

  it('shows the missing birth date with the other missing fields', () => {
    expect(refused(memberSchema.safeParse({ ...adult, birthDate: null, relationship: undefined }))).toEqual([
      'birthDate',
      'relationship',
    ])
  })

  it('needs every health detail of a person with a condition, none without', () => {
    expect(problems({ hasDisability: false }, {})).toEqual([])
    expect(problems({ hasDisability: true }, details)).toEqual([])
    const { care: _, ...partial } = { ...details, mobility: [] }
    expect(problems({ hasDisability: true }, partial)).toEqual(['mobility', 'care'])
    expect(problems({ hasDisability: true }, {})).toHaveLength(DISABILITY_CHOICES.length)
    // A choice that is not there does not count: the question is still to answer.
    expect(problems({ hasDisability: true }, { ...details, conditions: ['nessuna-di-queste'] })).toEqual(['conditions'])
  })

  it('keeps «none» alone and the condition to young people', () => {
    expect(problems({ hasDisability: true }, { ...details, care: ['none', 'daily_meds'] })).toEqual(['care'])
    expect(refused(memberSchema.safeParse({ ...adult, health: { hasDisability: true, disability: details } }))).toEqual(
      ['kind'],
    )
  })

  it('stores the answers in their columns and reads them back', () => {
    const answers = { ...details, allergies: ['gluten'], diet: 'vegan', infoNotes: 'Porta il pane', shirt: 'M' }
    const columns = splitMemberAnswers(answers)
    expect(columns).toEqual({
      disability: details,
      info: { allergies: ['gluten'], diet: 'vegan', notes: 'Porta il pane' },
      answers: { shirt: 'M' },
    })
    expect(joinMemberAnswers(columns)).toEqual(answers)
    expect(splitMemberAnswers({})).toEqual({ disability: null, info: null, answers: {} })
  })
})

/** The questions of a young person's card with something wrong, for these answers. */
function problems(member: { hasDisability: boolean }, answers: FormAnswers): string[] {
  const { content } = FORMS[compositionGroupOf({ kind: 'young', ...member })]
  const questions = formQuestions(visibleSections(content.sections, answers, memberContext({})))
  return formProblems(fitAnswers(answers, questions), questions).map(problem => problem.question.id)
}
