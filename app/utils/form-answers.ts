import type { AnswerFiles, FormAnswer, FormAnswers, FormQuestion } from '#shared/types/forms'
import { OTHER, fitAnswers } from '#shared/utils/forms'

/**
 * The file questions of a form being filled in (FamiliesFormFileField): where a file chosen goes, and the files the
 * answers point to, which an upload adds to. Without `endpoint` (the preview of the editor) nothing is uploaded.
 */
export interface FormFiles {
  /** POST, multipart: `file`, `question` and the `fields`; it answers with the document, `{ id, file }`. */
  endpoint?: string
  /** Read when a file is sent: what the page knows then. */
  fields?: () => Record<string, string | null | undefined>
  /** What it takes, when not PDF, JPG and PNG: the staff's documents are PDF only. */
  accept?: string
  description?: string
  known: AnswerFiles
}

/** What helps to answer a question comes before the answer, with the line breaks it was written with. */
export const QUESTION_UI = { label: 'whitespace-pre-wrap', description: 'mb-2 max-w-prose whitespace-pre-wrap' }

/** The inputs of a form, one record per kind of field: every input gets a value of its own type. */
export interface AnswerFields {
  /** Texts, dates, times, files (the id of the document), and single choices (the id of the option, or OTHER). */
  texts: Record<string, string>
  choices: Record<string, string[]>
  yesNo: Record<string, boolean | undefined>
  numbers: Record<string, number | null | undefined>
  /** What is written next to «Altro». */
  others: Record<string, string>
}

export const emptyFields = (): AnswerFields => ({ texts: {}, choices: {}, yesNo: {}, numbers: {}, others: {} })

/**
 * The inputs filled with the stored answers that still fit the questions (fitAnswers): an option the
 * administration took out is not ticked, so the next save does not send it back.
 */
export function answerFields(questions: readonly FormQuestion[], stored: FormAnswers = {}): AnswerFields {
  const fit = fitAnswers(stored, questions)
  const fields = emptyFields()
  for (const { id, type } of questions) {
    const answer = fit[id]
    const single = (value: string) => {
      if (!value.startsWith(OTHER)) return value
      fields.others[id] = value.slice(OTHER.length)
      return OTHER
    }
    if (type === 'multiselect') fields.choices[id] = Array.isArray(answer) ? answer.map(single) : []
    else if (type === 'boolean') fields.yesNo[id] = typeof answer === 'boolean' ? answer : undefined
    else if (type === 'number' || type === 'scale') {
      fields.numbers[id] = typeof answer === 'number' ? answer : undefined
    } else if (type === 'select' || type === 'dropdown') {
      fields.texts[id] = typeof answer === 'string' ? single(answer) : ''
    } else if (type !== 'info') fields.texts[id] = typeof answer === 'string' ? answer : ''
  }
  return fields
}

/** The answers as the API takes them. */
export function fieldAnswers(questions: readonly FormQuestion[], fields: AnswerFields): FormAnswers {
  const result: FormAnswers = {}
  for (const { id, type } of questions) {
    const written = (value: string) => (value === OTHER ? OTHER + (fields.others[id] ?? '') : value)
    let answer: FormAnswer
    if (type === 'multiselect') answer = (fields.choices[id] ?? []).map(written)
    else if (type === 'boolean') answer = fields.yesNo[id] ?? null
    else if (type === 'number' || type === 'scale') answer = fields.numbers[id] ?? null
    else if (type === 'select' || type === 'dropdown') answer = written(fields.texts[id] ?? '')
    else answer = fields.texts[id] ?? ''
    if (type !== 'info') result[id] = answer
  }
  return result
}
