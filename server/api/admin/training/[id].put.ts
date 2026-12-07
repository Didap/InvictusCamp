import { trainingOptionSchema } from '#shared/schemas/staff'
import { updateTrainingOption } from '../../../domain/training'

/** Changes the title, the description or the date of a training: the interests stay. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'training')
  const id = requireUuidParam(event, 'id')
  const input = await parseBody(event, trainingOptionSchema)
  await useDb().transaction(tx => updateTrainingOption(tx, id, input, { userId: admin.id, ip: clientIp(event) }))
  return { ok: true }
})
