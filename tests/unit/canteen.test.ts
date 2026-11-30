// The canteen summary of a session (docs/spec.md 3.14): totals, needs with names, the text for the supplier.
import { describe, expect, it } from 'vitest'
import type { FormOption, FormSection } from '../../shared/types/forms'
import { canteenLists, canteenSummary, canteenText, canteenWho } from '../../shared/utils/canteen'

describe('canteen', () => {
  const people = [
    { name: 'Sara Bianchi', info: { allergies: ['milk', 'gluten'] }, foodSelectivity: null },
    {
      name: 'Anna Rossi',
      info: { allergies: ['milk'], diet: 'vegetarian', notes: 'Porta il suo pane' },
      foodSelectivity: null,
    },
    { name: 'Matteo Rossi', info: null, foodSelectivity: 'Solo cibi frullati' },
    { name: 'Luca Verdi', info: null, foodSelectivity: null },
  ]

  it('counts everyone and lists each need with its people, in the order of the lists', () => {
    const summary = canteenSummary(people)
    expect(summary.total).toBe(4)
    expect(summary.needs).toEqual([
      { label: 'senza glutine', people: ['Sara Bianchi'] },
      { label: 'senza lattosio', people: ['Anna Rossi', 'Sara Bianchi'] },
      { label: 'vegetariana', people: ['Anna Rossi'] },
    ])
    expect(summary.notes).toEqual([
      { name: 'Anna Rossi', text: 'Porta il suo pane' },
      { name: 'Matteo Rossi', text: 'Selettività alimentare: Solo cibi frullati' },
    ])
  })

  it('does not take «Nessuna allergia» for a need', () => {
    const lists = canteenLists([
      {
        id: 'info',
        title: 'Info',
        questions: [
          {
            id: 'allergies',
            label: 'Allergie',
            type: 'multiselect',
            options: [
              { id: 'kiwi', label: 'Kiwi' },
              { id: 'no', label: 'Nessuna allergia', alone: true },
            ],
          },
        ],
      },
    ])
    const eats = (name: string, allergies: string[]) => ({ name, info: { allergies }, foodSelectivity: null, lists })
    expect(canteenSummary([eats('Anna', ['no']), eats('Luca', ['kiwi'])]).needs).toEqual([
      { label: 'Kiwi', people: ['Luca'] },
    ])
  })

  it('says who eats, by group', () => {
    const groups = { families: 12, familyPeople: 60, staff: 10, volunteers: 2, withoutCards: [] }
    expect(canteenWho(groups)).toBe('60 di 12 famiglie, 10 dello staff e 2 del v-team')
    expect(canteenWho({ ...groups, families: 0, familyPeople: 0, volunteers: 0 })).toBe('10 dello staff')
    expect(canteenWho({ ...groups, families: 0, staff: 0, volunteers: 0, withoutCards: ['Famiglia Neri'] })).toBe(
      'nessuno',
    )
  })

  it('writes the text for the supplier', () => {
    const text = canteenText({
      session: { title: 'Sessione 9', startDate: '2027-06-21', endDate: '2027-06-25' },
      ...canteenSummary(people),
      families: 1,
      familyPeople: 3,
      staff: 0,
      volunteers: 1,
      withoutCards: ['Famiglia Neri', 'Famiglia Gialli'],
    })
    expect(text).toContain('Totale pasti 4 (persone a ogni pasto: 3 di 1 famiglia e 1 del v-team) di cui:')
    // How many families are still missing, not who.
    expect(text).toContain('2 famiglie non hanno ancora indicato i componenti e non sono nel totale.')
    expect(text).not.toContain('Neri')
    expect(text).toContain('2 senza lattosio (Anna Rossi, Sara Bianchi)')
    expect(text).toContain('Matteo Rossi: Selettività alimentare: Solo cibi frullati')
  })

  it('reads each person with the lists of the form they filled in', () => {
    const lists = (options: FormOption[]) => {
      const sections: FormSection[] = [
        { id: 's', title: 'S', questions: [{ id: 'allergies', label: 'A', type: 'multiselect', options }] },
      ]
      return canteenLists(sections)
    }
    const staff = lists([{ id: 'kiwi', label: 'Kiwi' }])
    const volunteers = lists([{ id: 'milk', label: 'Latte', canteen: 'niente latte' }])
    const { needs } = canteenSummary([
      { name: 'Anna', info: { allergies: ['kiwi', 'milk'] }, foodSelectivity: null, lists: staff },
      { name: 'Bruno', info: { allergies: ['kiwi', 'milk'] }, foodSelectivity: null, lists: volunteers },
    ])
    const who = (label: string) => needs.find(need => need.label === label)?.people
    expect([who('Kiwi'), who('senza lattosio'), who('niente latte')]).toEqual([['Anna'], ['Anna'], ['Bruno']])
  })
})
