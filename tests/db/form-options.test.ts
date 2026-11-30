// The options of a form keep what they mean: an answer holds the id, so no option takes the name of another, and the
// migration 0042 puts back the ones of «Esigenze per l’alloggio» whose labels had been exchanged.
import { readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { getForm, saveForm } from '../../server/domain/questionnaires'
import { FORMS } from '../../shared/content/forms'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import type { FormKey, FormOption, FormSection } from '../../shared/types/forms'
import { formQuestions, optionOf } from '../../shared/utils/forms'
import { accommodationNeeds } from '../../shared/utils/lodgings'
import { makeAdmin, t, useTestDb } from './helpers'

const db = useTestDb()

const KITCHEN = 'Cucina'
const BATHROOM = 'Bagno senza barriere architettoniche'
const MICROWAVE = 'Microonde'

const sections = (key: FormKey = 'family'): FormSection[] => structuredClone(FORMS[key].content.sections)
const optionsOf = (form: FormSection[], id: string) => formQuestions(form).find(item => item.id === id)!.options!
const labelled = (options: FormOption[], id: string, label: string) => {
  options.find(option => option.id === id)!.label = label
}

async function save(form: FormSection[], revision: number, key: FormKey = 'family') {
  const admin = await makeAdmin(db)
  const values = formSaveSchema.parse({ key, revision, sections: form, texts: {} })
  return saveForm(db, { values, actor: { userId: admin.id, ip: null } })
}

describe('the names of the options', () => {
  it('can change, and the options can move', async () => {
    const form = sections()
    const needs = optionsOf(form, 'accommodationNeeds')
    labelled(needs, BATHROOM, 'Bagno accessibile')
    needs.reverse()
    const saved = await save(form, 0)
    expect(optionsOf(saved.content.sections, 'accommodationNeeds').map(option => option.id)).toEqual([
      MICROWAVE,
      BATHROOM,
      KITCHEN,
    ])
    // Back to the name it had, which no other has.
    const again = structuredClone(saved.content.sections)
    labelled(optionsOf(again, 'accommodationNeeds'), BATHROOM, BATHROOM)
    expect((await save(again, 1)).revision).toBe(2)
  })

  it('are never exchanged', async () => {
    const form = sections()
    const needs = optionsOf(form, 'accommodationNeeds')
    labelled(needs, KITCHEN, BATHROOM)
    labelled(needs, BATHROOM, MICROWAVE)
    labelled(needs, MICROWAVE, KITCHEN)
    await expect(save(form, 0)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/«Esigenze per l’alloggio».*«Bagno senza barriere architettoniche».*Sposta su/),
    })

    // Nor does a new option take the name one leaves: its answers would read as the new one's.
    const written = sections()
    const [, , third] = optionsOf(written, 'accommodationNeeds')
    optionsOf(written, 'accommodationNeeds').push({ id: 'own', label: third!.label })
    third!.label = 'Forno'
    await expect(save(written, 0)).rejects.toMatchObject({ statusCode: 400 })

    // Nor those of a question the code does not read.
    const other = sections()
    const [first, second] = optionsOf(other, 'howDidYouHear')
    ;[first!.label, second!.label] = [second!.label, ` ${first!.label.toUpperCase()}`]
    await expect(save(other, 0)).rejects.toMatchObject({ statusCode: 400 })
    expect((await getForm(db, 'family')).revision).toBe(0)
  })

  it('are never, in the questions the code reads, the one it gives to another option, not even a step at a time', async () => {
    const form = sections()
    labelled(optionsOf(form, 'accommodationNeeds'), KITCHEN, 'Angolo cottura')
    const { content } = await save(form, 0)
    const next = structuredClone(content.sections)
    labelled(optionsOf(next, 'accommodationNeeds'), MICROWAVE, KITCHEN)
    await expect(save(next, 1)).rejects.toMatchObject({ statusCode: 400 })

    const cards = sections('youngWithCondition')
    const allergies = optionsOf(cards, 'allergies')
    labelled(allergies, 'gluten', allergies.find(option => option.id === 'eggs')!.label)
    labelled(allergies, 'eggs', 'Uovo')
    await expect(save(cards, 0, 'youngWithCondition')).rejects.toMatchObject({ statusCode: 400 })
  })

  it('can be the one of an option that goes: a new one takes it, or another, put together with it', async () => {
    const form = sections()
    const heard = optionsOf(form, 'howDidYouHear')
    const gone = heard.shift()!
    heard.push({ id: 'new-option', label: gone.label })
    const saved = await save(form, 0)
    expect(optionsOf(saved.content.sections, 'howDidYouHear').at(-1)).toEqual({ id: 'new-option', label: gone.label })

    const together = structuredClone(saved.content.sections)
    const [first, second] = optionsOf(together, 'howDidYouHear')
    optionsOf(together, 'howDidYouHear').splice(1, 1)
    labelled(optionsOf(together, 'howDidYouHear'), first!.id, second!.label)
    expect((await save(together, 1)).revision).toBe(2)

    // Nor does an option of the code that is no longer in the form keep its name.
    const cards = sections('youngWithCondition')
    const allergies = optionsOf(cards, 'allergies')
    allergies.splice(
      allergies.findIndex(option => option.id === 'eggs'),
      1,
      { id: 'own-eggs', label: 'Uovo' },
    )
    const without = await save(cards, 0, 'youngWithCondition')
    const back = structuredClone(without.content.sections)
    labelled(optionsOf(back, 'allergies'), 'own-eggs', 'Uova')
    expect((await save(back, 1, 'youngWithCondition')).revision).toBe(2)
  })

  it('are put right, when they were exchanged before, with the ones the code gives', async () => {
    const form = sections()
    const needs = optionsOf(form, 'accommodationNeeds')
    labelled(needs, KITCHEN, MICROWAVE)
    labelled(needs, MICROWAVE, KITCHEN)
    await db
      .insert(t.questionnaires)
      .values({ key: 'family', content: { sections: form, retired: [], texts: {}, fields: {} }, revision: 1 })
    expect((await save(sections(), 1)).revision).toBe(2)
  })
})

