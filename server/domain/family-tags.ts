// The tags of the families (e.g. «Già venuta»): the administration creates, renames, recolours and deletes them from
// /admin/famiglie, gives them to families and filters the list by them. Families keep the ids in `families.tags`;
// deleting a tag takes it away from every family. Never shown to the family. Explicit imports only, so the database
// tests load this module directly.
import { asc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import type { FamilyTagInput } from '../../shared/schemas/families'
import type { FamilyTagDto } from '../../shared/types/families'
import { families, familyTags } from '../db/schema'
import { writeAudit } from './audit'
import { isUniqueViolation, type DbOrTx } from './db'
import { httpError, type Actor } from './users'

/** Families whose tags hold the tag `id` (a value or a column). */
export const hasFamilyTag = (id: string | SQL) => sql`${families.tags} @> jsonb_build_array(${id}::text)`

/**
 * The tags in their order, with how many families of the list have each: never a deleted account (`notDeleted`,
 * written out because drizzle leaves the columns of a subquery in a select unqualified).
 */
export function listFamilyTags(db: DbOrTx): Promise<FamilyTagDto[]> {
  return db
    .select({
      id: familyTags.id,
      name: familyTags.name,
      color: familyTags.color,
      families: sql<number>`(select count(*)::int from families f join users u on u.id = f.user_id where u.status <> 'disabled' and f.tags @> jsonb_build_array(family_tags.id::text))`,
    })
    .from(familyTags)
    .orderBy(asc(familyTags.position), asc(familyTags.name))
}

/** A name is unique whatever the case: the same name twice is a 409. */
async function writeName<T>(write: Promise<T>): Promise<T> {
  try {
    return await write
  } catch (error) {
    throw isUniqueViolation(error) ? httpError(409, 'C’è già un tag con questo nome') : error
  }
}

export async function createFamilyTag(db: DbOrTx, input: FamilyTagInput, actor: Actor): Promise<string> {
  const [last] = await db.select({ value: sql<number | null>`max(${familyTags.position})` }).from(familyTags)
  const [row] = await writeName(
    db
      .insert(familyTags)
      .values({ ...input, position: (last?.value ?? -1) + 1 })
      .returning({ id: familyTags.id }),
  )
  await audit(db, 'create', row!.id, { ...input }, actor)
  return row!.id
}

export async function updateFamilyTag(db: DbOrTx, id: string, input: FamilyTagInput, actor: Actor): Promise<void> {
  const [before] = await db
    .select({ name: familyTags.name, color: familyTags.color })
    .from(familyTags)
    .where(eq(familyTags.id, id))
  if (!before) throw httpError(404, 'Tag non trovato')
  if (before.name === input.name && before.color === input.color) return
  await writeName(db.update(familyTags).set(input).where(eq(familyTags.id, id)))
  await audit(db, 'update', id, { from: before, to: input }, actor)
}

/** Deletes a tag and takes it away from every family that has it. */
export async function deleteFamilyTag(db: DbOrTx, id: string, actor: Actor): Promise<void> {
  const [row] = await db.delete(familyTags).where(eq(familyTags.id, id)).returning({ name: familyTags.name })
  if (!row) throw httpError(404, 'Tag non trovato')
  const stripped = await db
    .update(families)
    .set({ tags: sql`${families.tags} - ${id}::text` })
    .where(hasFamilyTag(id))
    .returning({ id: families.id })
  await audit(db, 'delete', id, { name: row.name, families: stripped.length }, actor)
}

/**
 * The tags of a family: ids without repeats, all existing (one deleted meanwhile is a 409). The tag rows stay
 * locked until the commit, so a delete running at the same time waits and then strips what was saved.
 */
export async function setFamilyTags(
  db: DbOrTx,
  input: { familyId: string; tags: readonly string[]; actor: Actor },
): Promise<string[]> {
  const tags = [...new Set(input.tags)]
  if (tags.length) {
    const found = await db
      .select({ id: familyTags.id })
      .from(familyTags)
      .where(inArray(familyTags.id, tags))
      .for('share')
    if (found.length !== tags.length) throw httpError(409, 'Un tag scelto non esiste più')
  }
  const [before] = await db.select({ tags: families.tags }).from(families).where(eq(families.id, input.familyId))
  if (!before) throw httpError(404, 'Famiglia non trovata')
  if (before.tags.length === tags.length && tags.every(tag => before.tags.includes(tag))) return before.tags
  await db.update(families).set({ tags }).where(eq(families.id, input.familyId))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'family.tags',
    entityType: 'family',
    entityId: input.familyId,
    data: { from: before.tags, to: tags },
    ip: input.actor.ip ?? null,
  })
  return tags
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
    action: `family_tag.${change}`,
    entityType: 'family_tag',
    entityId: id,
    data,
    ip: actor.ip ?? null,
  })
}
