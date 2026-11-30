import type { H3Event } from 'h3'
import { recordView } from '../domain/document-views'

/**
 * Notes that someone opened a resource (server/domain/document-views.ts), before the answer: a second request a
 * moment later finds it. Browsers that only prefetch do not count, and a failure never keeps the resource from them.
 */
export async function noteView(event: H3Event, input: { documentId: string; userId: string }): Promise<void> {
  if (/prefetch/i.test(getRequestHeader(event, 'sec-purpose') ?? '')) return
  try {
    await recordView(useDb(), input)
  } catch (error) {
    console.error('View not recorded', input.documentId, error)
  }
}
