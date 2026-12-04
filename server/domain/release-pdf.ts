// The release of a person as a PDF (docs/spec.md 3.8): a document of the gestionale (document-pdf.ts) with the name
// of who takes part in the head and the text of the Fondazione filled with the data. Explicit imports only.
import type { ReleaseBlock } from '../../shared/content/release'
import { documentPdf } from './document-pdf'

export function releasePdf(
  title: string,
  release: { name: string; subtitle: string; blocks: ReleaseBlock[] },
): Promise<Uint8Array> {
  return documentPdf(title, { kicker: 'Liberatoria', ...release })
}
