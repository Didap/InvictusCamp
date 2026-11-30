// The personal sheet of a staff or v-team member as a PDF to sign (docs/spec.md 3.4): once the sheet is complete
// the gestionale writes it with the account's details and asks the person to sign it in Documenti, with the code
// by email like every signature. When the data changes the PDF is made again and the old one archived (its pending
// signature cancelled), as the families' releases (releases.ts). No health data in it: the answers of the section behind
// the consent stay in the reserved section of the admin page. Explicit imports only, so the database tests can load it.
import { and, eq, isNull } from 'drizzle-orm'
import { FORMS, formText } from '../../shared/content/forms'
import { joinSheetAnswers } from '../../shared/content/staff-form'
import type { FormDto } from '../../shared/types/forms'
import type { StaffSheetDetail } from '../../shared/types/staff'
import { inStaffArea, type UserStatus } from '../../shared/utils/constants'
import { displayAnswer, fitAnswers, formQuestions } from '../../shared/utils/forms'
import { formatDay, formatTown, fullName } from '../../shared/utils/format'
import { documents, staffProfiles, users } from '../db/schema'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import { sha256 } from './crypto'
import type { DbOrTx } from './db'
import { textPdf, type PdfBlock } from './pdf'
import { getForm } from './questionnaires'
import { signatureRequestEmails } from './signature-requests'
import { createGeneratedDocument, setDocumentArchived } from './signatures'
import { readSheet, type SheetProfile } from './staff-form'
import type { Actor } from './users'

const PREPARED = 'Preparata dal gestionale con i dati della scheda personale.'

interface SheetAccount {
  firstName: string
  lastName: string
  email: string
  phone: string | null
}

/**
 * A sheet as its PDF has it: the personal data asked and the answers to the questions shown, without those of the health
 * section. The digest is of everything the person gave, also to what is no longer asked, in no order of the form's: a
 * form that changes asks nobody to sign again, only what they write does. Its shape is the one it had before the forms
 * (the size and the formula with the personal data), so a sheet signed then stays in force.
 */
