// The Drizzle client and its types, without Nuxt auto-imports: domain modules, scripts and the
// database tests import this file directly. The server uses it through useDb() (server/utils/db.ts).
import { ne } from 'drizzle-orm'
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from '../db/schema'

export type Db = PostgresJsDatabase<typeof schema>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
/** A transaction handle or the client itself: domain functions accept both. */
export type DbOrTx = Db | Tx

/** A Drizzle client with the schema and snake_case columns, plus its connection (to close it in tests). */
export function createDb(url: string, options: { max?: number } = {}) {
  const client = postgres(url, {
    max: options.max ?? 10,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
  })
  const db: Db = drizzle(client, { schema, casing: 'snake_case' })
  return { db, client }
}

export { schema }

/**
 * An account not deleted (`disabled`, «Eliminato»): no list, search, choice or audience shows a deleted one, but
 * /admin/utenti with «Mostra gli eliminati» (docs/spec.md 3.1).
 */
export const notDeleted = ne(schema.users.status, 'disabled')

/** A unique constraint was violated (e.g. the same email twice): Postgres code 23505. */
export function isUniqueViolation(error: unknown): boolean {
  const code = error as { code?: string; cause?: { code?: string } } | null
  return code?.code === '23505' || code?.cause?.code === '23505'
}
