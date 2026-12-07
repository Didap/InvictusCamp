import { releaseTextDto } from '#server/domain/releases'
import { releaseKindQuerySchema } from '#shared/schemas/releases'

/** The text of a kind of release, with the state of its releases in force (docs/spec.md 3.8). */
export default defineEventHandler(async event => {
  await requireAdmin(event, 'general', 'family')
  const { kind } = await parseQuery(event, releaseKindQuerySchema)
  return releaseTextDto(useDb(), kind)
})
