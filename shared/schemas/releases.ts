import { z } from 'zod'
import { RELEASE_TEXT_MAX, releaseFieldIssue } from '../content/release'
import { RELEASE_KINDS } from '../utils/constants'
import { readRichText } from '../utils/rich-text'
import { zRequiredText } from './common'

const zRevision = z.number().int().min(0)

/** The reason of the 409 of a family's save that touches releases already signed (server/domain/releases.ts). */
export const SIGNED_RELEASES_REASON = 'releases_signed'
/** `?firmate=` of the family's saves: keep or redo its releases already signed that the change touches. */
export const signedReleasesQuerySchema = z.object({ firmate: z.enum(['mantieni', 'rifai']).optional() })
const zKind = z.enum(RELEASE_KINDS)

/** The formatted text of a release of its kind, kept as the editor keeps it (shared/utils/rich-text.ts). */
const zReleaseBody = zRequiredText(RELEASE_TEXT_MAX).transform(readRichText)
/** A text and its kind: the fields it holds must be those of its kind. */
const zRelease = z.object({ kind: zKind, body: zReleaseBody })
const withFields = <Schema extends typeof zRelease>(schema: Schema) =>
  schema.superRefine((values, ctx) => {
    const issue = releaseFieldIssue(values.body, values.kind)
    if (issue) ctx.addIssue({ code: 'custom', path: ['body'], message: issue })
  })

/** PUT /api/admin/release-text: the text of a kind, with the revision it was loaded at. */
export const releaseTextSaveSchema = withFields(zRelease.extend({ revision: zRevision }))
export type ReleaseTextSaveInput = z.input<typeof releaseTextSaveSchema>
export type ReleaseTextSaveValues = z.output<typeof releaseTextSaveSchema>

/** POST /api/admin/release-text/preview: a text not saved yet, to see its PDF. */
export const releasePreviewSchema = withFields(zRelease)

/** POST /api/admin/release-text/renew: the kind and the revision of the text the administration is looking at. */
export const releaseRenewSchema = z.object({ kind: zKind, revision: zRevision })

/** GET /api/admin/release-text?kind= */
export const releaseKindQuerySchema = z.object({ kind: zKind })
