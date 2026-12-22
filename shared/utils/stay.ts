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

/** `stay` is null when the residence does not say it (no town, or one not recognised near the camp). */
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

/** The longest names first: «San Donato di Lecce» is not Lecce. */
const TOWNS = Object.entries(KM_FROM_CAMP)
  .map(([name, km]) => ({ key: townKey(name), km }))
  .sort((a, b) => b.key.length - a.key.length)

/** The kilometres of a town as a family wrote it, «Marina di Maruggio» and «Maruggio (TA)» too; null if unknown. */
function kmOf(city: string): number | null {
  const words = ` ${townKey(city)} `
  return TOWNS.find(town => words.includes(` ${town.key} `))?.km ?? null
}

/** Whether the residence is in the provinces of KM_FROM_CAMP; null when it does not say. */
function isNear({ postalCode, province, region }: Residence): boolean | null {
  if (region && region !== 'Puglia') return false
  if (province) return NEAR_PROVINCES.includes(province)
  return postalCode ? NEAR_CAP.test(postalCode) : null
}

export function campStay(residence: Residence): CampStay {
  if (!residence.city?.trim()) return { stay: null, km: null }
  const near = isNear(residence)
  if (near === false) return { stay: 'residential', km: null }
  const km = kmOf(residence.city)
  if (km === null) return { stay: null, km }
  return { stay: km <= DAY_FAMILY_KM ? 'day' : 'residential', km }
}
