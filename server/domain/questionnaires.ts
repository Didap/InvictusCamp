// The forms the administration builds, of the families (docs/spec.md 3.8) and of the teams (3.4): until the first
// save each is the form of the code (shared/content/forms.ts). Answers are stored by question
// id and a choice as the id of its option, so texts change freely. A save keeps the rest right: a question
// taken out goes to `retired` and an option taken out to its question's `retiredOptions` (the records still
// show what was answered), the kind of answer changes only where the answers given still fit, and the
// questions the code reads (locks) keep what the code needs of them.
import { eq, inArray, sql } from 'drizzle-orm'
import { FORMS, changedFields, changedTexts, lockOf, reservedIds, upgradeForm } from '../../shared/content/forms'
import type { FormSaveValues } from '../../shared/schemas/questionnaires'
import {
  FORM_KEYS,
  MEMBER_FORMS,
  isFamilyForm,
  type FormAnswers,
  type FormContent,
  type FormDto,
  type FormKey,
  type FormListItem,
  type FormQuestion,
  type FormSection,
  type FormView,
  type MemberFormKey,
} from '../../shared/types/forms'
import {
  answerChoices,
  everyOption,
  formQuestions,
  hasOptions,
  keepsAnswers,
  missingRequiredQuestions,
  normalizeFormAnswers,
  renamedAsAnother,
  upgradeContent,
  type AnswerFilter,
} from '../../shared/utils/forms'
import { fullName } from '../../shared/utils/format'
import { sameContent } from '../../shared/utils/plain'
import { questionnaires, users } from '../db/schema'
import { writeAudit } from './audit'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import type { Actor } from './families'

/** The key of the lock that keeps the administration's save and the saves of who fills a form in apart. */
const lockKey = (key: FormKey) => sql`hashtext(${`questionnaire:${key}`})`

const CODE_QUESTIONS = Object.fromEntries(
  FORM_KEYS.map(key => [key, new Map(formQuestions(FORMS[key].content.sections).map(q => [q.id, q]))]),
) as Record<FormKey, Map<string, FormQuestion>>

/** Question `id` with what the code needs of it, whatever the administration sent or an older save holds. */
function withLock(key: FormKey, question: FormQuestion): FormQuestion {
  const lock = lockOf(key, question.id)
  if (!lock) return question
  const code = CODE_QUESTIONS[key].get(question.id)!
  const { showIf, required, menu, other, retiredOptions, ...rest } = question
  const type = lock.types.includes(question.type) ? question.type : code.type
  // A kind put back finds its options gone with the one that was refused.
  const given = question.options ?? (hasOptions(type) ? code.options : undefined)
  const missing = (code.options ?? []).filter(
    option => lock.options?.includes(option.id) && !given?.some(item => item.id === option.id),
  )
  const all = missing.length ? [...(given ?? []), ...missing] : given
  // One the code does not read goes with those taken out: the records of who chose it still read right.
  const extra = lock.closed ? (all ?? []).filter(option => !lock.options?.includes(option.id)) : []
  const options = extra.length ? all?.filter(option => !extra.includes(option)) : all
  const retired = [...(retiredOptions ?? []), ...extra.map(({ showIf: _, ...option }) => option)]
  return {
    ...rest,
    type,
    ...(options ? { options } : {}),
    ...(retired.length ? { retiredOptions: retired } : {}),
    ...(other && !lock.closed ? { other } : {}),
    ...(menu && type === 'multiselect' ? { menu } : {}),
    ...((lock.required ?? required) ? { required: true } : {}),
    ...(showIf && !lock.always ? { showIf } : {}),
  }
}

/** On reading (a change in the code reaches a form saved before it) and on saving. */
function withLocks(key: FormKey, sections: FormSection[]): FormSection[] {
  return sections.map(section => {
    const { showIf, ...rest } = section
    const reserved = section.id === FORMS[key].reserved
    const always = reserved || section.questions.some(question => lockOf(key, question.id)?.always)
    const questions = section.questions.map(question => withLock(key, question))
    return {
      ...rest,
      ...(showIf && !always ? { showIf } : {}),
      // Health data needs a consent nobody has to give: it is never required.
      questions: reserved ? questions.map(({ required: _, ...question }) => question) : questions,
    }
  })
}

/**
 * A form as it is now. Inside a transaction, `lock` holds it until the commit: 'share' for the save of who fills it in (it
 * validates against this version), 'update' for the administration's save, which waits for those saves and
 * makes them wait. A lock on a key, not on the row: there is no row before the first save.
 */
export async function getForm(db: DbOrTx, key: FormKey, lock?: 'share' | 'update'): Promise<FormDto> {
  if (lock === 'share') await db.execute(sql`select pg_advisory_xact_lock_shared(${lockKey(key)})`)
  else if (lock === 'update') await db.execute(sql`select pg_advisory_xact_lock(${lockKey(key)})`)
  return (await getForms(db, [key]))[key]
}

