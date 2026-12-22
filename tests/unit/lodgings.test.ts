import { describe, expect, it } from 'vitest'
import { FAMILY_FORM_SECTIONS } from '../../shared/content/family-form'
import type { FormQuestion } from '../../shared/types/forms'
import type { SessionLodgingFamily } from '../../shared/types/lodgings'
import type { LodgingFeature } from '../../shared/utils/constants'
import { formQuestions } from '../../shared/utils/forms'
import {
  accommodationNeeds,
  groupByLocation,
  lodgingLine,
  lodgingWarnings,
  needsLabel,
  otherNeeds,
  sortLodgings,
  suggestLodgings,
} from '../../shared/utils/lodgings'
import type { FamilyStay } from '../../shared/utils/stay'

describe('accommodation needs', () => {
  it('keeps the options the families answered with: their ids are the first labels', () => {
    const question = formQuestions(FAMILY_FORM_SECTIONS).find(item => item.id === 'accommodationNeeds')
    expect(question?.options?.map(option => option.id)).toEqual([
      'Cucina',
      'Bagno senza barriere architettoniche',
      'Microonde',
    ])
  })

  it('reads the answer in the order of the features, ignoring what it does not know', () => {
    expect(accommodationNeeds(['Microonde', 'Altro', 'Cucina'])).toEqual(['kitchen', 'microwave'])
    expect(accommodationNeeds('Cucina')).toEqual([])
    expect(accommodationNeeds(null)).toEqual([])
    expect(accommodationNeeds(undefined)).toEqual([])
  })

  it('keeps in words what no lodging can say it has: «Altro», the options added, never «Nessuna»', () => {
    const question: FormQuestion = {
      id: 'accommodationNeeds',
      label: 'Esigenze per l’alloggio',
      type: 'multiselect',
      options: [
        { id: 'Cucina', label: 'Cucina' },
        { id: 'ground', label: 'Piano terra' },
        { id: 'none', label: 'Nessuna', alone: true },
      ],
    }
    expect(otherNeeds(['Cucina', 'ground', 'other:un ascensore'], question)).toEqual([
      'Piano terra',
      'Altro: un ascensore',
    ])
    expect(otherNeeds(['none'], question)).toEqual([])
    expect(otherNeeds(null, question)).toEqual([])
    expect(needsLabel({ needs: ['kitchen'], otherNeeds: ['Piano terra'] })).toBe('Cucina, Piano terra')
  })
})

describe('lodgings', () => {
  it('sorts by location in the order of the list, then by name with numbers in order', () => {
    const sorted = sortLodgings([
      { name: 'Villetta 10', location: 'invictus_camp' as const },
      { name: 'Appartamento 1', location: 'torricella' as const },
      { name: 'villetta 2', location: 'invictus_camp' as const },
      { name: 'Camera 1', location: 'melina' as const },
    ])
    expect(sorted.map(item => item.name)).toEqual(['Camera 1', 'Appartamento 1', 'villetta 2', 'Villetta 10'])
    expect(groupByLocation(sorted).map(group => [group.label, group.items.length])).toEqual([
      ['B&B Melina', 1],
      ['Appartamenti Torricella', 1],
      ['Alloggi Invictus Camp', 2],
    ])
  })

  it('says how a lodging is made: places, kinds of beds there are, accessibility, features', () => {
    const lodging = { beds: 5, singleBeds: 2, doubleBeds: 1, sofaBeds: 1, accessible: true, features: [] }
    expect(lodgingLine(lodging)).toBe(
      '5 posti letto (1 letto matrimoniale, 2 letti singoli, 1 divano letto) · Accessibile',
    )
    expect(lodgingLine({ ...lodging, singleBeds: 0, doubleBeds: 0, sofaBeds: 2, accessible: false })).toBe(
      '5 posti letto (2 divani letto)',
    )
    expect(lodgingLine({ ...lodging, singleBeds: 0, doubleBeds: 0, sofaBeds: 0, features: ['kitchen'] })).toBe(
      '5 posti letto · Accessibile · Cucina',
    )
  })

  it('says what does not fit: more people than beds, the needs the lodging lacks', () => {
    const villetta = { beds: 4, features: ['kitchen' as const] }
    expect(lodgingWarnings({ people: 4, needs: ['kitchen'] }, villetta)).toEqual([])
    expect(lodgingWarnings({ people: 5, needs: ['kitchen', 'accessible_bathroom', 'microwave'] }, villetta)).toEqual([
      '5 persone e 4 posti letto',
      'Manca: Bagno senza barriere, Microonde',
    ])
    expect(lodgingWarnings({ people: 2, needs: [] }, { beds: 1, features: [] })).toEqual(['2 persone e 1 posto letto'])
  })
})

