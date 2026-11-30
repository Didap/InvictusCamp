// The feedback of the families (docs/spec.md 3.13). A family that took part in a session answers the
// end-of-session questionnaire once the session is completed; the administration reads a year whole, either
// the archive of an imported year (2026) or every answer of the year summed up in the same shape, the
// families as numbers. Explicit imports only, so the database tests can load this file.
import { and, asc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm'
import { calendarNumber } from '../../shared/content/calendar-2027'
import { FEEDBACK_VOTES, VOTE_SCALE } from '../../shared/content/feedback-form'
import { FORMS } from '../../shared/content/forms'
import type { FeedbackAnswerInput } from '../../shared/schemas/feedback-answers'
import type { ProgrammeContent } from '../../shared/types/domain'
import type { FamilyFeedbackForm, FeedbackArchive, FeedbackItem, FeedbackTurn } from '../../shared/types/feedback'
import type { FormAnswer, FormAnswers, FormContent, FormQuestion, FormSection } from '../../shared/types/forms'
import { PROGRAMME_GROUPS, type ProgrammeGroup } from '../../shared/utils/constants'
import { countVote } from '../../shared/utils/feedback'
import { fullName } from '../../shared/utils/format'
import {
  displayAnswer,
  formQuestions,
  isAnswered,
  scaleOf,
  takesAnswer,
  visibleSections,
} from '../../shared/utils/forms'
import {
  campSessions,
  feedbackArchives,
  feedbackResponses,
  programmes,
  sessionFamilies,
  sessionStaff,
  users,
} from '../db/schema'
import { writeAudit } from './audit'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import type { Actor } from './families'
import { checkedAnswers, formView, getForm, requireRevision } from './questionnaires'

const NOT_AVAILABLE = 'Questionario non disponibile'
const ALREADY_SENT = 'Hai già inviato il questionario di questa sessione'

/** The home reminds a family of its questionnaire for this many days after the session is marked completed. */
export const FEEDBACK_REMINDER_DAYS = 30

const yearOf = (day: string) => Number(day.slice(0, 4))

/**
 * Where session_families meets camp_sessions: the family can answer the questionnaire of that session. A
 * titolare who came, the session completed, and its year not imported (the administration reads the archive
 * of an imported year, so answers there would never be seen).
 */
export function questionnaireOpen(): SQL {
  return and(
    eq(sessionFamilies.kind, 'slot'),
    eq(sessionFamilies.status, 'confirmed'),
    eq(campSessions.status, 'completed'),
    sql`not exists (select 1 from ${feedbackArchives} where ${feedbackArchives.year} = extract(year from ${campSessions.startDate})::int)`,
  )!
}

/** Joins a participation (session_families) and the family's answer to that session. */
export function ownResponse(): SQL {
  return and(
    eq(feedbackResponses.sessionId, sessionFamilies.sessionId),
    eq(feedbackResponses.familyId, sessionFamilies.familyId),
  )!
}

/** A session of an imported year gets no questionnaire (questionnaireOpen). */
export async function isYearArchived(db: DbOrTx, startDate: string): Promise<boolean> {
  const rows = await db
    .select({ year: feedbackArchives.year })
    .from(feedbackArchives)
    .where(eq(feedbackArchives.year, yearOf(startDate)))
    .limit(1)
  return rows.length > 0
}

/** The form without the votes whose label is an activity of the session: the family votes it once. */
function withoutActivities(sections: FormSection[], activities: string[]): FormSection[] {
  return sections.map(section => ({
    ...section,
    questions: section.questions.filter(question => !isVote(question) || !activities.includes(question.label)),
  }))
}

/** A scale from 1 to 5, summed up with the votes of the activities. */
function isVote(question: FormQuestion): boolean {
  const { min, max } = scaleOf(question)
  return question.type === 'scale' && min === VOTE_SCALE.min && max === VOTE_SCALE.max
}

// ─── The family ────────────────────────────────────────────────────────────────────────────────────

async function requireQuestionnaire(db: DbOrTx, input: { familyId: string; sessionId: string }) {
  // The programme of a completed session is its copy, fixed when it closed (freezeSessionProgramme).
  const [row] = await db
    .select({
      id: campSessions.id,
      title: campSessions.title,
      startDate: campSessions.startDate,
      endDate: campSessions.endDate,
      sentAt: feedbackResponses.createdAt,
      content: programmes.content,
    })
    .from(sessionFamilies)
    .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
    .leftJoin(feedbackResponses, ownResponse())
    .leftJoin(programmes, eq(programmes.sessionId, campSessions.id))
    .where(
      and(
        eq(sessionFamilies.familyId, input.familyId),
        eq(sessionFamilies.sessionId, input.sessionId),
        questionnaireOpen(),
      ),
    )
    .limit(1)
  if (!row) throw new DomainError(404, NOT_AVAILABLE)
  const { content, ...questionnaire } = row
  return { ...questionnaire, activities: content?.activities ?? [] }
}

export async function familyFeedbackForm(
  db: DbOrTx,
  input: { familyId: string; sessionId: string },
): Promise<FamilyFeedbackForm> {
  const { id, title, startDate, endDate, activities, sentAt } = await requireQuestionnaire(db, input)
  const view = formView(await getForm(db, 'feedback'))
  return {
    session: { id, title, startDate, endDate },
    activities,
    form: { ...view, sections: withoutActivities(view.sections, activities) },
    sentAt: sentAt?.toISOString() ?? null,
  }
}

/** The family sends its answers, once: every vote and answer must be one of the session's questionnaire. */
export async function submitFeedback(
  db: DbOrTx,
  input: { familyId: string; sessionId: string; values: FeedbackAnswerInput; actor: Actor },
): Promise<void> {
  const { votes } = input.values
  const form = await getForm(db, 'feedback', 'share')
  const questionnaire = await requireQuestionnaire(db, input)
  if (questionnaire.sentAt) throw new DomainError(409, ALREADY_SENT)
  requireRevision(form, input.values.formRevision)

  const labels = new Set(questionnaire.activities)
  const unknownVote = Object.keys(votes).find(label => !labels.has(label))
  if (unknownVote) throw new DomainError(400, `«${unknownVote}» non è tra i voti del questionario`)
  const sections = withoutActivities(form.content.sections, questionnaire.activities)
  const ids = new Set(formQuestions(sections).map(question => question.id))
  if (Object.keys(input.values.answers).some(id => !ids.has(id))) {
    throw new DomainError(400, 'Una risposta non è tra le domande del questionario')
  }
  const questions = formQuestions(visibleSections(sections, input.values.answers))
  const answers = checkedAnswers(input.values.answers, questions)
  if (!Object.keys(votes).length && !Object.keys(answers).length) {
    throw new DomainError(400, 'Dai almeno un voto o scrivi una risposta')
  }

  const inserted = await db
    .insert(feedbackResponses)
    .values({ sessionId: input.sessionId, familyId: input.familyId, votes, answers })
    .onConflictDoNothing()
    .returning({ id: feedbackResponses.id })
  if (!inserted.length) throw new DomainError(409, ALREADY_SENT)
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'feedback.submit',
    entityType: 'session',
    entityId: input.sessionId,
    data: { votes: Object.keys(votes).length, answers: Object.keys(answers).length },
    ip: input.actor.ip,
  })
}

