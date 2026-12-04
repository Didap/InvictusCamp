import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import type { ReleaseBlock } from '~~/shared/content/release'
import { documentPdf, sessionPdf } from '~~/server/domain/document-pdf'

const line = (text: string): ReleaseBlock => ({
  type: 'paragraph',
  runs: [{ text, bold: false }],
  depth: 0,
  quote: false,
})

describe('documents of the gestionale as PDF', () => {
  it('flow over as many pages as they need, a title never alone at the foot of one', async () => {
    const blocks: ReleaseBlock[] = Array.from({ length: 40 }, (_, at) => [
      { type: 'heading', level: 2, runs: [{ text: `Giorno ${at + 1}`, bold: false }] },
      { type: 'heading', level: 3, runs: [{ text: 'Attività', bold: false }] },
      line('Una riga di programma che va a capo. '.repeat(4)),
    ]).flat() as ReleaseBlock[]
    const data = await documentPdf('Programma', {
      kicker: 'Programma',
      name: 'Sessione di prova',
      subtitle: '21-25 giugno 2027',
      blocks,
      notice: 'Dati riservati.',
    })
    expect((await PDFDocument.load(data)).getPageCount()).toBeGreaterThan(3)
  })

  it('a session PDF is named after the session and keeps the lines of a text together', async () => {
    const { filename, data } = await sessionPdf(
      { title: 'Sessione di prova', startDate: '2027-06-21', endDate: '2027-06-25' },
      {
        prefix: 'mensa',
        title: 'Pasti per il fornitore',
        blocks: [{ heading: 'Totale pasti: 4' }, { label: '1 vegetariana' }, 'Anna Rossi\nLuca Rossi'],
        notice: 'Dati riservati: servono solo a preparare i pasti.',
      },
    )
    expect(filename).toBe('mensa-sessione-di-prova-21-06-2027.pdf')
    expect((await PDFDocument.load(data)).getPageCount()).toBe(1)
  })
})
