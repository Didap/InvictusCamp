// «Diurne» and «Residenziali» (shared/utils/stay.ts): from the town of the residence, as the families write it.
import { describe, expect, it } from 'vitest'
import { KM_FROM_CAMP } from '../../shared/content/towns'
import { campStay, type Residence } from '../../shared/utils/stay'

const stayOf = (city: string | null, values: Partial<Residence> = {}) =>
  campStay({ city, postalCode: null, province: null, region: 'Puglia', ...values }).stay

describe('campStay', () => {
  it('has every comune of the three provinces around the camp', () => {
    expect(Object.keys(KM_FROM_CAMP)).toHaveLength(147)
    expect(KM_FROM_CAMP.Maruggio).toBe(0)
  })

  it('is diurna up to 40 km by road, residenziale beyond', () => {
    expect(campStay({ city: 'Manduria', postalCode: '74024', province: 'TA', region: 'Puglia' })).toEqual({
      stay: 'day',
      km: 11.3,
    })
    expect(stayOf('Guagnano')).toBe('day')
    // Just over: 40.2 and 41.1 km.
    expect(stayOf('Villa Castelli')).toBe('residential')
    expect(stayOf('Taranto')).toBe('residential')
    expect(stayOf('Lecce')).toBe('residential')
  })

  it('reads the town however it is written', () => {
    for (const city of ['SAVA', ' sava ', 'Sava (TA)', 'S. Giorgio Jonico', 'San Giorgio Ionico', 'Marina di Maruggio'])
      expect(stayOf(city), city).toBe('day')
    expect(stayOf('Torre S. Susanna')).toBe('day')
    // The province after the town, in full: Taranto and Brindisi are beyond.
    for (const city of ['Sava (Taranto)', 'Sava, Taranto', 'Oria (Brindisi)']) expect(stayOf(city), city).toBe('day')
    expect(stayOf('Talsano (Taranto)')).toBe('residential')
    expect(stayOf('San Donato di Lecce')).toBe('residential')
  })

  it('is residenziale anywhere else, whatever the name of the town', () => {
    expect(stayOf('Milano', { region: 'Lombardia' })).toBe('residential')
    expect(stayOf('Torricella', { region: 'Abruzzo' })).toBe('residential')
    expect(stayOf('Bari', { province: 'BA' })).toBe('residential')
    expect(stayOf('Bari', { postalCode: '70121' })).toBe('residential')
  })

  it('does not guess: no town, or one not recognised near the camp', () => {
    expect(stayOf(null)).toBeNull()
    expect(stayOf('  ')).toBeNull()
    expect(stayOf('Campomarino', { province: 'TA' })).toBeNull()
    expect(stayOf('Savva', { postalCode: '74028' })).toBeNull()
    // The town alone: this one is in Abruzzo.
    expect(stayOf('Torricella Peligna', { region: null })).toBeNull()
  })
})
