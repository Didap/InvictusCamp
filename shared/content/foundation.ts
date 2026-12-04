/**
 * The Fondazione Vanni Longo ETS, which runs the camp: the controller of the data in the privacy notice
 * (shared/content/privacy.ts) and the organiser in the releases (shared/content/release.ts), as invictuscamp.it says
 * it (30/11/2026).
 */
export const FOUNDATION = {
  name: 'Fondazione Vanni Longo ETS',
  address: 'Via Umberto I, 55, 74020 Maruggio (TA)',
  fiscalCode: '90218300730',
  email: 'segreteria@fondazionevannilongo.it',
  certifiedEmail: 'fondazionevannilongo@pec.it',
  phone: '+39 353 202 3443',
}

/**
 * The Fondazione's disclaimer, one line each (Nicola, 04/12/2026): who runs the gestionale, where it is, where to
 * write. At the foot of the public pages, of every email and of every PDF the gestionale makes.
 */
export const FOUNDATION_LINES = [
  `Gestionale ${FOUNDATION.name} - Progetto Invictus Camp`,
  `${FOUNDATION.address} - C.F. ${FOUNDATION.fiscalCode}`,
  FOUNDATION.email,
] as const
