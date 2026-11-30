import type { MyResource } from '#shared/types/documents'
import { myResources } from '../../../domain/staff-resources'

/** «Risorse» of the person's team: the documents and links to read and accept, and those to consult. */
export default defineEventHandler(async (event): Promise<MyResource[]> => {
  const { user } = await requireStaff(event)
  return myResources(useDb(), user)
})