// ─── The administration ────────────────────────────────────────────────────────────────────────────

/** The years with feedback, newest first: the imported ones and the ones with answers to the questionnaire. */
export async function feedbackYears(db: DbOrTx): Promise<number[]> {
  const [archived, answered] = await Promise.all([
    db.select({ year: feedbackArchives.year }).from(feedbackArchives),
    db
      .selectDistinct({ startDate: campSessions.startDate })
      .from(feedbackResponses)
      .innerJoin(campSessions, eq(campSessions.id, feedbackResponses.sessionId)),
  ])
  const years = new Set([...archived.map(row => row.year), ...answered.map(row => yearOf(row.startDate))])
  return [...years].sort((a, b) => b - a)
}

/** A year whole: its archive if it was imported, else the answers to the questionnaire summed up. */
export async function feedbackYear(db: DbOrTx, year: number): Promise<FeedbackArchive> {
  const [archived] = await db
    .select({ data: feedbackArchives.data })
    .from(feedbackArchives)
    .where(eq(feedbackArchives.year, year))
  if (archived) return archived.data
  const summed = await questionnaireYear(db, year)
  if (!summed) throw new DomainError(404, `Nessun feedback per il ${year}`)
  return summed
}

async function questionnaireYear(db: DbOrTx, year: number): Promise<FeedbackArchive | null> {
  const ofYear = and(gte(campSessions.startDate, `${year}-01-01`), lt(campSessions.startDate, `${year + 1}-01-01`))
  const [sessions, responses] = await Promise.all([
    db
      .select({ id: campSessions.id, title: campSessions.title })
      .from(campSessions)
      .where(ofYear)
      .orderBy(asc(campSessions.startDate), asc(campSessions.createdAt)),
    db
      .select({
        sessionId: feedbackResponses.sessionId,
        group: sessionFamilies.activityGroup,
        votes: feedbackResponses.votes,
        answers: feedbackResponses.answers,
      })
      .from(feedbackResponses)
      .innerJoin(campSessions, eq(campSessions.id, feedbackResponses.sessionId))
      .leftJoin(sessionFamilies, ownResponse())
      .where(ofYear)
      .orderBy(asc(feedbackResponses.createdAt), asc(feedbackResponses.id)),
  ])
  if (!responses.length) return null

  const answered = new Set(responses.map(r => r.sessionId))
  const [form, contents, staff] = await Promise.all([
    getForm(db, 'feedback'),
    db
      .select({ sessionId: programmes.sessionId, content: programmes.content })
      .from(programmes)
      .where(inArray(programmes.sessionId, [...answered])),
    db
      .select({ sessionId: sessionStaff.sessionId, firstName: users.firstName, lastName: users.lastName })
      .from(sessionStaff)
      .innerJoin(users, eq(users.id, sessionStaff.userId))
      .where(and(inArray(sessionStaff.sessionId, [...answered]), eq(sessionStaff.status, 'accepted'))),
  ])
  const contentOf = new Map(contents.map(row => [row.sessionId, row.content]))
  const staffOf = Map.groupBy(staff, row => row.sessionId)
  const numbers = sessionNumbers(sessions)
  return summariseQuestionnaire({
    form: form.content,
    sessions: sessions
      .filter(s => answered.has(s.id))
      .map(s => ({
        id: s.id,
        number: numbers.get(s.id)!,
        content: contentOf.get(s.id) ?? null,
        staff: staffOf.get(s.id)?.map(fullName) ?? [],
      })),
    responses,
  })
}

