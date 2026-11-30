// The personal sheet of staff and v-team (/staff/scheda): the codice fiscale, the personal data as the form of the team
// asks it, the consent to the health answers, and where the answers are stored.
import { describe, expect, it } from 'vitest'
import { FORMS, changedFields, fieldMode, formSources, reservedIds, sheetContext } from '#shared/content/forms'
import { joinHealthAnswers, joinSheetAnswers, splitHealthAnswers, splitSheetAnswers } from '#shared/content/staff-form'
import { isFiscalCode, zFiscalCode } from '#shared/schemas/common'
import {
  needsHealthConsent,
  sheetFieldsMissing,
  sheetMissingText,
  sheetModes,
  staffSheetSchema,
  type SheetModes,
} from '#shared/schemas/staff'
import { formatTown } from '#shared/utils/format'
import { OTHER, formQuestions } from '#shared/utils/forms'

const SHEET = {
  birthDate: '1985-12-10',
  birthPlace: 'Roma',
  fiscalCode: 'RSSMRA85T10A562S',
  address: 'Via dei Mille 4',
  city: 'Maruggio',
  postalCode: '74020',
  province: 'ta',
  region: 'Puglia',
}
const USUAL = sheetModes('staff', { fields: {} })
const stored = { ...SHEET, region: 'Puglia' as const, province: null }
const paths = (modes: SheetModes, sheet: object) =>
  [
    ...new Set(
      staffSheetSchema(modes)
        .safeParse(sheet)
        .error?.issues.map(issue => issue.path[0]),
    ),
  ].sort()

describe('codice fiscale', () => {
  it('checks the last letter against the other fifteen, omocodia included', () => {
    expect(isFiscalCode('RSSMRA85T10A562S')).toBe(true)
    expect(isFiscalCode('RSSMRA85T10A56NH')).toBe(true)
    expect(isFiscalCode('RSSMRA85T10A562T')).toBe(false)
    expect(isFiscalCode('RSSMRA85Z10A562S')).toBe(false)
    expect(isFiscalCode('RSSMRA85T10A562')).toBe(false)
  })

  it('takes it typed with spaces and in lower case, and says what is wrong', () => {
    expect(zFiscalCode.parse(' rssmra 85t10 a562s ')).toBe('RSSMRA85T10A562S')
    expect(zFiscalCode.safeParse('').error?.issues[0]?.message).toBe('Campo obbligatorio')
    expect(zFiscalCode.safeParse('RSSMRA85T10A562T').error?.issues[0]?.message).toMatch(/non valido/)
  })
})

