// The question of kind `file` in the forms engine (point 4 of Nicola, 04/12/2026): its answer is the id of the
// personal document the file became; it is asked only about one person, out of the health data; conditions read
// whether it has a file, and the flow «Hai l'attestato? Sì → carica» works with the condition on the yes/no.
import { describe, expect, it } from 'vitest'
import { FORMS } from '../../shared/content/forms'
import { HEALTH_SECTION } from '../../shared/content/staff-form'
import { fileQuestionProblem, formQuestionSchema, formSaveSchema } from '../../shared/schemas/questionnaires'
import { FORM_KEYS, type FormKey, type FormQuestion, type FormSection } from '../../shared/types/forms'
import {
  answerProblem,
  conditionMet,
  conditionText,
  displayAnswer,
  answerFile,
  fitAnswer,
  formProblems,
  formQuestions,
  keepsAnswers,
  normalizeFormAnswers,
  opsFor,
  ruleProblem,
  visibleSections,
} from '../../shared/utils/forms'

const DOCUMENT = '0b6f4c1e-8a3d-4f7b-9c2e-5d1a7e3b9f00'

const certificate: FormQuestion = {
  id: 'haccp',
  label: 'Hai l’attestato HACCP?',
  type: 'boolean',
  required: true,
}
const upload: FormQuestion = {
  id: 'haccpFile',
  label: 'Carica qui l’attestato HACCP',
  type: 'file',
  document: 'certification',
  required: true,
  showIf: { match: 'all', rules: [{ question: 'haccp', op: 'is', values: ['true'] }] },
}
const sections: FormSection[] = [{ id: 'collaboration', title: 'Info utili', questions: [certificate, upload] }]
const shown = (answers: Parameters<typeof visibleSections>[1]) =>
  formQuestions(visibleSections(sections, answers)).map(question => question.id)

describe('a file question', () => {
  it('takes the id of a document, nothing else', () => {
    expect(fitAnswer(upload, DOCUMENT)).toBe(DOCUMENT)
    expect(fitAnswer(upload, 'attestato.pdf')).toBeUndefined()
    expect(fitAnswer(upload, [DOCUMENT])).toBeUndefined()
    expect(answerProblem(upload, DOCUMENT)).toBeNull()
    expect(answerProblem(upload, 'attestato.pdf')).toBe('Carica di nuovo il file')
    expect(answerProblem(upload, 3)).toBe('Carica di nuovo il file')
    // Nothing uploaded is no answer: it is kept as none.
    expect(normalizeFormAnswers({ haccpFile: '' }, [upload])).toEqual({ answers: {}, invalid: [] })
    expect(normalizeFormAnswers({ haccpFile: DOCUMENT }, [upload]).answers).toEqual({ haccpFile: DOCUMENT })
  })

  it('is required as any other: a file uploaded', () => {
    const always = { ...upload, showIf: undefined }
    expect(formProblems({}, [always])).toEqual([{ question: always, message: 'Rispondi a questa domanda' }])
    expect(formProblems({ haccpFile: '' }, [always])).toHaveLength(1)
    expect(formProblems({ haccpFile: DOCUMENT }, [always])).toEqual([])
  })

  it('reads as uploaded, with the name of the file where it is known', () => {
    const file = { id: 'f', originalName: 'haccp.pdf', mimeType: 'application/pdf', sizeBytes: 9, createdAt: '' }
    expect(displayAnswer(upload, DOCUMENT)).toBe('File caricato')
    expect(displayAnswer(upload, DOCUMENT, { [DOCUMENT]: file })).toBe('File caricato: haccp.pdf')
    expect(displayAnswer(upload, '')).toBeNull()
    expect(answerFile(upload, DOCUMENT, { [DOCUMENT]: file })).toBe(file)
    expect(answerFile(certificate, DOCUMENT, { [DOCUMENT]: file })).toBeUndefined()
  })

  it('keeps its answers only as a file', () => {
    expect(keepsAnswers({ type: 'file' }, { type: 'file' })).toBe(true)
    expect(keepsAnswers({ type: 'file' }, { type: 'text' })).toBe(false)
    expect(keepsAnswers({ type: 'text' }, { type: 'file' })).toBe(false)
  })

  it('keeps the category of the document only for a file, an attestato when none is given', () => {
    const question = { id: 'q', label: 'Carica il documento', type: 'file' }
    expect(formQuestionSchema.parse({ ...question, document: 'id_document' })).toEqual({
      ...question,
      document: 'id_document',
    })
    expect(formQuestionSchema.parse(question)).toEqual({ ...question, document: 'certification' })
    expect(formQuestionSchema.parse({ ...question, type: 'text', document: 'id_document' })).not.toHaveProperty(
      'document',
    )
    // Only the categories a question can give: never a certificate or a diagnosis (health data).
    expect(formQuestionSchema.safeParse({ ...question, document: 'diagnosis' }).success).toBe(false)
    expect(formQuestionSchema.safeParse({ ...question, document: 'medical_certificate' }).success).toBe(false)
  })
})

