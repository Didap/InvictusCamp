// Who sees a resource, in words (docs/spec.md 3.6).
import { describe, expect, it } from 'vitest'
import { RESOURCE_VISIBILITIES, VISIBLE_TO } from '../../shared/utils/constants'
import { VISIBILITY_TEXT, forWhom } from '../../shared/utils/resources'

describe('who sees a resource', () => {
  it('is its groups in a few words, the first one capitalised', () => {
    expect(forWhom(['family'])).toBe('Famiglie')
    expect(forWhom(['volunteer'])).toBe('V-team')
    expect(forWhom(['staff', 'volunteer'])).toBe('Staff e v-team')
    expect(forWhom(['family', 'staff'])).toBe('Famiglie e staff')
    expect(forWhom(['volunteer', 'staff', 'family'])).toBe('Famiglie, staff e v-team')
    expect(forWhom([])).toBe('')
  })

  it('has its groups and its sentences for every choice', () => {
    for (const visibility of RESOURCE_VISIBILITIES) {
      expect(VISIBLE_TO[visibility].length, visibility).toBeGreaterThan(0)
      expect(Object.values(VISIBILITY_TEXT[visibility]).every(Boolean), visibility).toBe(true)
    }
  })
})
