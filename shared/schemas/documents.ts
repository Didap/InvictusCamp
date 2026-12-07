import { z } from 'zod'
import {
  DOCUMENT_AREAS,
  DOCUMENT_CATEGORIES,
  RELEASE_APPROVAL_IDS,
  RESOURCE_VISIBILITIES,
  STAFF_RESOURCE_MODES,
  STAFF_TEAMS,
} from '../utils/constants'
import { zIsoDay, zRequiredText, zText, zUuid, zWebAddress } from './common'

/** Who sees a resource: the teams, or (null) only who it is assigned to. Chosen each time: it has no default. */
const zVisibility = z.enum(RESOURCE_VISIBILITIES, { error: 'Scegli chi la vede' }).nullable()

/** The details of a resource: the upload form of a PDF (with the file) and the edit form. */
export const documentFieldsSchema = z.object({
  title: zRequiredText(200),
  category: z.enum(DOCUMENT_CATEGORIES, { error: 'Scegli una categoria' }),
  description: zText(2000).optional(),
  requiresSignature: z.boolean(),
  sessionId: zUuid.nullable().optional(),
})
export type DocumentFieldsInput = z.infer<typeof documentFieldsSchema>

/**
 * The area of a resource only for who it is assigned to, when who makes it has the general area or both Famiglie and
 * V-team (server/domain/admin-areas.ts, newDocumentArea); changed later only by the general area.
 */
const zDocumentArea = z.enum(DOCUMENT_AREAS, { error: 'Scegli l’area della risorsa' })

/** The same fields as they arrive in the multipart upload (every value is a string), with who sees the resource. */
export const documentUploadFieldsSchema = documentFieldsSchema.extend({
  area: z
    .union([zDocumentArea, z.literal('')])
    .optional()
    .transform(v => v || null),
  visibility: z
    .enum(['', ...RESOURCE_VISIBILITIES], { error: 'Scegli chi la vede' })
    .transform(v => (v === '' ? null : v)),
  requiresSignature: z
    .enum(['true', 'false'], { error: 'Indica se il documento va firmato' })
    .transform(v => v === 'true'),
  sessionId: z
    .union([zUuid, z.literal('')])
    .optional()
    .transform(v => v || null),
})

/** POST /api/admin/documents/link: a link, always to read and never to sign. */
export const documentLinkSchema = documentFieldsSchema
  .omit({ requiresSignature: true })
  .extend({ url: zWebAddress, visibility: zVisibility, area: zDocumentArea.nullable().optional() })
export type DocumentLinkInput = z.infer<typeof documentLinkSchema>

/**
 * PATCH /api/admin/documents/:id. "Da firmare", and the address of a link, change only while nobody has signed or
 * read it. Who sees it changes with PUT .../staff-resource, which asks and cancels.
 */
export const documentUpdateSchema = documentFieldsSchema.extend({
  description: zText(2000).nullable().optional(),
  url: zWebAddress.optional(),
  area: zDocumentArea.optional(),
})
export type DocumentUpdateInput = z.infer<typeof documentUpdateSchema>

/** POST /api/admin/documents/:id/archive */
export const documentArchiveSchema = z.object({ archived: z.boolean() })

export const assignTargetSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('users'),
    userIds: z.array(zUuid).min(1, { error: 'Scegli almeno una persona' }).max(1000),
  }),
  z.object({ type: z.literal('all_families') }),
  z.object({ type: z.literal('all_staff'), teams: z.array(z.enum(STAFF_TEAMS)).min(1).optional() }),
  z.object({ type: z.literal('session_families'), sessionId: zUuid }),
  z.object({
    type: z.literal('session_staff'),
    sessionId: zUuid,
    teams: z.array(z.enum(STAFF_TEAMS)).min(1).optional(),
  }),
])

/** POST /api/admin/documents/:id/assign; `dryRun` only counts (the numbers of the confirmation). */
export const assignSchema = z.object({
  target: assignTargetSchema,
  dueDate: zIsoDay.nullable().optional(),
  dryRun: z.boolean().optional(),
})
export type AssignInput = z.infer<typeof assignSchema>

/** PUT /api/admin/documents/:id/staff-resource: in the «Risorse» of which teams and how, or in nobody's. */
export const staffResourceSchema = z
  .object({
    visibility: zVisibility,
    mode: z.enum(STAFF_RESOURCE_MODES).nullable(),
    dryRun: z.boolean().optional(),
  })
  .refine(value => (value.visibility === null) === (value.mode === null), {
    error: 'Chi vede la risorsa e come vanno insieme',
  })

/** A checkbox that must be ticked before signing or confirming the reading. */
export const zReadConsent = z
  .boolean()
  .refine(value => value === true, { error: 'Spunta la casella per confermare di aver letto il documento' })

/** The typed name that signs the document. */
export const zSignedName = z
  .string()
  .trim()
  .min(3, { error: 'Scrivi il tuo nome e cognome' })
  .max(200, { error: 'Al massimo 200 caratteri' })

export const zSignatureCode = z
  .string()
  .trim()
  .regex(/^\d{6}$/, { error: 'Il codice ha 6 cifre' })

/** POST /api/signatures/:id/sign */
export const signSchema = z.object({
  consent: zReadConsent,
  name: zSignedName,
  code: zSignatureCode,
  /** Of a release: the boxes ticked before the code, all of them (server/domain/signatures.ts). */
  approvals: z.array(z.enum(RELEASE_APPROVAL_IDS)).max(RELEASE_APPROVAL_IDS.length).optional(),
})
export type SignInput = z.infer<typeof signSchema>

/** POST /api/signatures/:id/read: a document to read, confirmed without a code. */
export const readConfirmSchema = z.object({ consent: zReadConsent })

/** GET /api/admin/documents */
export const documentListQuerySchema = z.object({ sessionId: zUuid.optional() })

/** GET /api/admin/signatures */
export const userSignaturesQuerySchema = z.object({ userId: zUuid })

/** The token of the link of who signs without an account (`/firma/:id?t=`), on the signing endpoints. */
export const signatureLinkQuerySchema = z.object({ t: z.string().max(200).optional() })
