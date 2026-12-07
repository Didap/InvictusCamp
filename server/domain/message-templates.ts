// Saved messages the composer starts from (docs/spec.md, 3.7): "Convocazione staff", "Convocazione
// famiglie". The first examples come from migration 0006; the administration adds, edits and deletes. Every area that
// writes uses them all; a template is changed or deleted only by its area and by the general one (docs/spec.md 3.18).
import { asc, eq } from 'drizzle-orm'
import type { MessageTemplateInput } from '../../shared/schemas/communications'
import type { MessageTemplate } from '../../shared/types/communications'
import { messageTemplates } from '../db/schema'
import { requireTemplateOfAreas, templateArea, type Areas } from './admin-areas'
import type { DbOrTx } from './db'
import { httpError } from './users'

const columns = {
  id: messageTemplates.id,
  name: messageTemplates.name,
  subject: messageTemplates.subject,
  body: messageTemplates.body,
  area: messageTemplates.area,
}

const notFound = () => httpError(404, 'Modello non trovato')

export async function listMessageTemplates(db: DbOrTx): Promise<MessageTemplate[]> {
  return db.select(columns).from(messageTemplates).orderBy(asc(messageTemplates.name))
}

/** A new template, of the area of who makes it (templateArea). */
export async function createMessageTemplate(db: DbOrTx, input: MessageTemplateInput, areas: Areas): Promise<string> {
  const [row] = await db
    .insert(messageTemplates)
    .values({ ...input, area: templateArea(areas) })
    .returning({ id: messageTemplates.id })
  return row!.id
}

export async function updateMessageTemplate(
  db: DbOrTx,
  id: string,
  input: MessageTemplateInput,
  areas: Areas,
): Promise<void> {
  await requireTemplateOfAreas(db, areas, id)
  const [row] = await db
    .update(messageTemplates)
    .set(input)
    .where(eq(messageTemplates.id, id))
    .returning({ id: messageTemplates.id })
  if (!row) throw notFound()
}

export async function deleteMessageTemplate(db: DbOrTx, id: string, areas: Areas): Promise<void> {
  await requireTemplateOfAreas(db, areas, id)
  const [row] = await db
    .delete(messageTemplates)
    .where(eq(messageTemplates.id, id))
    .returning({ id: messageTemplates.id })
  if (!row) throw notFound()
}
