// The texts of the releases (shared/content/release.ts): the fields each kind needs, and the blocks a text becomes
// for one person, which the PDF draws.
import { describe, expect, it } from 'vitest'
import {
  releaseBlocks,
  releaseFieldIssue,
  SAMPLE_RELEASE_INPUTS,
  type ReleaseBlock,
} from '../../shared/content/release'
import { DEFAULT_RELEASE_TEXTS } from '../../shared/content/release-texts'

const ADULT_FIELDS =
  '<p>{firmatario}</p><p>{contatti}</p><p>{consenso_salute} s</p><p>{uso_esterno} a</p><p>{uso_interno} b</p><p>{nessun_uso} c</p>'
const ofType = <Type extends ReleaseBlock['type']>(blocks: ReleaseBlock[], type: Type) =>
  blocks.filter((block): block is Extract<ReleaseBlock, { type: Type }> => block.type === type)
const words = (block: { runs: { text: string }[] }) => block.runs.map(run => run.text).join('')

describe('release text', () => {
  it('accepts the texts of the Fondazione and asks each kind its fields', () => {
    expect(releaseFieldIssue(DEFAULT_RELEASE_TEXTS.adult, 'adult')).toBeNull()
    expect(releaseFieldIssue(DEFAULT_RELEASE_TEXTS.guardian, 'guardian')).toBeNull()
    expect(releaseFieldIssue(ADULT_FIELDS, 'adult')).toBeNull()
    expect(releaseFieldIssue(ADULT_FIELDS, 'guardian')).toBe(
      'Manca {partecipante}: la liberatoria li compila per ogni persona.',
    )
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>{partecipante}</p>`, 'adult')).toMatch(/^\{partecipante\} c’è solo/)
    expect(releaseFieldIssue('<p>{firmatario}</p>', 'adult')).toBe(
      'Mancano {contatti}, {consenso_salute}, {uso_esterno}, {uso_interno} e {nessun_uso}: la liberatoria li compila per ogni persona.',
    )
  })

  it('refuses a field it cannot fill or out of its place', () => {
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>{cognome}</p>`, 'adult')).toMatch(/^\{cognome\} non si compila da solo/)
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>Firma {ente</p>`, 'adult')).toMatch(/parentesi graffa/)
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>Ente: {ente}</p>`, 'adult')).toBe(
      '{ente} va da solo in un paragrafo: diventa una tabella.',
    )
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>Sì {casella}</p>`, 'adult')).toBe(
      '{casella} va all’inizio di un paragrafo.',
    )
    expect(releaseFieldIssue(`${ADULT_FIELDS}<h2>{ente}</h2>`, 'adult')).toBe(
      '{ente} va da solo in un paragrafo: diventa una tabella.',
    )
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>{ente}<br>Dati</p>`, 'adult')).toBe(
      '{ente} va da solo in un paragrafo: diventa una tabella.',
    )
    expect(releaseFieldIssue(`${ADULT_FIELDS}<p>{casella} uno<br>{casella} due</p>`, 'adult')).toBe(
      '{casella} va all’inizio di un paragrafo.',
    )
    // A box in an item of a list is at the start of its line.
    expect(
      releaseFieldIssue(`${ADULT_FIELDS}<ul><li><p>{casella} <strong>DICHIARA</strong></p></li></ul>`, 'adult'),
    ).toBeNull()
  })
})

describe('release blocks', () => {
  it('fill the tables, tick the boxes by the choice on photos, pair the lines to sign', () => {
    const input = SAMPLE_RELEASE_INPUTS.guardian
    const blocks = releaseBlocks(DEFAULT_RELEASE_TEXTS.guardian, input)
    const [signer, participant] = ofType(blocks, 'table')
    expect(signer!.rows).toContainEqual({ label: 'Codice fiscale', value: input.signer.fiscalCode })
    expect(signer!.rows).toContainEqual({ label: 'Data di nascita', value: '12 aprile 1985' })
    expect(participant!.rows.map(row => row.value)).toEqual([
      'Luca Rossi',
      '21 giugno 2015',
      'Taranto',
      'RSSLCU15H21L049Y',
    ])
    const contacts = ofType(blocks, 'table').find(table => table.rows[0]?.label === 'Contatto di emergenza 1')
    expect(contacts!.rows).toEqual([{ label: 'Contatto di emergenza 1', value: 'Marco Rossi, tel. +39 333 765 4321' }])

    // Every declaration ticked; of the three options on photos, only the family's («promotional»); the consent on
    // health data as the family gave it.
    const boxes = ofType(blocks, 'box')
    const photos = boxes.filter(box => /UTILIZZO|NON AUTORIZZO/.test(words(box)))
    expect(photos.map(box => box.checked)).toEqual([true, false, false])
    const health = boxes.find(box => words(box).startsWith('ACCONSENTO ESPLICITAMENTE'))!
    expect(health.checked).toBe(true)
    expect(boxes.filter(box => !photos.includes(box)).every(box => box.checked)).toBe(true)
    const withoutConsent = releaseBlocks(DEFAULT_RELEASE_TEXTS.guardian, { ...input, healthConsent: false })
    expect(ofType(withoutConsent, 'box').find(box => words(box).startsWith('ACCONSENTO ESPLICITAMENTE'))!.checked).toBe(
      false,
    )
    expect(words(photos[0]!)).toMatch(/^AUTORIZZO UTILIZZO ESTERNO/)

    const signs = ofType(blocks, 'sign').map(sign => sign.label)
    expect(signs.at(-2)).toBe('Luogo e data')
    expect(signs.at(-1)).toBe('Seconda firma del genitore/tutore/esercente la responsabilità genitoriale')
    expect(JSON.stringify(blocks)).not.toMatch(/\{[a-z_]+\}/)
  })

  it('keep titles, bold words and the markers of lists', () => {
    const blocks = releaseBlocks(
      '<h2>1. Ente</h2><p>Il <strong>sottoscritto</strong> dichiara:</p><ol><li><p>primo</p></li><li><p>secondo</p></li></ol><ul><li>voce</li></ul>',
      SAMPLE_RELEASE_INPUTS.adult,
    )
    expect(blocks[0]).toEqual({ type: 'heading', level: 2, runs: [{ text: '1. Ente', bold: false }] })
    expect(blocks[1]).toMatchObject({
      type: 'paragraph',
      runs: [
        { text: 'Il ', bold: false },
        { text: 'sottoscritto', bold: true },
        { text: ' dichiara:', bold: false },
      ],
    })
    expect(blocks.slice(2).map(block => (block.type === 'paragraph' ? [block.marker, block.depth] : null))).toEqual([
      ['1.', 1],
      ['2.', 1],
      ['•', 1],
    ])
  })
})
