// The text of the release (docs/spec.md 3.8): the camp's text filled with the family, paragraph by paragraph.
import { describe, expect, it } from 'vitest'
import type { PhotoUse } from '../../shared/content/family-form'
import {
  DEFAULT_RELEASE_TEXT,
  photoUseWords,
  releaseFieldIssue,
  releaseText,
  SAMPLE_RELEASE_INPUT,
  type PhotoUseWords,
  type ReleaseInput,
  type ReleasePhotos,
} from '../../shared/content/release'
import { releaseTextSaveSchema } from '../../shared/schemas/releases'

describe('release text', () => {
  it('fills the draft with the family', () => {
    const { title, paragraphs } = releaseText(DEFAULT_RELEASE_TEXT, SAMPLE_RELEASE_INPUT)
    expect(title).toBe('Liberatoria · Famiglia Rossi')
    expect(paragraphs[0]).toMatch(/^Anna Rossi, referente della Famiglia Rossi, chiede/)
    // {componenti} alone: one line per member, in one paragraph.
    expect(paragraphs[2]).toBe(
      'Anna Rossi, data di nascita 12 apr 1985, genitore\nMarco Rossi, data di nascita 3 set 1983, genitore\nLuca Rossi, data di nascita 21 giu 2015',
    )
    // The option the family chose, with the words of the question.
    expect(paragraphs[3]).toBe(
      'Per le foto e i video realizzati durante le sessioni, Anna Rossi ha scelto «Uso privato»: vi inviamo tutte le foto condividendole anche con le altre famiglie presenti nella stessa sessione. Non le utilizziamo per fini promozionali.',
    )
    expect(paragraphs.join(' ')).not.toMatch(/[{}]/)
  })

  it('fills the fields on photos from the option, or from the two answers of before', () => {
    const body = '{componenti} {autorizzazione} | {foto} | {pubblicazione}'
    const { photoUse: _, ...family } = SAMPLE_RELEASE_INPUT as Extract<ReleaseInput, { photoUse: PhotoUse }>
    const fill = (photos: ReleasePhotos, words?: PhotoUseWords) =>
      releaseText(body.replace('{componenti} ', ''), { ...family, ...photos }, words).paragraphs[0]
    expect(fill({ photoUse: 'none' })).toMatch(/^«Nessuna foto»: eliminiamo .* \| non autorizza \| non autorizza$/)
    expect(fill({ photoUse: 'private' })).toMatch(/^«Uso privato»: .* \| autorizza \| non autorizza$/)
    expect(fill({ photoUse: 'promotional' })).toMatch(/^«Uso promozionale»: .* \| autorizza \| autorizza$/)
    expect(fill({ photoConsent: true, publicationConsent: false })).toBe(
      'di autorizzare foto e riprese video durante il soggiorno e di non autorizzare la loro pubblicazione sui canali del camp. | autorizza | non autorizza',
    )
    // The words are those of the question as the administration has it.
    const words = photoUseWords([{ id: 'private', label: 'Solo per noi', description: 'Restano tra le famiglie.' }])
    expect(fill({ photoUse: 'private' }, words)).toMatch(/^«Solo per noi»: restano tra le famiglie\. /)
    expect(photoUseWords([{ id: 'none', label: 'Niente foto' }]).none).toBe('«Niente foto».')
  })

  it('writes the names inside a sentence, keeps line breaks and drops empty paragraphs', () => {
    const body = 'Per {componenti}:\r\nprima riga\r\nseconda riga\r\n\r\n  \r\n\r\n{foto}'
    expect(releaseText(body, SAMPLE_RELEASE_INPUT).paragraphs).toEqual([
      'Per Anna Rossi, Marco Rossi e Luca Rossi:\nprima riga\nseconda riga',
      'autorizza',
    ])
  })

  it('refuses a field it cannot fill, a lone brace, a text without what the family signs for', () => {
    const fields = '{componenti}: foto {foto}, pubblicazione {pubblicazione}.'
    expect(releaseFieldIssue(DEFAULT_RELEASE_TEXT)).toBeNull()
    expect(releaseFieldIssue(`Il {referente} della {famiglia}. ${fields}`)).toBeNull()
    expect(releaseFieldIssue(`Codice fiscale: {codice_fiscale}. ${fields}`)).toMatch(
      /^\{codice_fiscale\} non si compila da solo/,
    )
    expect(releaseFieldIssue(`Foto: { foto }. ${fields}`)).toMatch(/^\{ foto \} non si compila da solo/)
    expect(releaseFieldIssue(`Firma {referente. ${fields}`)).toMatch(/parentesi graffa/)
    expect(releaseFieldIssue('Per {componenti}.')).toBe('Manca {autorizzazione}: la famiglia firma anche per questo.')
    expect(releaseFieldIssue('{componenti}: {autorizzazione}')).toBeNull()
    // A text written before the options keeps its two fields, both.
    expect(releaseFieldIssue('{componenti}: {foto}')).toBe('Manca {pubblicazione}: la famiglia firma anche per questo.')
    expect(releaseFieldIssue('{autorizzazione}')).toBe('Manca {componenti}: la famiglia firma anche per questo.')
    expect(releaseTextSaveSchema.safeParse({ revision: 0, body: `Nato a {luogo}. ${fields}` }).success).toBe(false)
    expect(releaseTextSaveSchema.safeParse({ revision: 0, body: '   ' }).success).toBe(false)
    expect(releaseTextSaveSchema.safeParse({ revision: 0, body: fields }).success).toBe(true)
  })
})