/**
 * S1, S2…: the number the calendar puts in the title (calendarNumber), so that it does not move when sessions
 * are added, copied or deleted. A session without one, or with a number taken by an earlier session, comes
 * after the others, in start date order (the order of `sessions`).
 */
export function sessionNumbers(sessions: { id: string; title: string }[]): Map<string, number> {
  const numbers = new Map<string, number>()
  const taken = new Set<number>()
  const rest: string[] = []
  for (const s of sessions) {
    const number = calendarNumber(s.title)
    if (number && !taken.has(number)) {
      numbers.set(s.id, number)
      taken.add(number)
    } else rest.push(s.id)
  }
  let next = Math.max(0, ...taken)
  for (const id of rest) numbers.set(id, ++next)
  return numbers
}

interface QuestionnaireSession {
  id: string
  number: number
  /** The programme of the session (its copy), for the activities and who led them. */
  content: ProgrammeContent | null
  /** The full names of the staff who accepted the convocation. */
  staff: string[]
}

interface QuestionnaireResponse {
  sessionId: string
  /** The family's activity group in the session: whose turn its votes go to. */
  group: ProgrammeGroup | null
  votes: Record<string, number>
  answers: FormAnswers
}

/** The vote a family gave to a question of the form: also one sent when the votes were stored by label. */
function formVote(question: FormQuestion, response: QuestionnaireResponse, activities: string[]): number | null {
  const answer = response.answers[question.id]
  if (typeof answer === 'number') return answer
  const label = Object.hasOwn(FEEDBACK_VOTES, question.id) ? FEEDBACK_VOTES[question.id]! : null
  return (label && !activities.includes(label) && response.votes[label]) || null
}

