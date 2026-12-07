import { releaseFile } from '#server/domain/releases'
import { SAMPLE_RELEASE_INPUTS } from '#shared/content/release'
import { releasePreviewSchema } from '#shared/schemas/releases'

/** The PDF of a text not saved yet, filled with the people of the example: the preview of the editor. */
export default defineEventHandler(async event => {
  await requireAdmin(event, 'general', 'family')
  const { kind, body } = await parseBody(event, releasePreviewSchema)
  const data = Buffer.from(await releaseFile(body, SAMPLE_RELEASE_INPUTS[kind]))
  setFileHeaders(event, { filename: 'Anteprima liberatoria.pdf', type: 'application/pdf', length: data.byteLength })
  return data
})
