// The answers of a family to the end-of-session questionnaire. Not in feedback.ts, which
// scripts/import-feedback.mjs loads with zod as its only import.
import { z } from 'zod'
import { zFormAnswers } from './questionnaires'

/**
 * POST /api/family/feedback/:sessionId: the votes of the activities by label, the answers to the questions by
 * id. Which ones the session has, and that something is filled in, the domain checks (server/domain/feedback.ts).
 */
export const feedbackAnswerSchema = z.object({
  votes: z.record(z.string().trim().min(1).max(200), z.number().int().min(1).max(5)),
  answers: zFormAnswers,
  /** The revision of the form the answers are for: another one means it changed meanwhile (409). */
  formRevision: z.number().int().min(0).optional(),
})
export type FeedbackAnswerInput = z.infer<typeof feedbackAnswerSchema>
