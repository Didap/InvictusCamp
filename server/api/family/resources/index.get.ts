import type { MyStaffResource } from '#shared/types/documents'
import { myResources } from '../../../domain/staff-resources'

/** «Risorse» of the families: the documents and links to read and accept, and those to consult. */
export default defineEventHandler(async (event): Promise<MyStaffResource[]> => {
  const { user } = await requireFamily(event)
  return myResources(useDb(), user)
})
