// The privacy notice (docs/spec.md 3.17): the voice of DESIGN.md, sections that can be linked, and what it must name
// as the app does.
import { describe, expect, it } from 'vitest'
import { PHOTO_USE } from '#shared/content/family-form'
import { PRIVACY_INTRO, PRIVACY_SECTIONS, PRIVACY_SUMMARY, PRIVACY_UPDATED } from '#shared/content/privacy'
import type { PersonalDocumentCategory, UserRole } from '#shared/utils/constants'
import { isIsoDay } from '#shared/utils/dates'
import { ACCOUNT_ITEM, navFor } from '#shared/utils/nav'

const details = PRIVACY_SECTIONS.flatMap(section =>
  section.blocks.flatMap(block => ('details' in block ? block.details : [])),
)
const texts = [
  PRIVACY_INTRO,
  ...PRIVACY_SUMMARY,
  ...PRIVACY_SECTIONS.flatMap(section => [
    section.title,
    ...section.blocks.flatMap(block => {
      if ('heading' in block) return [block.heading]
      if ('text' in block) return [block.text]
      if ('list' in block) return block.list
      return block.details.flatMap(({ label, text, basis }) => [label, text, ...(basis ? [basis] : [])])
    }),
  ]),
]
const whole = texts.join('\n')

/** How the notice names each kind of document people upload: a new kind needs its words. */
const DOCUMENTS: Record<PersonalDocumentCategory, RegExp> = {
  medical_certificate: /certificati medici/i,
  diagnosis: /diagnosi e relazioni cliniche/i,
  id_document: /documento d’identità/i,
  health_card: /tessera sanitaria/i,
  certification: /attestati, titoli/i,
  cv: /curriculum/i,
  other: /altri documenti/i,
}

describe('privacy notice', () => {
  it('no em dashes, no exclamation marks, no straight apostrophes', () => {
    for (const text of texts) expect(text).not.toMatch(/[—!']/)
  })

  it('has a day of update and sections with an anchor of their own', () => {
    expect(isIsoDay(PRIVACY_UPDATED)).toBe(true)
    const ids = PRIVACY_SECTIONS.map(section => section.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const section of PRIVACY_SECTIONS) {
      expect(section.id).toMatch(/^[a-z]+$/)
      expect(section.blocks.length).toBeGreaterThan(0)
    }
  })

  it('names every kind of document people upload', () => {
    for (const [category, words] of Object.entries(DOCUMENTS)) expect(whole, category).toMatch(words)
  })

  it('is where the question on photos leads, and explains each of its choices', () => {
    const section = PRIVACY_SECTIONS.find(({ id }) => PHOTO_USE.link!.url === `/privacy#${id}`)
    expect(section).toBeDefined()
    const labels = section!.blocks.flatMap(block => ('details' in block ? block.details.map(({ label }) => label) : []))
    expect(labels).toEqual(PHOTO_USE.options!.map(({ label }) => label))
    for (const { label, text } of details) expect(text, label).toBeTruthy()
  })

  it('names the pages as the menu and the notice do', () => {
    const roles: UserRole[] = ['admin', 'family', 'staff']
    const names = new Set([
      ...roles.flatMap(role => navFor(role, true).flat()).map(item => item.label),
      ACCOUNT_ITEM.label,
      ...PRIVACY_SECTIONS.map(section => section.title),
    ])
    for (const [, name] of whole.matchAll(/«([^»]+)»/g)) expect(names, name).toContain(name)
  })
})
