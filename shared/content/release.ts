// The release (liberatoria) of a family (docs/spec.md 3.8): the camp's text, edited from
// /admin/famiglie/liberatoria (table release_texts; until the first save the draft below), filled with the
// family's cards and its answers in «Dati della famiglia», signed in Documenti. No health data: no field
// carries any.
import type { FormOption } from '../types/forms'
import { enumLabel, type MemberRelationship } from '../utils/constants'
import { andList, formatDay } from '../utils/format'
import { textFields, textParagraphs } from '../utils/plain-text'
import { PHOTO_USE, type PhotoUse } from './family-form'

/** What the family allows of its photos: the option it chose, or its answers to the two questions of before. */
export type ReleasePhotos = { photoUse: PhotoUse } | { photoConsent: boolean; publicationConsent: boolean }

export type ReleaseInput = {
  familyName: string
  /** Who signs: the holder of the family's account. */
  referent: string
  members: { name: string; birthDate: string | null; relationship: MemberRelationship | null }[]
} & ReleasePhotos

/** The words of each option, as the question has them now: part of the text of the release, not of the family's data. */
export type PhotoUseWords = Record<PhotoUse, string>

const RELEASE_FIELDS = ['famiglia', 'referente', 'componenti', 'autorizzazione', 'foto', 'pubblicazione'] as const
type ReleaseField = (typeof RELEASE_FIELDS)[number]

export const RELEASE_TEXT_MAX = 20_000

/** The help under the text in the editor. */
export const RELEASE_FIELDS_HELP =
  'Si compilano da soli per ogni famiglia: {famiglia}, {referente} (chi firma: chi ha l’account della famiglia) e {autorizzazione} (l’opzione scelta su foto e video, con le sue parole: «Uso privato»: …). {componenti} da solo in un paragrafo diventa l’elenco dei componenti con data di nascita e parentela; dentro una frase, i loro nomi. {componenti} e {autorizzazione} devono esserci; al posto di {autorizzazione} valgono ancora {foto} e {pubblicazione} («autorizza» o «non autorizza»). Una riga vuota separa i paragrafi.'

/** The draft the families sign until the camp saves its own text. */
export const DEFAULT_RELEASE_TEXT = `{referente}, referente della {famiglia}, chiede la partecipazione alle attività di Invictus Camp per sé e per le persone indicate di seguito, e dichiara di aver letto il regolamento del camp.

Componenti del nucleo familiare:

{componenti}

Per le foto e i video realizzati durante le sessioni, {referente} ha scelto {autorizzazione}

Dichiara di aver ricevuto l’informativa sul trattamento dei dati personali ai sensi del Regolamento UE 2016/679.`

/** The family the editor's preview fills the text with. */
export const SAMPLE_RELEASE_INPUT: ReleaseInput = {
  familyName: 'Famiglia Rossi',
  referent: 'Anna Rossi',
  members: [
    { name: 'Anna Rossi', birthDate: '1985-04-12', relationship: 'parent' },
    { name: 'Marco Rossi', birthDate: '1983-09-03', relationship: 'parent' },
    { name: 'Luca Rossi', birthDate: '2015-06-21', relationship: null },
  ],
  photoUse: 'private',
}

/** The words of the options of the question on photos: its label, then what it means. */
export function photoUseWords(options: readonly FormOption[] | undefined): PhotoUseWords {
  return Object.fromEntries(
    PHOTO_USE.options!.map(({ id, ...code }) => {
      const { label, description } = options?.find(option => option.id === id) ?? code
      return [id, `«${label}»${description ? `: ${description.charAt(0).toLowerCase()}${description.slice(1)}` : '.'}`]
    }),
  ) as PhotoUseWords
}

const fields = textFields(RELEASE_FIELDS)
/** Anything in braces on one line, written well or not: "{ foto }", "{data-nascita}", "{}". */
const BRACED = /\{[^{}\n]*\}/g

/**
 * What stops the text from being a release, or null: a field in braces it cannot fill ("{cognome}",
 * "{ foto }"), a brace left alone, a required field missing.
 */
export function releaseFieldIssue(body: string): string | null {
  for (const [field] of body.matchAll(BRACED)) {
    if (!fields.isField(field.slice(1, -1))) return fields.unknown(field)
  }
  if (/[{}]/.test(body.replace(BRACED, ''))) {
    return 'C’è una parentesi graffa aperta o chiusa da sola: le graffe servono solo per i campi, come {famiglia}.'
  }
  // What the family signs for: who comes and what they allowed, with the new field or with the two of before.
  const has = (name: ReleaseField) => body.includes(`{${name}}`)
  const photos: ReleaseField[] = has('foto') || has('pubblicazione') ? ['foto', 'pubblicazione'] : ['autorizzazione']
  const missing = (['componenti', ...(has('autorizzazione') ? [] : photos)] as ReleaseField[]).filter(
    name => !has(name),
  )
  if (!missing.length) return null
  return `${missing.length === 1 ? 'Manca' : 'Mancano'} ${andList(missing.map(name => `{${name}}`))}: la famiglia firma anche per questo.`
}

const consent = (given: boolean) => (given ? 'autorizza' : 'non autorizza')

/** The three fields on photos: the words of the option, and the two of the texts written before it. */
function photoFields(input: ReleaseInput, words: PhotoUseWords): Pick<Record<ReleaseField, string>, PhotoField> {
  if ('photoUse' in input) {
    return {
      autorizzazione: words[input.photoUse],
      foto: consent(input.photoUse !== 'none'),
      pubblicazione: consent(input.photoUse === 'promotional'),
    }
  }
  // Answered before the options: what they said then, in a sentence.
  const { photoConsent, publicationConsent } = input
  const infinitive = (given: boolean) => (given ? 'autorizzare' : 'non autorizzare')
  return {
    autorizzazione: `di ${infinitive(photoConsent)} foto e riprese video durante il soggiorno e di ${infinitive(publicationConsent)} la loro pubblicazione sui canali del camp.`,
    foto: consent(photoConsent),
    pubblicazione: consent(publicationConsent),
  }
}
type PhotoField = 'autorizzazione' | 'foto' | 'pubblicazione'

function memberLine(member: ReleaseInput['members'][number]): string {
  return [
    member.name,
    member.birthDate ? `data di nascita ${formatDay(member.birthDate)}` : null,
    member.relationship ? enumLabel('memberRelationship', member.relationship).toLowerCase() : null,
  ]
    .filter(Boolean)
    .join(', ')
}

/**
 * Title and paragraphs of the release: blank lines separate the paragraphs, a line break stays one. The same
 * text and input give the same result (its digest says when to redo the release).
 */
export function releaseText(
  body: string,
  input: ReleaseInput,
  words: PhotoUseWords = photoUseWords(PHOTO_USE.options),
): { title: string; paragraphs: string[] } {
  const values: Record<ReleaseField, string> = {
    famiglia: input.familyName,
    referente: input.referent,
    componenti: andList(input.members.map(member => member.name)),
    ...photoFields(input, words),
  }
  return {
    title: `Liberatoria · ${input.familyName}`,
    paragraphs: textParagraphs(body)
      .map(paragraph =>
        paragraph === '{componenti}' ? input.members.map(memberLine).join('\n') : fields.fill(paragraph, values),
      )
      .filter(Boolean),
  }
}
