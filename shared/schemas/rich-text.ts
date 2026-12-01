// The formatted texts of a form (shared/utils/rich-text.ts). Apart from common.ts, which every page loads.
import { z } from 'zod'
import { storable } from '../utils/plain'
import { readRichText, richTextContent } from '../utils/rich-text'

/** A formatted text, as shared/utils/rich-text.ts keeps it: anything else in it goes. */
export const zRichText = (max: number) =>
  z.string().max(max, { error: 'Il testo è troppo lungo' }).overwrite(storable).overwrite(readRichText)

export const zRequiredRichText = (max: number) =>
  zRichText(max).refine(html => richTextContent(html).trim() !== '', { error: 'Campo obbligatorio' })