/** Several forms as they are now, in one query. */
export async function getForms<K extends FormKey>(db: DbOrTx, keys: readonly K[]): Promise<Record<K, FormDto>> {
  const rows = await db
    .select({
      key: questionnaires.key,
      content: questionnaires.content,
      revision: questionnaires.revision,
      updatedAt: questionnaires.updatedAt,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(questionnaires)
    .leftJoin(users, eq(users.id, questionnaires.updatedBy))
    .where(inArray(questionnaires.key, [...keys]))
  const forms = keys.map(key => [
    key,
    formDto(
      key,
      rows.find(row => row.key === key),
    ),
  ])
  return Object.fromEntries(forms) as Record<K, FormDto>
}

type FormRow = Pick<typeof questionnaires.$inferSelect, 'content' | 'revision' | 'updatedAt'> &
  Parameters<typeof fullName>[0]

function formDto(key: FormKey, row: FormRow | undefined): FormDto {
  if (!row) return { key, content: FORMS[key].content, revision: 0, updatedAt: null, updatedByName: null }
  const content = upgradeForm(key, upgradeContent(row.content))
  return {
    key,
    content: { ...content, sections: withLocks(key, content.sections) },
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
    updatedByName: fullName(row) || null,
  }
}

/** The forms of the members' cards. */
export function getMemberForms(db: DbOrTx): Promise<Record<MemberFormKey, FormDto>> {
  return getForms(db, MEMBER_FORMS)
}

/** What is filled in: nothing taken out, and none of the words that are only the administration's. */
export function formView({ content, revision }: FormDto): FormView {
  const sections = content.sections.map(section => ({
    ...section,
    questions: section.questions.map(({ short: _short, retiredOptions: _retired, options, ...question }) => ({
      ...question,
      ...(options ? { options: options.map(({ canteen: _canteen, ...option }) => option) } : {}),
    })),
  }))
  return { sections, texts: content.texts, fields: content.fields, revision }
}

/** GET /api/admin/forms: all of them. */
export async function listForms(db: DbOrTx): Promise<FormListItem[]> {
  const all = await getForms(db, FORM_KEYS)
  const forms = FORM_KEYS.map(key => all[key])
  return forms.map(({ key, content, updatedAt, updatedByName }) => {
    const questions = formQuestions(content.sections)
    const conditional = content.sections.flatMap(section =>
      section.questions.filter(q => section.showIf || q.showIf || q.options?.some(option => option.showIf)),
    )
    return { key, questions: questions.length, conditional: conditional.length, updatedAt, updatedByName }
  })
}

/**
 * The answers to the questions shown, as they are stored: 400 with the first wrong one, or with the required ones
 * missing. `text` fills in what the family reads in the questions ({nome}).
 */
export function checkedAnswers(
  given: FormAnswers,
  questions: readonly FormQuestion[],
  text: (value: string) => string = value => value,
): FormAnswers {
  const named = ({ label }: FormQuestion) => `«${text(label)}»`
  const { answers, invalid } = normalizeFormAnswers(given, questions)
  if (invalid.length) throw new DomainError(400, `${named(invalid[0]!.question)}: ${invalid[0]!.message}`)
  const missing = missingRequiredQuestions(answers, questions)
  if (missing.length) {
    throw new DomainError(400, `Rispondi alle domande obbligatorie: ${missing.map(named).join(', ')}`, {
      missing: missing.map(question => question.id),
    })
  }
  return answers
}

/** 409 when a family answered a form that changed meanwhile. */
export function requireRevision(form: FormDto, revision: number | undefined): void {
  if (revision === undefined || revision === form.revision) return
  throw new DomainError(
    409,
    'Nel frattempo abbiamo cambiato qualche domanda: ricontrolla le risposte e salva di nuovo.',
    { reason: 'form_changed' },
  )
}

/** The questions the code reads stay in the form. */
function checkLocked(key: FormKey, next: Map<string, FormQuestion>, before: Map<string, FormQuestion>): void {
  for (const [id, { reason, free }] of Object.entries(FORMS[key].locks)) {
    if (free || next.has(id)) continue
    const label = (before.get(id) ?? CODE_QUESTIONS[key].get(id)!).label
    throw new DomainError(400, `La domanda «${label}» non si toglie: ${reason}`)
  }
}

/** The question with the options it lost since `before`: the answers that chose them still read right. */
function withRetiredOptions(question: FormQuestion, before: FormQuestion | undefined): FormQuestion {
  const { retiredOptions: _, ...rest } = question
  const here = new Set(question.options?.map(option => option.id))
  const gone = everyOption(before).filter(option => !here.has(option.id))
  const retiredOptions = gone.map(({ showIf: _, ...option }) => option)
  return retiredOptions.length ? { ...rest, retiredOptions } : rest
}

/**
 * Saves a form: refused (409) when someone saved after it was loaded. The families see the new form at once;
 * those who had already filled it in stay so, and a new required question waits for their next save.
 */
export async function saveForm(db: DbOrTx, input: { values: FormSaveValues; actor: Actor }): Promise<FormDto> {
  const { key, revision, texts, fields } = input.values
  const current = await getForm(db, key, 'update')
  const conflict = () =>
    new DomainError(
      409,
      'Qualcun altro ha salvato il modulo mentre lo modificavi. Ricarica la pagina per vedere la sua versione.',
    )
  if (revision !== current.revision) throw conflict()

  const was = formQuestions(current.content.sections)
  const previous = new Map(was.map(question => [question.id, question]))
  // A retired question that comes back keeps its kind of answer too: its answers are still there.
  const before = new Map([...current.content.retired.map(question => [question.id, question] as const), ...previous])
  const sections = withLocks(key, input.values.sections).map(section => ({
    ...section,
    questions: section.questions.map(question => withRetiredOptions(question, before.get(question.id))),
  }))
  const next = new Map(formQuestions(sections).map(question => [question.id, question]))
  checkLocked(key, next, before)
  const [wasReserved, nowReserved] = [current.content.sections, sections].map(list => reservedIds(key, list))
  for (const question of next.values()) {
    const old = before.get(question.id)
    // Its answers are where the others of its section are: health data never moves out, nothing else moves in.
    const health = previous.has(question.id) ? wasReserved!.has(question.id) : !!old?.reserved
    if (old && health !== nowReserved!.has(question.id)) {
      throw new DomainError(
        400,
        `«${question.label}» non può passare dai dati sulla salute alle altre domande, o viceversa: toglila e creane una nuova.`,
      )
    }
    if (old && !keepsAnswers(old, question)) {
      throw new DomainError(
        400,
        `Le risposte già date a «${question.label}» non si leggono con il nuovo tipo di risposta o con la nuova scala: togli la domanda e creane una nuova.`,
      )
    }
    // Moved by hand, rewriting the labels: each id would be left with the name of another.
    const known = lockOf(key, question.id) ? CODE_QUESTIONS[key].get(question.id)?.options : undefined
    const renamed = renamedAsAnother(question.options ?? [], everyOption(old), known)
    if (renamed) {
      throw new DomainError(
        400,
        `In «${question.label}» un’opzione ha preso il nome di un’altra, «${renamed.label}»: le risposte già date cambierebbero significato. Per cambiare l’ordine usa «Sposta su» e «Sposta giù» nel menu dell’opzione.`,
      )
    }
  }

  const removed = was
    .filter(question => !next.has(question.id))
    .map(question => (wasReserved!.has(question.id) ? { ...question, reserved: true } : question))
  const content: FormContent = {
    sections,
    retired: [...current.content.retired.filter(question => !next.has(question.id)), ...removed],
    texts: changedTexts(key, texts),
    fields: changedFields(key, fields),
  }
  const [row] =
    current.revision === 0
      ? await db
          .insert(questionnaires)
          .values({ key, content, updatedBy: input.actor.userId })
          .onConflictDoNothing()
          .returning({ revision: questionnaires.revision })
      : await db
          .update(questionnaires)
          .set({ content, revision: sql`${questionnaires.revision} + 1`, updatedBy: input.actor.userId })
          .where(sql`${questionnaires.key} = ${key} and ${questionnaires.revision} = ${current.revision}`)
          .returning({ revision: questionnaires.revision })
  if (!row) throw conflict()

  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: isFamilyForm(key) ? 'family_form.update' : 'staff_form.update',
    entityType: 'questionnaire',
    data: {
      key,
      revision: row.revision,
      added: [...next.keys()].filter(id => !previous.has(id)),
      removed: removed.map(question => question.id),
      changed: [...next.values()]
        .filter(question => previous.has(question.id) && !sameContent(previous.get(question.id), question))
        .map(question => question.id),
      // The form before this save, sections and order included: the saved rows tell every version.
      previous: current.content.sections,
      previousTexts: current.content.texts,
      ...(sameContent(current.content.fields, content.fields) ? {} : { previousFields: current.content.fields }),
    },
    ip: input.actor.ip,
  })
  return getForm(db, key)
}

// ─── «Risposta della scheda» ───────────────────────────────────────────────────────────────────────

/**
 * The question a filter of a list names, among those it can (`questions`), and the answer it asks of it; or 400, in the
 * words of `unknown` for the question.
 */
export function answerFilterOf(questions: readonly FormQuestion[], filter: AnswerFilter, unknown: string) {
  const question = questions.find(item => item.id === filter.question)
  if (!question) throw new DomainError(400, unknown)
  const choice = answerChoices(question).find(item => item.value === filter.answer)
  if (!choice) throw new DomainError(400, `Scegli una delle risposte di «${question.short ?? question.label}»`)
  return { question, choice }
}