function sheetSource(account: SheetAccount, form: FormDto, profile: SheetProfile) {
  const { sheet, modes, sections, answers, missing } = readSheet(form, profile)
  const questions = formQuestions(sections)
  const given = fitAnswers(answers, questions)
  const { shirtSize = null, contractType = null, ...stored } = joinSheetAnswers(profile)
  const known = new Set([...formQuestions(form.content.sections), ...form.content.retired].map(({ id }) => id))
  const others = Object.entries(stored)
    .filter(([id]) => known.has(id))
    .map(([id, value]) => [id, Array.isArray(value) ? [...value].sort() : value] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  const { birthDate, birthPlace, fiscalCode, address, city, postalCode, region, province } = sheet
  const digest = sha256(
    JSON.stringify({
      account,
      sheet: {
        birthDate,
        birthPlace,
        fiscalCode,
        address,
        city,
        postalCode,
        region,
        province,
        shirtSize,
        ...(profile.team === 'staff' ? { contractType } : {}),
      },
      ...(others.length ? { answers: Object.fromEntries(others) } : {}),
    }),
  )
  return { account, sheet, modes, sections, given, form, digest, complete: !missing.length }
}

/** The PDF: what the person filled in, and what the signature confirms. */
function sheetBlocks({ account, sheet, modes, ...source }: ReturnType<typeof sheetSource>): PdfBlock[] {
  const label = (id: string) => formText(source.form.key, source.form.content.texts, id).label
  const field = (name: string, value: string | null | undefined): PdfBlock[] => (value ? [{ label: name }, value] : [])
  const asked = (id: keyof typeof modes, blocks: PdfBlock[]) => (modes[id] === 'off' ? [] : blocks)
  const section = (heading: string, blocks: PdfBlock[]): PdfBlock[] => (blocks.length ? [{ heading }, ...blocks] : [])
  return [
    { heading: 'Dati personali' },
    ...field('Nome e cognome', fullName(account)),
    ...field('Email', account.email),
    ...field('Telefono', account.phone ?? 'Non indicato'),
    ...asked('birthDate', field(label('birthDate'), sheet.birthDate && formatDay(sheet.birthDate, 'long'))),
    ...asked('birthPlace', field(label('birthPlace'), sheet.birthPlace)),
    ...asked('fiscalCode', field(label('fiscalCode'), sheet.fiscalCode)),
    ...asked(
      'residence',
      section(label('residence'), [
        ...field(label('address'), sheet.address),
        ...field(label('city'), formatTown(sheet)),
        ...field(label('region'), sheet.region),
      ]),
    ),
    ...source.sections.flatMap(({ title, questions }) =>
      section(
        title,
        questions.flatMap(question =>
          field(question.short ?? question.label, displayAnswer(question, source.given[question.id])),
        ),
      ),
    ),
    { heading: 'Dichiarazione' },
    'Con la firma confermo che i dati di questa scheda sono corretti e aggiornati.',
  ]
}

/** The digest of the PDF in force of a person, with its document. */
async function sheetInForce(db: DbOrTx, userId: string) {
  const [current] = await db
    .select({ id: documents.id, digest: documents.sourceDigest })
    .from(documents)
    .where(and(eq(documents.staffUserId, userId), isNull(documents.archivedAt)))
  return current
}

/** The sheet on the admin page of a person, with what moving them to the other team would change. */
export async function staffSheetDetail(
  db: DbOrTx,
  input: { profile: SheetProfile; account: SheetAccount; accountStatus: UserStatus },
): Promise<StaffSheetDetail> {
  const { profile, account } = input
  const to = profile.team === 'staff' ? 'volunteer' : 'staff'
  const [form, other, current] = await Promise.all([
    getForm(db, profile.team),
    getForm(db, to),
    sheetInForce(db, profile.userId),
  ])
  const { sheet, hidden, missing, healthQuestions } = readSheet(form, profile)
  const reserved = new Set(healthQuestions.map(question => question.id))
  // As setStaffTeam leaves it.
  const moved: SheetProfile = { ...profile, team: to, contractType: null }
  const source = sheetSource(account, other, moved)
  return {
    sheet,
    answers: joinSheetAnswers(profile),
    form: {
      sections: form.content.sections.filter(section => section.id !== FORMS[form.key].reserved),
      retired: form.content.retired,
      texts: form.content.texts,
      fields: form.content.fields,
    },
    hidden: hidden.filter(id => !reserved.has(id)),
    missing,
    move: {
      missing: readSheet(other, moved).missing,
      sendsSheet:
        inStaffArea(profile.status) &&
        input.accountStatus !== 'disabled' &&
        source.complete &&
        source.digest !== current?.digest,
    },
  }
}

/**
 * Prepares (or redoes) the PDF of the sheet once it is complete and the person is in the staff area; returns the
 * email asking to sign it. A PDF in force stays while the data is the same, signed or not. Called after the sheet
 * or the account (name, phone) is saved.
 */
export async function staffSheetDocument(
  db: DbOrTx,
  input: { userId: string; ctx: EmailContext; uploadsDir: string; actor: Actor },
): Promise<EmailMessage[]> {
  // The account's row locked: a save of the sheet and one of the account at once would both see the PDF in
  // force and both make a new one; the second one waits and reads what the first one saved.
  const [row] = await db
    .select({
      profile: staffProfiles,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      phone: users.phone,
    })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .where(eq(staffProfiles.userId, input.userId))
    .for('update', { of: users })
  if (!row) return []
  const { profile, ...account } = row
  const current = await sheetInForce(db, input.userId)
  const source = inStaffArea(profile.status) ? sheetSource(account, await getForm(db, profile.team), profile) : null
  // The same data, also while something asked since is missing: nothing new to sign.
  if (source && current?.digest === source.digest) return []
  // The PDF in force no longer matches the sheet: it goes, and a new one comes while the sheet is complete.
  if (current) await setDocumentArchived(db, { documentId: current.id, archived: true, actor: input.actor })
  if (!source?.complete) return []

  const title = `Scheda personale · ${fullName(account)}`
  const { documentId, requestIds } = await createGeneratedDocument(db, input.uploadsDir, {
    owner: { staffUserId: input.userId },
    signerId: input.userId,
    title,
    description: PREPARED,
    category: 'other',
    pdf: await textPdf(title, sheetBlocks(source), PREPARED),
    sourceDigest: source.digest,
  })
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'staff.sheet_document',
    entityType: 'user',
    entityId: input.userId,
    data: { documentId, replaced: current?.id ?? null },
    ip: input.actor.ip ?? null,
  })
  return signatureRequestEmails(db, input.ctx, requestIds)
}