/** A written answer, or any other as it reads. */
function comment(question: FormQuestion, answer: FormAnswer | undefined): string | null {
  return isAnswered(answer) ? (displayAnswer(question, answer)?.trim() ?? null) : null
}

/**
 * The answers of a year in the shape of an imported one (FeedbackArchive). The staff part is made of turns:
 * an activity in a session, the people the programme names as leading it for some groups, and the votes of
 * the families of those groups. A family without a group counts only when everyone did the activity with
 * the same people.
 */
export function summariseQuestionnaire(input: {
  /** The form as it is now, with the questions taken out of it; without, the starting one. */
  form?: FormContent
  sessions: QuestionnaireSession[]
  responses: QuestionnaireResponse[]
}): FeedbackArchive {
  const bySession = Map.groupBy(input.responses, response => response.sessionId)

  const form = input.form ?? FORMS.feedback.content
  const asked = [...formQuestions(form.sections), ...form.retired].filter(takesAnswer)
  const activitiesOf = new Map(input.sessions.map(s => [s.id, s.content?.activities ?? []]))

  // The questions with at least one vote: activities in programme order, then those of the form.
  const voted = new Set(input.responses.flatMap(r => Object.keys(r.votes)))
  const items: FeedbackItem[] = []
  /** The vote a response gave to each item, in the order of `items`. */
  const voteOf: ((response: QuestionnaireResponse) => number | null)[] = []
  const addItem = (item: FeedbackItem, vote: (response: QuestionnaireResponse) => number | null) => {
    items.push(item)
    voteOf.push(vote)
  }
  /** A name of its own: two questions can have the same words, one of them taken out of the form. */
  const naming = () => {
    const names = new Set<string>()
    return (label: string, retired = false) => {
      const base = retired && names.has(label) ? `${label} (domanda di prima)` : label
      let name = base
      for (let n = 2; names.has(name); n++) name = `${base} (${n})`
      names.add(name)
      return name
    }
  }
  const retired = new Set(form.retired.map(question => question.id))
  const [itemName, questionName] = [naming(), naming()]
  const activities = [...new Set(input.sessions.flatMap(s => s.content?.activities ?? []))]
  /** The questions of the form whose votes were stored by label, like those of the activities. */
  const byLabel = new Set(asked.filter(isVote).map(question => FEEDBACK_VOTES[question.id]))
  for (const label of activities) {
    if (!voted.has(label)) continue
    addItem({ label: itemName(label), kind: 'activity' }, response => {
      // Where the programme has no such activity, the vote is to the question of that name.
      const ofQuestion = byLabel.has(label) && !activitiesOf.get(response.sessionId)?.includes(label)
      return ofQuestion ? null : (response.votes[label] ?? null)
    })
  }
  for (const question of asked.filter(isVote)) {
    const vote = (response: QuestionnaireResponse) =>
      formVote(question, response, activitiesOf.get(response.sessionId) ?? [])
    if (input.responses.some(vote)) {
      addItem({ label: itemName(question.short ?? question.label, retired.has(question.id)), kind: 'other' }, vote)
    }
  }
  // Votes to something the programme and the form no longer have.
  const known = new Set([...activities, ...asked.map(q => FEEDBACK_VOTES[q.id])])
  for (const label of voted) {
    if (!known.has(label)) addItem({ label: itemName(label), kind: 'other' }, response => response.votes[label] ?? null)
  }
  const written = asked.filter(question => !isVote(question))

  const votes: FeedbackArchive['votes'] = []
  const comments: FeedbackArchive['comments']['items'] = []
  const people = new Map<string, Set<number>>()
  const turns: FeedbackTurn[] = []
  const addPerson = (name: string, session: number) => people.set(name, (people.get(name) ?? new Set()).add(session))

  for (const s of input.sessions) {
    const responses = bySession.get(s.id) ?? []
    responses.forEach((response, index) => {
      // In the order of the questions: jsonb keeps its keys in an order of its own.
      voteOf.forEach((read, item) => {
        const vote = read(response)
        if (vote) votes.push([s.number, item, vote])
      })
      written.forEach((question, q) => {
        const text = comment(question, response.answers[question.id])
        if (text) comments.push({ session: s.number, family: index + 1, question: q, text })
      })
    })

    for (const name of s.staff) addPerson(name, s.number)
    for (const [activity, byGroup] of programmeLeads(s.content, s.staff)) {
      // One turn per set of people, with the groups they led through the activity.
      const sets = [...Map.groupBy(byGroup, ([, names]) => names.join('\n')).values()]
      for (const set of sets) {
        const names = set[0]![1]
        const groups = set.map(([group]) => group)
        const counts = { five: 0, four: 0, low: 0 }
        for (const response of responses) {
          const vote = response.votes[activity]
          const theirs = response.group ? groups.includes(response.group) : sets.length === 1
          if (vote && theirs) countVote(counts, vote)
        }
        for (const name of names) addPerson(name, s.number)
        turns.push({ session: s.number, activity, names, votes: counts, note: null })
      }
    }
  }

  return {
    sessions: input.sessions.map(s => ({ number: s.number, respondents: bySession.get(s.id)?.length ?? 0 })),
    items,
    votes,
    themes: [],
    comments: {
      questions: written.map(question => questionName(question.short ?? question.label, retired.has(question.id))),
      items: comments,
    },
    staff: {
      note: null,
      people: [...people].map(([name, sessions]) => ({ name, sessions: [...sessions].sort((a, b) => a - b) })),
      turns,
    },
  }
}

