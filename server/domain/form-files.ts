// The files people upload as answers to the questions of kind `file` (shared/utils/forms.ts), in the cards of the
// members and in the sheets of staff and v-team. A file chosen in the form is uploaded at once and becomes a personal
// document of the person: the category the question says, the question as its title, the question it answers in
// `form_question`. The answer, saved with the form, is the id of that document: saving checks it is the person's own
// and of that question, and while it is the answer of a question in the form it is changed there, not deleted from
// Documenti. A document uploaded and never saved stays among the documents. On the cards of the members it is health
// data like the rest of the card (health-documents.ts). Explicit imports only, so the database tests can load it.
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { FORMS } from '../../shared/content/forms'
import type { FileDto } from '../../shared/types/api'
import type { AnswerFiles, FormAnswers, FormDto, FormQuestion } from '../../shared/types/forms'
import { fileCategoryOf, fitAnswer } from '../../shared/utils/forms'
import { files, personalDocuments } from '../db/schema'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { toFileDto, type FileRow } from './storage'

/** As long as the title of a document can be (personalDocumentSchema). */
const TITLE_MAX = 150

/** A question of `form` that takes a file, out of the section of health data; 404 for any other. */
export function fileQuestion(form: FormDto, id: string): FormQuestion {
  const question = form.content.sections
    .filter(section => section.id !== FORMS[form.key].reserved)
    .flatMap(section => section.questions)
    .find(item => item.id === id)
  if (question?.type !== 'file') throw new DomainError(404, 'Domanda non trovata: ricarica la pagina e riprova')
  return question
}

/** The title of the document a file becomes: the question, as the person reads it. */
export function fileTitle(label: string): string {
  const title = label.replace(/\s+/g, ' ').trim()
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title
}

/**
 * Records a file stored for the person as the document answering `question`: on the card of `memberId`, when the card
 * is already there. Returns the id of the document, the answer, with its file.
 */
export async function addFileAnswer(
  db: DbOrTx,
  input: {
    userId: string
    memberId?: string | null
    question: FormQuestion
    title: string
    file: FileRow
    uploadedBy: string
  },
): Promise<{ id: string; file: FileDto }> {
  const [document] = await db
    .insert(personalDocuments)
    .values({
      userId: input.userId,
      familyMemberId: input.memberId ?? null,
      category: fileCategoryOf(input.question),
      title: fileTitle(input.title),
      fileId: input.file.id,
      formQuestion: input.question.id,
      uploadedBy: input.uploadedBy,
    })
    .returning({ id: personalDocuments.id })
  return { id: document!.id, file: toFileDto(input.file) }
}

/** The answers to the file questions among `questions`, by question id: document ids. */
function fileAnswers(answers: FormAnswers, questions: readonly FormQuestion[]): Map<string, string> {
  return new Map(
    questions.flatMap(question => {
      const value = question.type === 'file' ? fitAnswer(question, answers[question.id]) : undefined
      return typeof value === 'string' ? [[question.id, value] as const] : []
    }),
  )
}

/**
 * The files the answers of one person point to (`questions`: those of the forms, taken out ones too), among the
 * documents of `userId`: none of anyone else's.
 */
export async function answerFiles(
  db: DbOrTx,
  userId: string,
  answers: readonly FormAnswers[],
  questions: readonly FormQuestion[],
): Promise<AnswerFiles> {
  const ids = [...new Set(answers.flatMap(given => [...fileAnswers(given, questions).values()]))]
  if (!ids.length) return {}
  const rows = await db
    .select({ id: personalDocuments.id, file: files })
    .from(personalDocuments)
    .innerJoin(files, eq(files.id, personalDocuments.fileId))
    .where(and(eq(personalDocuments.userId, userId), inArray(personalDocuments.id, ids)))
  return Object.fromEntries(rows.map(row => [row.id, toFileDto(row.file)]))
}

/**
 * 400 unless every answer to a file question is a document of `userId` uploaded for that question; on the card of a
 * member, for that card, or for none when the card is being added (`memberId` null). The documents stay locked until
 * the commit: a delete at once waits, then finds them the answers (lockDocument). Returns those of no card yet, for the
 * card being added to take (linkFileAnswers). `text` fills in the words of the questions ({nome}).
 */
export async function checkFileAnswers(
  db: DbOrTx,
  input: {
    userId: string
    memberId?: string | null
    answers: FormAnswers
    questions: readonly FormQuestion[]
    text?: (value: string) => string
  },
): Promise<string[]> {
  const given = fileAnswers(input.answers, input.questions)
  if (!given.size) return []
  const rows = await db
    .select({
      id: personalDocuments.id,
      formQuestion: personalDocuments.formQuestion,
      memberId: personalDocuments.familyMemberId,
    })
    .from(personalDocuments)
    .where(and(eq(personalDocuments.userId, input.userId), inArray(personalDocuments.id, [...given.values()])))
    .for('update')
  const documents = new Map(rows.map(row => [row.id, row]))
  for (const [questionId, documentId] of given) {
    const document = documents.get(documentId)
    if (document?.formQuestion !== questionId || document.memberId !== (input.memberId ?? null)) {
      const { label } = input.questions.find(question => question.id === questionId)!
      const named = input.text ? input.text(label) : label
      throw new DomainError(400, `«${named}»: il file non è più tra i tuoi documenti, caricalo di nuovo`)
    }
  }
  return rows.filter(row => !row.memberId).map(row => row.id)
}

/** The card just saved takes the documents uploaded for it before it was there (checkFileAnswers). */
export async function linkFileAnswers(db: DbOrTx, memberId: string, documentIds: readonly string[]): Promise<void> {
  if (!documentIds.length) return
  await db
    .update(personalDocuments)
    .set({ familyMemberId: memberId })
    .where(and(inArray(personalDocuments.id, [...documentIds]), isNull(personalDocuments.familyMemberId)))
}

/**
 * A personal document of `userId` to delete, locked until the commit (undefined for anyone else's): a save at once that
 * answers with it waits, then finds it gone (checkFileAnswers locks what it reads).
 */
export async function lockDocument(db: DbOrTx, userId: string, documentId: string) {
  const [document] = await db
    .select({
      id: personalDocuments.id,
      fileId: personalDocuments.fileId,
      formQuestion: personalDocuments.formQuestion,
      memberId: personalDocuments.familyMemberId,
    })
    .from(personalDocuments)
    .where(and(eq(personalDocuments.id, documentId), eq(personalDocuments.userId, userId)))
    .for('update')
  return document
}

/**
 * The question of the form whose answer this document is, if any: it is changed or taken out there, not deleted from
 * the documents (the answer would be left without its file). Read after lockDocument.
 */
export function answeredQuestion(
  document: { id: string; formQuestion: string | null },
  answers: FormAnswers,
  questions: readonly FormQuestion[],
): FormQuestion | undefined {
  if (!document.formQuestion) return undefined
  return questions.find(
    question =>
      question.id === document.formQuestion && question.type === 'file' && answers[question.id] === document.id,
  )
}