describe('suggested lodgings', () => {
  const lodging = (id: string, beds: number, values: { accessible?: boolean; features?: LodgingFeature[] } = {}) => ({
    id,
    beds,
    accessible: false,
    features: [] as LodgingFeature[],
    ...values,
  })
  const family = (id: string, people: number, values: Partial<SessionLodgingFamily> = {}) => ({
    id,
    people,
    needs: [] as LodgingFeature[],
    stay: 'residential' as FamilyStay | null,
    lodgingId: null as string | null,
    ...values,
  })
  const suggest = (free: ReturnType<typeof lodging>[], families: ReturnType<typeof family>[]) =>
    Object.fromEntries([...suggestLodgings(free, families)].map(([id, { id: chosen }]) => [id, chosen]))

  it('is the smallest one with enough beds, never the same for two families', () => {
    const free = [lodging('six', 6), lodging('four', 4), lodging('three', 3)]
    expect(suggest(free, [family('rossi', 3)])).toEqual({ rossi: 'three' })
    expect(suggest(free, [family('rossi', 3), family('verdi', 3), family('neri', 5)])).toEqual({
      rossi: 'three',
      verdi: 'four',
      neri: 'six',
    })
  })

  it('keeps an accessible lodging for who needs it, and gives it no other', () => {
    const accessible = { accessible: true, features: ['accessible_bathroom' as const] }
    const free = [lodging('flat', 4, accessible), lodging('room', 5)]
    const needs = { needs: ['accessible_bathroom' as const] }
    expect(suggest(free, [family('rossi', 4), family('verdi', 2, needs)])).toEqual({ rossi: 'room', verdi: 'flat' })
    // The bathroom alone is not enough: there are barriers before it.
    expect(suggest([lodging('stairs', 4, { ...accessible, accessible: false })], [family('verdi', 2, needs)])).toEqual(
      {},
    )
    // With nothing else free, whoever fits.
    expect(suggest([lodging('flat', 4, accessible)], [family('rossi', 4)])).toEqual({ rossi: 'flat' })
  })

  it('moves a family to another lodging that fits when it finds a place for one more', () => {
    const free = [lodging('kitchen', 4, { features: ['kitchen'] }), lodging('big', 6)]
    // Rossi, placed first, would take the smallest: Verdi can only have that one.
    expect(suggest(free, [family('rossi', 4), family('verdi', 2, { needs: ['kitchen'] })])).toEqual({
      rossi: 'big',
      verdi: 'kitchen',
    })
  })

  it('has none for who has one, comes for the day, has no cards, or fits nowhere', () => {
    const free = [lodging('four', 4)]
    expect(suggest(free, [family('placed', 2, { lodgingId: 'other' })])).toEqual({})
    expect(suggest(free, [family('day', 2, { stay: 'day' })])).toEqual({})
    expect(suggest(free, [family('empty', 0)])).toEqual({})
    expect(suggest(free, [family('many', 5)])).toEqual({})
    // A town not recognised is not a reason to leave a family out.
    expect(suggest(free, [family('unknown', 2, { stay: null })])).toEqual({ unknown: 'four' })
  })
})