describe('the conditions on a file question', () => {
  it('ask whether it has a file, or not', () => {
    expect(opsFor('file')).toEqual(['answered', 'empty'])
    const answered = { match: 'all' as const, rules: [{ question: 'haccpFile', op: 'answered' as const }] }
    const empty = { match: 'all' as const, rules: [{ question: 'haccpFile', op: 'empty' as const }] }
    expect(conditionMet(answered, { haccpFile: DOCUMENT })).toBe(true)
    expect(conditionMet(empty, { haccpFile: DOCUMENT })).toBe(false)
    expect(conditionMet(empty, {})).toBe(true)
    expect(ruleProblem({ question: 'haccpFile', op: 'is', values: ['x'] }, upload)).toMatch(/non vale più/)
    expect(conditionText(answered, () => upload)).toBe('«Carica qui l’attestato HACCP» ha una risposta')
  })

  it('make the flow of Nicola: «Hai l’attestato?» Sì, then «Carica qui»', () => {
    expect(shown({})).toEqual(['haccp'])
    expect(shown({ haccp: false })).toEqual(['haccp'])
    expect(shown({ haccp: true })).toEqual(['haccp', 'haccpFile'])
    // Required when it shows: with «Sì» a file is needed, with «No» nothing is asked.
    const problems = (answers: Parameters<typeof visibleSections>[1]) =>
      formProblems(answers, formQuestions(visibleSections(sections, answers))).map(({ question }) => question.id)
    expect(problems({ haccp: true })).toEqual(['haccpFile'])
    expect(problems({ haccp: true, haccpFile: DOCUMENT })).toEqual([])
    expect(problems({ haccp: false })).toEqual([])
    // The answer of a question hidden since is not kept.
    expect(formQuestions(visibleSections(sections, { haccp: false, haccpFile: DOCUMENT })).map(q => q.id)).toEqual([
      'haccp',
    ])
  })
})

describe('where a file can be asked', () => {
  const formWith = (key: FormKey, sectionId?: string) => {
    const { content, reserved } = FORMS[key]
    const target = sectionId ?? content.sections.find(section => section.id !== reserved)!.id
    return formSaveSchema.safeParse({
      key,
      revision: 0,
      sections: content.sections.map(section =>
        section.id === target
          ? { ...section, questions: [...section.questions, { ...upload, showIf: undefined }] }
          : section,
      ),
    })
  }

  it('in the cards of the members and in the sheets of staff and v-team', () => {
    for (const key of ['adults', 'youngWithCondition', 'youngWithoutCondition', 'staff', 'volunteer'] as const) {
      expect(fileQuestionProblem(key, false), key).toBeNull()
      expect(formWith(key).error?.issues ?? [], key).toEqual([])
    }
  })

  it('never in the family data nor in the questionnaire, nor among the health data of a sheet', () => {
    expect(FORM_KEYS.filter(key => fileQuestionProblem(key, false))).toEqual(['family', 'feedback'])
    for (const key of ['family', 'feedback'] as const) {
      expect(
        formWith(key).error?.issues.map(issue => issue.message),
        key,
      ).toEqual([
        '«Carica qui l’attestato HACCP» chiede un file: si può chiedere solo nelle schede dei componenti, dello staff e del v-team',
      ])
    }
    for (const key of ['staff', 'volunteer'] as const) {
      expect(fileQuestionProblem(key, true)).toBe('non si può chiedere nella sezione dei dati sulla salute')
      expect(formWith(key, HEALTH_SECTION).success, key).toBe(false)
    }
  })
})
