// The filters of /admin/famiglie by an answer of the card of the young people with a condition («Risposta della scheda»,
// docs/spec.md 5) and by where the families live («Diurne o residenziali»), against a real database: the export holds
// the same families, and the filters on health data are the ones the handlers audit.
import { describe, expect, it } from 'vitest'
import { familiesForExport, listFamilies } from '../../server/domain/families'
import { familyListName } from '../../server/domain/list-export'
import { getForm, saveForm } from '../../server/domain/questionnaires'
import { adminFamilyListQuerySchema, familyHealthFilter } from '../../shared/schemas/families'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import type { FormQuestion } from '../../shared/types/forms'
import { copyOf } from '../../shared/utils/plain'
import { makeAdmin, makeFamily, t, useTestDb } from './helpers'

const db = useTestDb()

/** The level of support of autism, asked only of who has it, as the administration builds it in «Moduli». */
const LEVEL: FormQuestion = {
  id: 'autismLevel',
  label: 'Livello di supporto',
  type: 'select',
  options: ['1', '2', '3'].map(level => ({ id: level, label: `Livello ${level}` })),
  showIf: { match: 'all', rules: [{ question: 'conditions', op: 'is', values: ['autism'] }] },
}

async function askLevel() {
  const admin = await makeAdmin(db)
  const key = 'youngWithCondition'
  const form = await getForm(db, key)
  const sections = copyOf(form.content.sections)
  sections[0]!.questions.push(LEVEL)
  const values = formSaveSchema.parse({ key, revision: form.revision, sections, texts: {}, fields: {} })
  await saveForm(db, { values, actor: { userId: admin.id, ip: null } })
}

/** A family with a card for each young person: the condition, the level answered, whether the card is filled in. */
async function familyOf(name: string, ...guests: { condition: string; level?: string; filled?: boolean }[]) {
  const { family } = await makeFamily(db, { name })
  for (const { condition, level, filled = true } of guests) {
    await db.insert(t.familyMembers).values({
      familyId: family.id,
      firstName: 'Matteo',
      kind: 'young',
      hasDisability: true,
      disability: filled ? { conditions: [condition] } : null,
      formAnswers: level ? { autismLevel: level } : {},
      filledAt: filled ? new Date() : null,
    })
  }
}

const query = (values: Record<string, string>) => adminFamilyListQuerySchema.parse(values)
/** The names in the list, checked to be those of the export too. */
async function names(values: Record<string, string>) {
  const listed = (await listFamilies(db, query(values))).items.map(item => item.name)
  expect((await familiesForExport(db, query(values))).map(row => row.name)).toEqual(listed)
  return listed
}

describe('«Risposta della scheda»', () => {
  it('finds the families by the level of support of autism', async () => {
    await askLevel()
    await familyOf('Bianchi', { condition: 'autism', level: '1' })
    await familyOf('Neri', { condition: 'autism', level: '3' }, { condition: 'autism', level: '1' })
    await familyOf('Rossi', { condition: 'autism' })
    await familyOf('Russo', { condition: 'motor' })
    await familyOf('Verdi', { condition: 'autism', filled: false })
    const level = (answer: string) => names({ question: 'autismLevel', answer })

    // Two young people in one family: it is there for each of their levels.
    expect(await level('is:1')).toEqual(['Bianchi', 'Neri'])
    expect(await level('is:2')).toEqual([])
    expect(await level('is:3')).toEqual(['Neri'])
    expect(await level('answered')).toEqual(['Bianchi', 'Neri'])
    // Not who is not asked (Russo), nor a card still to fill in (Verdi).
    expect(await level('empty')).toEqual(['Rossi'])
    expect(await names({ question: 'autismLevel', answer: 'is:1', q: 'neri' })).toEqual(['Neri'])
  })

  it('refuses a question or an answer the form does not have, and half a filter', async () => {
    const list = (question: string, answer: string) => listFamilies(db, query({ question, answer }))
    await expect(list('autismLevel', 'is:1')).rejects.toMatchObject({ statusCode: 400 })
    await expect(list('support', 'is:nothing')).rejects.toMatchObject({ statusCode: 400 })
    // «Tipologia» has a filter of its own.
    await expect(list('conditions', 'is:autism')).rejects.toMatchObject({ statusCode: 400 })
    expect(adminFamilyListQuerySchema.safeParse({ question: 'support' }).success).toBe(false)
    expect(adminFamilyListQuerySchema.safeParse({ answer: 'is:sleep' }).success).toBe(false)
  })

  it('is health data: audited, and never in the name of the export', () => {
    const byLevel = query({ question: 'autismLevel', answer: 'is:2', region: 'Puglia' })
    expect(familyHealthFilter(byLevel)).toEqual({ question: 'autismLevel', answer: 'is:2' })
    expect(familyHealthFilter(query({ condition: 'autism' }))).toEqual({ condition: 'autism' })
    expect(familyHealthFilter(query({ region: 'Puglia', stay: 'day' }))).toBeNull()
    expect(familyListName(byLevel)).toBe('Puglia · Famiglie selezionate')
  })
})

describe('«Diurne o residenziali»', () => {
  it('tells them apart by the town of the residence', async () => {
    const lives = (name: string, city: string | null, region: 'Puglia' | 'Lazio' = 'Puglia') =>
      makeFamily(db, { name, city, region, province: region === 'Puglia' ? 'TA' : 'RM' })
    await lives('Bianchi', 'Manduria')
    await lives('Neri', 'Taranto')
    await lives('Rossi', 'Roma', 'Lazio')
    await lives('Russo', 'Campomarino')
    await lives('Verdi', null)

    expect(await names({ stay: 'day' })).toEqual(['Bianchi'])
    expect(await names({ stay: 'residential' })).toEqual(['Neri', 'Rossi'])
    expect(await names({ stay: 'unknown' })).toEqual(['Russo', 'Verdi'])
    expect(familyListName(query({ stay: 'day', region: 'Puglia' }))).toBe('Puglia · Diurne')
  })
})
