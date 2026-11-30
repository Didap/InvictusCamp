// Who sees a resource, in words (docs/spec.md 3.6).
import { describe, expect, it } from 'vitest'
import { RESOURCE_VISIBILITIES, VISIBLE_TO } from '../../shared/utils/constants'
import { VISIBILITY_TEXT, whoSees } from '../../shared/utils/resources'

describe('who sees a resource', () => {
  it('is its visibility, then who else it is assigned to', () => {
    expect(whoSees({ visibility: 'family', audiences: ['family'] })).toEqual(['Solo famiglie'])
    expect(whoSees({ visibility: 'family', audiences: ['family', 'volunteer'] })).toEqual(['Solo famiglie', 'V-team'])
    expect(whoSees({ visibility: 'both', audiences: ['family', 'staff', 'volunteer'] })).toEqual([
      'Staff e v-team',
      'Famiglie',
    ])
    expect(whoSees({ visibility: 'staff', audiences: ['staff'] })).toEqual(['Solo staff'])
    expect(whoSees({ visibility: null, audiences: ['family'] })).toEqual(['Famiglie'])
    expect(whoSees({ visibility: null, audiences: [] })).toEqual([])
  })

  it('has its groups and its sentences for every choice', () => {
    for (const visibility of RESOURCE_VISIBILITIES) {
      expect(VISIBLE_TO[visibility].length, visibility).toBeGreaterThan(0)
      expect(Object.values(VISIBILITY_TEXT[visibility]).every(Boolean), visibility).toBe(true)
    }
  })
})
