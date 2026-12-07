// «Formazione» (docs/spec.md 3.4): the trainings the administration proposes, and the staff and v-team who say they
// are interested. The administration adds, renames and deletes the proposals; each person ticks their own. Explicit
// imports only, so the database tests can load it.
import { and, asc, eq, sql } from 'drizzle-orm'
import type { TrainingOptionInput } from '../../shared/schemas/staff'
import type { MyTrainingOption, TrainingOptionDto } from '../../shared/types/staff'
import { fullName } from '../../shared/utils/format'
import { staffProfiles, trainingInterests, trainingOptions, users } from '../db/schema'
import { writeAudit } from './audit'
import { notDeleted, type DbOrTx } from './db'
import { httpError, type Actor } from './users'

const NOT_FOUND = 'Proposta di formazione non trovata'
/**
 * By their indicative date, the ones without one after (ascending, Postgres puts nulls last), then in the order they
 * were added; the seed adds several at once.
 */
const ORDER = [asc(trainingOptions.date), asc(trainingOptions.createdAt), asc(trainingOptions.title)]

/** A proposal as the pages read it. */
const OPTION = {
  id: trainingOptions.id,
  title: trainingOptions.title,
  description: trainingOptions.description,
  date: trainingOptions.date,
}

/** The proposals with who is interested (a deleted account aside), for the administration. */
export async function trainingOptionsWithPeople(db: DbOrTx): Promise<TrainingOptionDto[]> {
  const [options, interests] = await Promise.all([
    db
      .select(OPTION)
      .from(trainingOptions)
      .orderBy(...ORDER),
    db
      .select({
        optionId: trainingInterests.optionId,
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        team: staffProfiles.team,
      })
      .from(trainingInterests)
      .innerJoin(users, eq(users.id, trainingInterests.userId))
      .innerJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .where(notDeleted)
      .orderBy(asc(users.lastName), asc(users.firstName)),
  ])
  const byOption = Map.groupBy(interests, interest => interest.optionId)
  return options.map(option => ({
    ...option,
    people: (byOption.get(option.id) ?? []).map(i => ({ userId: i.userId, name: fullName(i), team: i.team })),
  }))
}

export async function createTrainingOption(db: DbOrTx, input: TrainingOptionInput, actor: Actor): Promise<string> {
  const [row] = await db
    .insert(trainingOptions)
    .values({ title: input.title, description: input.description, date: input.date })
    .returning({ id: trainingOptions.id })
  await audit(db, 'create', row!.id, { title: input.title }, actor)
  return row!.id
}

export async function updateTrainingOption(
  db: DbOrTx,
  id: string,
  input: TrainingOptionInput,
  actor: Actor,
): Promise<void> {
  const [before] = await db.select().from(trainingOptions).where(eq(trainingOptions.id, id)).for('update')
  if (!before) throw httpError(404, NOT_FOUND)
  const data = {
    from: before.title,
    to: input.title,
    description: before.description !== input.description,
    date: before.date !== input.date,
  }
  if (data.from === data.to && !data.description && !data.date) return
  await db
    .update(trainingOptions)
    .set({ title: input.title, description: input.description, date: input.date })
    .where(eq(trainingOptions.id, id))
  await audit(db, 'update', id, data, actor)
}

/** Deletes a proposal and the interests in it (the audit keeps how many). */
export async function deleteTrainingOption(db: DbOrTx, id: string, actor: Actor): Promise<void> {
  // Locked first: a tick at the same moment waits, so the count in the audit is the one deleted.
  const [option] = await db
    .select({ id: trainingOptions.id })
    .from(trainingOptions)
    .where(eq(trainingOptions.id, id))
    .for('update')
  if (!option) throw httpError(404, NOT_FOUND)
  const [people] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(trainingInterests)
    .where(eq(trainingInterests.optionId, id))
  const [row] = await db
    .delete(trainingOptions)
    .where(eq(trainingOptions.id, id))
    .returning({ title: trainingOptions.title })
  if (!row) throw httpError(404, NOT_FOUND)
  await audit(db, 'delete', id, { title: row.title, people: people?.count ?? 0 }, actor)
}

/** The proposals for the signed-in person, each with whether they are interested. */
export async function myTraining(db: DbOrTx, userId: string): Promise<MyTrainingOption[]> {
  const rows = await db
    .select({ option: OPTION, interest: trainingInterests.id })
    .from(trainingOptions)
    .leftJoin(
      trainingInterests,
      and(eq(trainingInterests.optionId, trainingOptions.id), eq(trainingInterests.userId, userId)),
    )
    .orderBy(...ORDER)
  return rows.map(({ option, interest }) => ({ ...option, interested: interest !== null }))
}

/** Interested in a proposal, or not any more; the proposal held until the commit, so a delete waits. */
export async function setTrainingInterest(
  db: DbOrTx,
  input: { userId: string; optionId: string; interested: boolean },
): Promise<void> {
  const [option] = await db
    .select({ id: trainingOptions.id })
    .from(trainingOptions)
    .where(eq(trainingOptions.id, input.optionId))
    .for('share')
  if (!option) throw httpError(404, NOT_FOUND)
  if (input.interested) {
    await db.insert(trainingInterests).values({ optionId: input.optionId, userId: input.userId }).onConflictDoNothing()
  } else {
    await db
      .delete(trainingInterests)
      .where(and(eq(trainingInterests.optionId, input.optionId), eq(trainingInterests.userId, input.userId)))
  }
}

/** The proposals a person is interested in (their admin page). */
export function trainingInterestsOf(db: DbOrTx, userId: string): Promise<{ id: string; title: string }[]> {
  return db
    .select({ id: trainingOptions.id, title: trainingOptions.title })
    .from(trainingInterests)
    .innerJoin(trainingOptions, eq(trainingOptions.id, trainingInterests.optionId))
    .where(eq(trainingInterests.userId, userId))
    .orderBy(...ORDER)
}

function audit(
  db: DbOrTx,
  change: 'create' | 'update' | 'delete',
  id: string,
  data: Record<string, unknown>,
  actor: Actor,
) {
  return writeAudit(db, {
    actorUserId: actor.userId,
    action: `training.${change}`,
    entityType: 'training_option',
    entityId: id,
    data,
    ip: actor.ip ?? null,
  })
}
