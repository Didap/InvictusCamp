import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { buildSignedPdf } from '~~/server/domain/signatures'
import { staffSheetPdf, type SheetPdf, type SheetPdfCard } from '~~/server/domain/staff-sheet-pdf'

const RESIDENCE: SheetPdfCard = {
  title: 'Residenza',
  fields: [
    { label: 'Via e numero civico', value: 'Via dei Mille 4' },
    { label: 'Città', value: '74020 Maruggio (TA)' },
    { label: 'Regione', value: 'Puglia' },
  ],
}
const COLLABORATION: SheetPdfCard = {
  title: 'Dati per la collaborazione',
  fields: [
    { label: 'Taglia della maglietta', value: 'L', look: 'pill' },
    { label: 'Formula contrattuale', value: 'Collaborazione occasionale' },
  ],
}
const TITLE = 'Scheda personale · Maria Rossi'
const SHEET: SheetPdf = {
  name: 'Maria Rossi',
  team: 'staff',
  personal: [
    { label: 'Nome e cognome', value: 'Maria Rossi' },
    { label: 'Data di nascita', value: '10 dicembre 1985' },
    { label: 'Luogo di nascita', value: 'Roma' },
    { label: 'Codice fiscale', value: 'RSSMRA85T10A562S', look: 'code' },
    { label: 'Telefono', value: '+39 333 1234567' },
    { label: 'Email', value: 'maria.rossi@example.com' },
  ],
  cards: [RESIDENCE, COLLABORATION],
}
const answer = (value: string): SheetPdfCard => ({ title: 'Su di te', fields: [{ label: 'Perché?', value }] })
const pagesOf = async (sheet: Partial<SheetPdf>) =>
  (await PDFDocument.load(await staffSheetPdf(TITLE, { ...SHEET, ...sheet }))).getPageCount()

describe('the PDF of the personal sheet', () => {
  it('is one A4 page, as the template, with the title of the document', async () => {
    const pdf = await PDFDocument.load(await staffSheetPdf(TITLE, SHEET))
    expect(pdf.getPageCount()).toBe(1)
    expect(pdf.getTitle()).toBe(TITLE)
    const { width, height } = pdf.getPage(0).getSize()
    expect([Math.round(width), Math.round(height)]).toEqual([595, 842])
  })

  it('stays on one page with a long name, address and email, and without the cards nothing answers', async () => {
    const long = 'maria.antonietta.desantis@example.com'
    expect(
      await pagesOf({
        name: 'Maria Antonietta Francesca De Santis Castellaneta',
        personal: [...SHEET.personal.slice(0, 5), { label: 'Email', value: long }],
      }),
    ).toBe(1)
    expect(await pagesOf({ team: 'volunteer', cards: [] })).toBe(1)
  })

  it('goes on in the next pages with the sections of the administration and long answers', async () => {
    const short = Array.from({ length: 6 }, (_, at) => ({ ...RESIDENCE, title: `Sezione ${at}` }))
    expect(await pagesOf({ cards: [...SHEET.cards, ...short] })).toBe(2)
    expect(await pagesOf({ cards: [...SHEET.cards, answer('Ho già fatto volontariato. '.repeat(60))] })).toBe(2)
    // A word with no end, the longest answer there is, one line after the other, a title and a label out of measure.
    expect(await pagesOf({ cards: [answer('x'.repeat(4000))] })).toBeGreaterThan(1)
    expect(await pagesOf({ cards: [answer('riga\n'.repeat(800))] })).toBeGreaterThan(10)
    const label = 'Titolo molto lungo '.repeat(52)
    expect(await pagesOf({ cards: [{ title: label, fields: [{ label, value: 'Sì' }] }] })).toBeGreaterThan(1)
  })

  it('goes to the next page with a row that has no room under the head, and goes on after one out of measure', async () => {
    const label = 'Domanda molto lunga '.repeat(50)
    const personal = [{ label, value: 'Sì' }, ...SHEET.personal]
    expect(await pagesOf({ name: 'Maria Antonietta '.repeat(12), personal })).toBe(2)
    const endless = { label: label.repeat(4), value: 'Sì' }
    expect(await pagesOf({ cards: [{ title: 'Domande', fields: [endless, { label: 'Perché?', value: 'No' }] }] })).toBe(
      3,
    )
  })

  it('draws what its fonts do not have without failing, and takes the certificate of the signature', async () => {
    const pdf = await staffSheetPdf(TITLE, {
      ...SHEET,
      name: 'Łukasz Șerban Ελένη 😀',
      cards: [answer('Riga\r\n\ttab ≥ 😀')],
    })
    const signed = await buildSignedPdf(pdf, {
      documentTitle: TITLE,
      signedName: 'Maria Rossi',
      accountName: 'Maria Rossi',
      email: 'maria.rossi@example.com',
      signedAt: new Date('2027-01-10T09:05:00Z'),
      ip: null,
      userAgent: null,
      sha256: 'a'.repeat(64),
      requestId: '6f1c2a54-36a5-4c0a-9a3b-2f9b8e3d1c11',
    })
    expect((await PDFDocument.load(signed)).getPageCount()).toBe(2)
  })
})