describe('migration 0042', () => {
  const migration = readFileSync('server/db/migrations/0042_lodging_need_labels.sql', 'utf8')
  const migrate = () => db.execute(sql.raw(migration))
  const stored = async () => (await db.select().from(t.questionnaires).where(eq(t.questionnaires.key, 'family')))[0]!

  /** As it was in production on 30/11/2026: «Altro» too, and a help of the administration. */
  function exchanged() {
    const form = sections()
    const question = formQuestions(form).find(item => item.id === 'accommodationNeeds')!
    Object.assign(question, {
      help: 'Potete selezionare anche più risposte.',
      other: true,
      options: [
        { id: KITCHEN, label: BATHROOM },
        { id: BATHROOM, label: MICROWAVE },
        { id: MICROWAVE, label: KITCHEN, description: 'Con i fornelli' },
      ],
    })
    return form
  }

  it('gives each option the id of its name, in the same order, and nothing else changes', async () => {
    const before = exchanged()
    await db.insert(t.questionnaires).values({
      key: 'family',
      content: { sections: before, retired: [], texts: {}, fields: {} },
      revision: 14,
    })
    await migrate()

    const row = await stored()
    expect(row.revision).toBe(15)
    const expected = exchanged()
    optionsOf(expected, 'accommodationNeeds').splice(0, 3, optionOf(BATHROOM), optionOf(MICROWAVE), {
      ...optionOf(KITCHEN),
      description: 'Con i fornelli',
    })
    expect(row.content).toEqual({ sections: expected, retired: [], texts: {}, fields: {} })

    // Who ticks the bathroom, as the family reads it, is read by the lodgings as asking for it.
    const chosen = optionsOf(row.content.sections, 'accommodationNeeds').find(option => option.label === BATHROOM)!
    expect(accommodationNeeds([chosen.id])).toEqual(['accessible_bathroom'])

    const audit = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'family_form.update'))
    expect(audit).toHaveLength(1)
    expect(audit[0]!.data).toMatchObject({ key: 'family', revision: 15, changed: ['accommodationNeeds'] })
    expect(audit[0]!.data!.previous).toEqual(before)

    // Once only.
    await migrate()
    expect((await stored()).revision).toBe(15)
    expect(await db.$count(t.auditLog)).toBe(1)
  })

  it('leaves a form that has them right, or other labels, as it is', async () => {
    const form = sections()
    labelled(optionsOf(form, 'accommodationNeeds'), BATHROOM, 'Bagno accessibile')
    const content = { sections: form, retired: [], texts: {}, fields: {} }
    await db.insert(t.questionnaires).values({ key: 'family', content, revision: 3 })
    await migrate()
    expect(await stored()).toMatchObject({ revision: 3, content })
    expect(await db.$count(t.auditLog)).toBe(0)
  })
})
