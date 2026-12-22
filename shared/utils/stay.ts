// «Diurne» and «Residenziali» (docs/spec.md 3.8): a family living within DAY_FAMILY_KM of the camp by road comes for the
// day, the others sleep there. Read from the town of the residence, never stored: a family that moves changes with it.
import { KM_FROM_CAMP } from '../content/towns'

/** Up to this many kilometres by road from the camp a family is «Diurna». */
export const DAY_FAMILY_KM = 40

export const FAMILY_STAYS = ['day', 'residential'] as const
export type FamilyStay = (typeof FAMILY_STAYS)[number]

export interface Residence {
  city: string | null
  postalCode: string | null
  province: string | null
  region: string | null
}

/** `stay` is null when the residence does not say it (no town, the town alone, or one not recognised near the camp). */
export interface CampStay {
  stay: FamilyStay | null
  /** By road, for the towns of KM_FROM_CAMP. */
  km: number | null
}

/** The provinces of KM_FROM_CAMP, by code and by the first digits of their CAP. */
const NEAR_PROVINCES = ['TA', 'BR', 'LE']
const NEAR_CAP = /^7[234]/

/** «S. Giorgio Jonico» and «San Giorgio Ionico» are the same town: no accents, signs, capitals or short forms. */
const townKey = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .replace(/\b(san|sant|santa|santo)\b/g, 's')
    .replace(/\bjonic/g, 'ionic')

const TOWNS = Object.entries(KM_FROM_CAMP).map(([name, km]) => ({ key: townKey(name), km }))

/**
 * The kilometres of a town as a family wrote it, «Marina di Maruggio» too; null if unknown. Of several names the first,
 * the province comes after («Sava (Taranto)»), then the longest («San Donato di Lecce» is not Lecce).
 */
function kmOf(city: string): number | null {
  const words = ` ${townKey(city)} `
  const [first] = TOWNS.map(town => ({ ...town, at: words.indexOf(` ${town.key} `) }))
    .filter(town => town.at >= 0)
    .sort((a, b) => a.at - b.at || b.key.length - a.key.length)
  return first?.km ?? null
}

/** Whether the residence can be in the provinces of KM_FROM_CAMP; null with the town alone, which other regions have. */
function isNear({ postalCode, province, region }: Residence): boolean | null {
  if (region && region !== 'Puglia') return false
  if (province) return NEAR_PROVINCES.includes(province)
  if (postalCode) return NEAR_CAP.test(postalCode)
  return region ? true : null
}

export function campStay(residence: Residence): CampStay {
  if (!residence.city?.trim()) return { stay: null, km: null }
  const near = isNear(residence)
  if (near === false) return { stay: 'residential', km: null }
  const km = near ? kmOf(residence.city) : null
  if (km === null) return { stay: null, km }
  return { stay: km <= DAY_FAMILY_KM ? 'day' : 'residential', km }
}
