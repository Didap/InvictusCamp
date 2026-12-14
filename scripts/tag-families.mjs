// Gives a tag of the families (`family_tags`, by name) to the families whose account has one of the emails of a list
// (one per line, e.g. a column of the camp's sheet), in the name of an administrator (audited per family). Families
// that already have it stay as they are. Emails without a family account are written to --unmatched, never printed;
// those without any account wait in `family_tag_emails`, and the tag goes to the family when the account is made.
// Without --apply it only counts.
//
//   node --env-file-if-exists=.env scripts/tag-families.mjs <emails.txt> --tag "Già venuta"
//     [--unmatched <file>] [--apply --by <email of an administrator>]
//
// Prints a few lines and exits 0 or 1.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import postgres from 'postgres'
import { activeAdmin, failer } from './lib/admin.mjs'

const fail = failer('tag-families')
let args
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      tag: { type: 'string' },
      unmatched: { type: 'string' },
      apply: { type: 'boolean' },
      by: { type: 'string' },
    },
  })
} catch (error) {
  fail(error.message)
}
const { values, positionals } = args
const [file] = positionals
if (!file) fail('name the file with the emails, one per line')
if (!values.tag) fail('--tag needs the name of a tag of the families')
if (values.apply && !values.by) fail('--apply needs --by <email of an administrator>')

const emails = [
  ...new Set(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map(line => line.replace(/^"|"$/g, '').trim().toLowerCase())
      .filter(line => line.includes('@')),
  ),
]
if (!emails.length) fail(`no email in ${file}`)

const url = process.env.DATABASE_URL
if (!url) fail('DATABASE_URL is not set')
const sql = postgres(url, { max: 1, onnotice: () => {} })
try {
  const result = await sql.begin(async tx => {
    const [tag] = await tx`select id from family_tags where lower(name) = lower(${values.tag}) for share`
    if (!tag) throw new Error(`no tag of the families named «${values.tag}»`)
    // Each email of the list with its account, if any, and its family, if the account is an active family's.
    const accounts = await tx`
      select lower(u.email) as email, f.id, f.tags @> jsonb_build_array(${tag.id}::text) as has
      from users u left join families f on f.user_id = u.id and u.status <> 'disabled'
      where lower(u.email) in ${tx(emails)}`
    const rows = accounts.filter(row => row.id)
    const known = new Set(accounts.map(row => row.email))
    const found = new Set(rows.map(row => row.email))
    const missing = emails.filter(email => !found.has(email))
    // Only an email with no account at all can still make one (registration or invitation); the others (deleted
    // accounts, staff, administrators) are only counted.
    const waiting = missing.filter(email => !known.has(email))
    const toTag = rows.filter(row => !row.has)
    const adminId = values.apply && (waiting.length || toTag.length) ? await activeAdmin(tx, values.by) : null
    // The emails without an account wait for it: the tag goes to the family when the account is made.
    if (adminId && waiting.length) {
      const queued = await tx`
        insert into family_tag_emails ${tx(waiting.map(email => ({ email, tag_id: tag.id })))}
        on conflict do nothing returning email`
      await tx`insert into audit_log ${tx({
        actor_user_id: adminId,
        action: 'family_tag.waiting',
        entity_type: 'family_tag',
        entity_id: tag.id,
        data: tx.json({ emails: queued.length }),
      })}`
    }
    if (adminId && toTag.length) {
      const tagged = await tx`
        update families set tags = tags || jsonb_build_array(${tag.id}::text), updated_at = now()
        where id in ${tx(toTag.map(row => row.id))} returning id, tags`
      await tx`insert into audit_log ${tx(
        tagged.map(row => ({
          actor_user_id: adminId,
          action: 'family.tags',
          entity_type: 'family',
          entity_id: row.id,
          data: tx.json({ added: tag.id, to: row.tags, import: true }),
        })),
      )}`
    }
    return { missing, waiting: waiting.length, toTag: toTag.length, already: rows.length - toTag.length }
  })
  if (values.unmatched) writeFileSync(values.unmatched, result.missing.join('\n') + '\n')
  console.log(
    `${emails.length} emails: ${result.toTag} families ${values.apply ? 'tagged' : 'to tag'}, ` +
      `${result.already} already tagged, ${result.waiting} without an account ` +
      `(${values.apply ? 'the tag waits for it' : 'the tag would wait for it'}), ` +
      `${result.missing.length - result.waiting} with an account that is not an active family` +
      (values.unmatched ? `; all without a family in ${values.unmatched}` : ''),
  )
} catch (error) {
  console.error(`tag-families: ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
} finally {
  await sql.end()
}
