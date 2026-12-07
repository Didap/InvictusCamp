// «Risposta della scheda» in the lists of staff and v-team (docs/spec.md 3.4) against a real database: the people whose
// sheet answers a question of their team's form so, Sì or No, an option or an answer without it, whether there is an
// answer at all (not answering is said only of who is asked the question). Each team with its own form, never by a
// health answer; the export holds the same people.
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { staffForExport } from '../../server/domain/list-export'
import { getForm, saveForm } from '../../server/domain/questionnaires'
import { staffList } from '../../server/domain/staff'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import {
  sheetAnswerChoices,
  sheetFilterQuestions,
  staffExportQuerySchema,
  staffListQuerySchema,
} from '../../shared/schemas/staff'
import type { FormQuestion, FormSection } from '../../shared/types/forms'
import type { StaffTeam } from '../../shared/utils/constants'
import { OTHER } from '../../shared/utils/forms'
import { copyOf } from '../../shared/utils/plain'
import { makeAdmin, makeStaff, t, useTestDb } from './helpers'

const db = useTestDb()

const HACCP: FormQuestion = { id: 'haccp', label: 'Hai l’attestato HACCP?', short: 'Attestato HACCP', type: 'boolean' }
const PLACE: FormQuestion = {
  id: 'place',
  label: 'Dove ti trovi meglio?',
  type: 'select',
  options: [
    { id: 'kitchen', label: 'In cucina' },
    { id: 'games', label: 'Nei giochi' },
  ],
}
const CERTIFICATES: FormQuestion = {
  id: 'certificates',
  label: 'Quali altri attestati hai?',
  type: 'multiselect',
  options: [
    { id: 'blsd', label: 'BLSD' },
    { id: 'firstAid', label: 'Primo soccorso' },
  ],
  other: true,
}
const NOTES: FormQuestion = { id: 'notes', label: 'Qualcosa da aggiungere?', type: 'textarea' }
const READ_ME: FormQuestion = { id: 'readMe', label: 'Leggi con attenzione', type: 'info' }

/** The administration changes the sheet of a team, as PUT /api/admin/forms/:key. */
async function editSheet(team: StaffTeam, edit: (sections: FormSection[]) => void) {
  const admin = await makeAdmin(db)
  const form = await getForm(db, team)
  const sections = copyOf(form.content.sections)
  edit(sections)
  const values = formSaveSchema.parse({ key: team, revision: form.revision, sections, texts: {}, fields: {} })
  return saveForm(db, { values, actor: { userId: admin.id, ip: null } })
}
const addQuestions = (team: StaffTeam, ...questions: FormQuestion[]) =>
  editSheet(team, ([collaboration]) => collaboration!.questions.push(...questions))

/** An approved person of a team with what the sheet stored. */
async function person(team: StaffTeam, values: Partial<typeof t.staffProfiles.$inferInsert> = {}) {
  const { user } = await makeStaff(db, 'approved')
  await db
    .update(t.staffProfiles)
    .set({ team, ...values })
    .where(eq(t.staffProfiles.userId, user.id))
  return user.id
}

/** Who the list of a team shows with the filter, as GET /api/admin/staff?team=&question=&answer= reads it. */
async function listed(team: StaffTeam, question: string, answer: string) {
  const query = staffListQuerySchema.parse({ team, question, answer })
  return (await staffList(db, query)).map(row => row.userId).sort()
}
const sorted = (...ids: string[]) => ids.sort()