describe('personal data of a sheet', () => {
  it('needs every field but the province, as usual', () => {
    expect(USUAL).toEqual({
      birthDate: 'required',
      birthPlace: 'required',
      fiscalCode: 'required',
      residence: 'required',
    })
    expect(staffSheetSchema(USUAL).parse(SHEET)).toMatchObject({ province: 'TA', fiscalCode: 'RSSMRA85T10A562S' })
    expect(paths(USUAL, { ...SHEET, province: '' })).toEqual([])
    expect(paths(USUAL, { ...SHEET, birthPlace: ' ', postalCode: '', region: undefined })).toEqual([
      'birthPlace',
      'postalCode',
      'region',
    ])
    expect(sheetFieldsMissing(stored, USUAL)).toEqual([])
    expect(sheetFieldsMissing({ ...stored, fiscalCode: null, city: null }, USUAL)).toEqual(['fiscalCode', 'city'])
    expect(formatTown(stored)).toBe('74020 Maruggio')
    expect(formatTown({ ...stored, province: 'TA' })).toBe('74020 Maruggio (TA)')
  })

  it('asks each as the administration chose for the team', () => {
    const modes = sheetModes('volunteer', {
      fields: { birthDate: 'optional', birthPlace: 'optional', fiscalCode: 'off', residence: 'optional' },
    })
    const empty = { birthDate: '', birthPlace: ' ', fiscalCode: 'x', address: '', city: '', postalCode: '', region: '' }
    const parsed = staffSheetSchema(modes).parse(empty)
    // Not asked: not there. Optional: null when empty, still checked when not.
    expect(parsed).toEqual({
      birthDate: null,
      birthPlace: null,
      address: null,
      city: null,
      postalCode: null,
      region: null,
    })
    expect(paths(modes, { ...empty, birthDate: '2999-01-01', postalCode: '74', region: 'Marte' })).toEqual([
      'birthDate',
      'postalCode',
      'region',
    ])
    const none = sheetModes('staff', {
      fields: { birthDate: 'off', birthPlace: 'off', fiscalCode: 'off', residence: 'off' },
    })
    expect(staffSheetSchema(none).parse(SHEET)).toEqual({})
    expect(sheetFieldsMissing({ ...stored, birthDate: null, city: null }, none)).toEqual([])
    // Only what differs from usual is stored, and only of the fields there is a choice about.
    expect(changedFields('staff', { birthDate: 'required', fiscalCode: 'off', city: 'off', nope: 'off' })).toEqual({
      fiscalCode: 'off',
    })
    expect(fieldMode('staff', { fiscalCode: 'off' }, 'fiscalCode')).toBe('off')
    expect(fieldMode('family', undefined, 'name')).toBe('required')
  })

  it('says what is missing, in few words', () => {
    expect(sheetMissingText(['Codice fiscale'])).toBe('Ci manca: Codice fiscale.')
    expect(sheetMissingText(['A', 'B', 'C'])).toBe('Ci mancano: A, B e C.')
    expect(sheetMissingText(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('Ci mancano: A, B, C, D e altre 2 domande.')
  })
})

describe('the form of a sheet', () => {
  it('is one for each team, the health section last and in both', () => {
    const ids = (key: 'staff' | 'volunteer') => formQuestions(FORMS[key].content.sections).map(({ id }) => id)
    expect(ids('staff')).toEqual(['shirtSize', 'contractType', 'allergies', 'diet', 'nonFoodAllergies', 'otherInfo'])
    expect(ids('volunteer')).toEqual(ids('staff').filter(id => id !== 'contractType'))
    for (const key of ['staff', 'volunteer'] as const) {
      expect([...reservedIds(key, FORMS[key].content.sections)]).toEqual([
        'allergies',
        'diet',
        'nonFoodAllergies',
        'otherInfo',
      ])
      expect(FORMS[key].content.sections.at(-1)!.questions.some(question => question.required)).toBe(false)
    }
    const person = { birthDate: '1990-01-01', region: 'Puglia' }
    expect(sheetContext('staff', {}, person)).toMatchObject({ '@region': 'Puglia', '@age': expect.any(Number) })
    expect(sheetContext('staff', {}, { birthDate: '', region: null })).toEqual({})
    // What is not asked cannot be read.
    expect(sheetContext('staff', { birthDate: 'off', residence: 'optional' }, person)).toEqual({ '@region': 'Puglia' })
    expect(formSources('staff', { birthDate: 'off' }).map(({ id }) => id)).toEqual(['@region'])
    expect(formSources('staff', undefined)).toHaveLength(2)
    expect(formSources('adults', undefined).map(({ id }) => id)).toContain('@age')
  })

  it('stores each answer where the app reads it, and reads it back', () => {
    const sheet = { shirtSize: 'L', contractType: 'occasional', q1: ['a'], q2: true }
    expect(splitSheetAnswers(sheet)).toEqual({
      shirtSize: 'L',
      contractType: 'occasional',
      formAnswers: { q1: ['a'], q2: true },
    })
    expect(joinSheetAnswers(splitSheetAnswers(sheet))).toEqual(sheet)
    expect(splitSheetAnswers({})).toEqual({ shirtSize: null, contractType: null, formAnswers: {} })

    const health = {
      allergies: ['gluten', `${OTHER}Fragole`],
      diet: `${OTHER}Crudista`,
      nonFoodAllergies: ['cat_hair', `${OTHER}Penicillina`],
      otherInfo: 'Daltonismo',
      h1: 'Asma',
    }
    expect(splitHealthAnswers(health)).toEqual({
      usefulInfo: { allergies: ['gluten'], diet: `${OTHER}Crudista`, notes: 'Fragole' },
      nonFoodAllergies: { allergies: ['cat_hair'], other: 'Penicillina' },
      otherInfo: 'Daltonismo',
      healthAnswers: { h1: 'Asma' },
    })
    expect(joinHealthAnswers(splitHealthAnswers(health))).toEqual(health)
    expect(splitHealthAnswers({})).toEqual({
      usefulInfo: null,
      nonFoodAllergies: null,
      otherInfo: null,
      healthAnswers: {},
    })
    expect(joinHealthAnswers(splitHealthAnswers({ allergies: [`${OTHER}Kiwi`] }))).toEqual({
      allergies: [`${OTHER}Kiwi`],
    })
  })

  it('asks the consent for health answers new or changed, never for the same ones again', () => {
    const answers = { allergies: ['gluten'], otherInfo: 'Daltonismo' }
    expect(needsHealthConsent({}, {})).toBe(false)
    expect(needsHealthConsent(answers, {})).toBe(true)
    expect(needsHealthConsent({ otherInfo: 'Daltonismo', allergies: ['gluten'] }, answers)).toBe(false)
    expect(needsHealthConsent({ ...answers, allergies: ['gluten', 'milk'] }, answers)).toBe(true)
    expect(needsHealthConsent({ allergies: ['gluten'] }, answers)).toBe(true)
    // Clearing everything needs no consent: it withdraws it.
    expect(needsHealthConsent({}, answers)).toBe(false)
  })
})