/** "Chiara, Marco", "Chiara e Marco", "Chiara ed Elisa", "Chiara / Marco": the people of one lead. */
const LEAD_SEPARATOR = /\s*[,;/&+]\s*|\s+(?:e|ed)\s+/i

/**
 * Who led each activity of a programme for each group, from the turns of its group blocks, in the order the
 * activities come in the week; names in alphabetical order. A name is matched to the session's staff by full
 * name or, when only one person has it, by first name; otherwise it stays as written. Activities and groups
 * nobody is named for are left out.
 */
export function programmeLeads(
  content: ProgrammeContent | null,
  staff: string[],
): Map<string, Map<ProgrammeGroup, string[]>> {
  const known = staff.map(full => ({ full, lower: full.toLocaleLowerCase('it') }))
  const staffName = (name: string) => {
    const lower = name.toLocaleLowerCase('it')
    const exact = known.find(person => person.lower === lower)
    if (exact) return exact.full
    const byFirst = known.filter(person => person.lower.split(' ')[0] === lower)
    return byFirst.length === 1 ? byFirst[0]!.full : name
  }

  const leads = new Map<string, Map<ProgrammeGroup, Set<string>>>()
  for (const day of content?.days ?? []) {
    for (const block of day.blocks) {
      for (const group of PROGRAMME_GROUPS) {
        const turn = block.groups?.[group]
        const activity = turn?.activity?.trim()
        if (!turn || !activity) continue
        const names = turn.lead
          .split(LEAD_SEPARATOR)
          .map(name => name.trim())
          .filter(Boolean)
        if (!names.length) continue
        const byGroup = leads.get(activity) ?? new Map<ProgrammeGroup, Set<string>>()
        const set = byGroup.get(group) ?? new Set<string>()
        for (const name of names) set.add(staffName(name))
        leads.set(activity, byGroup.set(group, set))
      }
    }
  }
  return new Map(
    [...leads].map(([activity, byGroup]) => [
      activity,
      new Map([...byGroup].map(([group, names]) => [group, [...names].sort((a, b) => a.localeCompare(b, 'it'))])),
    ]),
  )
}