describe('Risposta della scheda', () => {
  it('offers the questions with an answer outside the health data, and their answers', async () => {
    const { content } = await addQuestions('staff', HACCP, PLACE, CERTIFICATES, NOTES, READ_ME)
    expect(sheetFilterQuestions(content.sections).map(question => question.id)).toEqual([
      'shirtSize',
      'contractType',
      'haccp',
      'place',
      'certificates',
      'notes',
    ])
    const labels = (question: FormQuestion) => sheetAnswerChoices(question).map(choice => choice.label)
    expect(labels(HACCP)).toEqual(['Sì', 'No', 'Ha risposto', 'Non ha risposto'])
    expect(labels(CERTIFICATES)).toEqual([
      'BLSD',
      'Primo soccorso',
      'Altro',
      'Senza «BLSD»',
      'Senza «Primo soccorso»',
      'Senza «Altro»',
      'Ha risposto',
      'Non ha risposto',
    ])
    expect(labels(NOTES)).toEqual(['Ha risposto', 'Non ha risposto'])
    // The question and its answer travel together, in the list of a team.
    for (const query of [
      { team: 'staff', question: 'haccp' },
      { team: 'staff', answer: 'answered' },
    ]) {
      expect(staffListQuerySchema.safeParse(query).success).toBe(false)
    }
    expect(staffListQuerySchema.safeParse({ question: 'haccp', answer: 'answered' }).success).toBe(false)
  })

  it('filters by Sì or No, and by whether there is an answer', async () => {
    await addQuestions('staff', HACCP, NOTES)
    const yes = await person('staff', { formAnswers: { haccp: true, notes: 'Ci sono anche nel weekend' } })
    const no = await person('staff', { formAnswers: { haccp: false, notes: '' } })
    const none = await person('staff')
    expect(await listed('staff', 'haccp', 'is:true')).toEqual([yes])
    expect(await listed('staff', 'haccp', 'is:false')).toEqual([no])
    // A ticked «No» is an answer, an empty text is not.
    expect(await listed('staff', 'haccp', 'answered')).toEqual(sorted(yes, no))
    expect(await listed('staff', 'haccp', 'empty')).toEqual([none])
    expect(await listed('staff', 'notes', 'answered')).toEqual([yes])
    expect(await listed('staff', 'notes', 'empty')).toEqual(sorted(no, none))
    // Without the filter, everyone.
    expect(await staffList(db, { team: 'staff' })).toHaveLength(3)
  })

  it('filters by an option of a single or a multiple choice, «Altro» and the size in its own column too', async () => {
    await addQuestions('staff', PLACE, CERTIFICATES)
    const both = await person('staff', {
      shirtSize: 'M',
      formAnswers: { place: 'kitchen', certificates: ['blsd', 'firstAid'] },
    })
    const other = await person('staff', {
      shirtSize: 'L',
      formAnswers: { place: 'games', certificates: [`${OTHER}Sommelier`] },
    })
    const firstAid = await person('staff', { formAnswers: { place: 'kitchen', certificates: ['firstAid'] } })
    const none = await person('staff', { formAnswers: { certificates: [] } })
    expect(await listed('staff', 'place', 'is:kitchen')).toEqual(sorted(both, firstAid))
    expect(await listed('staff', 'place', 'empty')).toEqual([none])
    expect(await listed('staff', 'certificates', 'is:firstAid')).toEqual(sorted(both, firstAid))
    expect(await listed('staff', 'certificates', `is:${OTHER}`)).toEqual([other])
    expect(await listed('staff', 'certificates', 'answered')).toEqual(sorted(both, other, firstAid))
    // Without an option: who answered without it; who did not answer is «Non ha risposto».
    expect(await listed('staff', 'certificates', 'not:blsd')).toEqual(sorted(other, firstAid))
    expect(await listed('staff', 'certificates', `not:${OTHER}`)).toEqual(sorted(both, firstAid))
    expect(await listed('staff', 'certificates', 'empty')).toEqual([none])
    expect(await listed('staff', 'place', 'not:kitchen')).toEqual([other])
    expect(await listed('staff', 'shirtSize', 'is:M')).toEqual([both])
    // Sì and No have no «Senza».
    await addQuestions('staff', HACCP)
    await expect(listed('staff', 'haccp', 'not:true')).rejects.toMatchObject({ statusCode: 400 })
  })

  it('reads the answers as stored, as the person’s page shows them', async () => {
    await addQuestions('staff', PLACE)
    const kitchen = await person('staff', { formAnswers: { place: 'kitchen' } })
    await editSheet('staff', ([collaboration]) => {
      const place = collaboration!.questions.find(question => question.id === PLACE.id)!
      place.options = [
        ...place.options!.filter(option => option.id !== 'kitchen'),
        { id: 'garden', label: 'In giardino' },
      ]
    })
    // The option taken out is no longer one to choose, but who chose it has answered.
    await expect(listed('staff', 'place', 'is:kitchen')).rejects.toMatchObject({ statusCode: 400 })
    expect(await listed('staff', 'place', 'answered')).toEqual([kitchen])
    expect(await listed('staff', 'place', 'is:garden')).toEqual([])
  })

  it('filters a file question by whether the file is there, as any other kind', async () => {
    const UPLOAD: FormQuestion = {
      id: 'haccpFile',
      label: 'Carica qui l’attestato HACCP',
      type: 'file',
      document: 'certification',
      showIf: { match: 'all', rules: [{ question: HACCP.id, op: 'is', values: ['true'] }] },
    }
    await addQuestions('staff', HACCP, UPLOAD)
    const uploaded = await person('staff', { formAnswers: { haccp: true, haccpFile: randomUUID() } })
    const missing = await person('staff', { formAnswers: { haccp: true } })
    const no = await person('staff', { formAnswers: { haccp: false } })
    expect(sheetAnswerChoices(UPLOAD).map(choice => choice.label)).toEqual(['Ha risposto', 'Non ha risposto'])
    expect(await listed('staff', 'haccpFile', 'answered')).toEqual([uploaded])
    // Who said Sì and did not upload it: who said No is not asked for the file.
    expect(await listed('staff', 'haccpFile', 'empty')).toEqual([missing])
    expect(await listed('staff', 'haccp', 'is:false')).toEqual([no])
  })

  it('says «Non ha risposto» only of who is asked the question', async () => {
    const ADULTS: FormQuestion = {
      id: 'driving',
      label: 'Hai la patente?',
      type: 'boolean',
      showIf: { match: 'all', rules: [{ question: '@age', op: 'atLeast', values: ['18'] }] },
    }
    await addQuestions('staff', HACCP, ADULTS)
    const adult = await person('staff', { birthDate: '1990-03-01' })
    const young = await person('staff', { birthDate: '2010-03-01' })
    const inactive = await person('staff', { status: 'inactive' })
    // The sheet is filled in once approved: not by who applies, nor by who was turned down.
    await person('staff', { status: 'applied' })
    await person('staff', { status: 'rejected' })
    expect(await listed('staff', 'haccp', 'empty')).toEqual(sorted(adult, young, inactive))
    // A condition on the age, the personal data of the sheet: without a birth date it does not ask.
    expect(await listed('staff', 'driving', 'empty')).toEqual([adult])
  })

  it('keeps staff and v-team apart, each with the questions of its own form', async () => {
    await addQuestions('staff', HACCP)
    const staff = await person('staff', { formAnswers: { haccp: true } })
    const volunteer = await person('volunteer', { formAnswers: { haccp: true } })
    expect(await listed('staff', 'haccp', 'is:true')).toEqual([staff])
    // The sheet of the v-team does not ask it yet.
    await expect(listed('volunteer', 'haccp', 'is:true')).rejects.toMatchObject({ statusCode: 400 })
    await addQuestions('volunteer', HACCP)
    expect(await listed('volunteer', 'haccp', 'is:true')).toEqual([volunteer])
    expect(await listed('volunteer', 'haccp', 'empty')).toEqual([])
  })

  it('exports the people the filter leaves, and says it in the name of the list', async () => {
    await addQuestions('staff', HACCP)
    await person('staff', { formAnswers: { haccp: true } })
    await person('staff', { formAnswers: { haccp: false } })
    const query = (values: Record<string, string>) =>
      staffExportQuerySchema.parse({ team: 'staff', format: 'pdf', ...values })
    const list = await staffForExport(db, query({ tab: 'approved', question: 'haccp', answer: 'is:true' }))
    expect(list.name).toBe('Staff approvato · «Attestato HACCP»: Sì')
    expect(list.people).toHaveLength(1)
    expect((await staffForExport(db, query({ tab: 'approved' }))).people).toHaveLength(2)
    expect(staffExportQuerySchema.safeParse({ team: 'staff', format: 'pdf', question: 'haccp' }).success).toBe(false)
    await expect(staffForExport(db, query({ question: 'otherInfo', answer: 'answered' }))).rejects.toMatchObject({
      statusCode: 400,
    })
  })

  it('never filters by a health answer, a question taken out or an answer the question does not have', async () => {
    await addQuestions('staff', HACCP, NOTES)
    await person('staff', {
      formAnswers: { notes: 'Una nota' },
      usefulInfo: { allergies: ['gluten'] },
      otherInfo: 'Daltonismo',
      usefulInfoConsentAt: new Date(),
    })
    for (const question of ['allergies', 'diet', 'nonFoodAllergies', 'otherInfo', 'missing']) {
      await expect(listed('staff', question, 'answered')).rejects.toMatchObject({ statusCode: 400 })
    }
    await expect(listed('staff', 'haccp', 'is:maybe')).rejects.toMatchObject({ statusCode: 400 })
    await expect(listed('staff', 'haccp', 'is:gluten')).rejects.toMatchObject({ statusCode: 400 })
    // Taken out of the form, its answers stay on the person's page but are no longer a filter.
    await editSheet('staff', ([collaboration]) => {
      collaboration!.questions = collaboration!.questions.filter(question => question.id !== NOTES.id)
    })
    await expect(listed('staff', 'notes', 'answered')).rejects.toMatchObject({ statusCode: 400 })
  })
})
