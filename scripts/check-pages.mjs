#!/usr/bin/env node
// Opens every page of every role, desktop and phone, in one headless Chromium. One line per page with
// problems, then a summary; screenshots in .checks/pages/. Exit 1 when any page has errors.
//
//   node scripts/check-pages.mjs [--only admin|admin-famiglie|admin-vteam|admin-formazione|famiglia|staff|candidato|guest]
//     [--desktop|--mobile]
import { BASE, LOCAL, launch, newContext, resolvePath, signIn, slugOf, visit } from './lib/browser.mjs'

export const PAGES = {
  guest: ['/accedi', '/registrati', '/candidati', '/password-dimenticata', '/privacy', '/scrivici'],
  admin: [
    '/admin',
    '/admin/sessioni',
    '/admin/sessioni/nuova',
    '/admin/sessioni/{session}',
    '/admin/programma',
    '/admin/programma/2027',
    '/admin/alloggi',
    '/admin/feedback',
    '/admin/feedback?vista=commenti',
    '/admin/feedback?vista=staff',
    '/admin/famiglie',
    '/admin/famiglie/{family}',
    '/admin/moduli',
    '/admin/moduli/family',
    '/admin/moduli/adults',
    '/admin/moduli/youngWithCondition',
    '/admin/moduli/youngWithoutCondition',
    '/admin/moduli/feedback',
    '/admin/moduli/staff',
    '/admin/moduli/volunteer',
    '/admin/famiglie/liberatoria',
    '/admin/staff',
    '/admin/staff/{staff}',
    '/admin/staff/{candidate}',
    '/admin/v-team',
    '/admin/formazione',
    '/admin/v-team/{volunteer}',
    '/admin/risorse',
    '/admin/risorse/{document}',
    '/admin/risorse/{link}',
    // The old address, which redirects.
    '/admin/documenti/{document}',
    '/admin/comunicazioni',
    '/admin/comunicazioni/nuova',
    '/admin/comunicazioni/{communication}',
    '/admin/anagrafica',
    '/admin/utenti',
    '/account',
    '/guida',
    '/privacy',
    '/scrivici',
  ],
  famiglia: [
    '/famiglia',
    '/famiglia/sessioni',
    '/famiglia/programma/{session}',
    '/famiglia/questionario/{sessionPast}',
    '/famiglia/profilo',
    '/famiglia/membri',
    '/famiglia/documenti',
    '/famiglia/risorse',
    '/firma/{signature}',
    '/guida',
    '/privacy',
    '/scrivici',
  ],
  staff: [
    '/staff',
    '/staff/scheda',
    '/staff/disponibilita',
    '/staff/convocazioni',
    '/staff/sessioni',
    '/staff/programma/{sessionPast}',
    '/staff/documenti',
    '/staff/formazione',
    '/staff/risorse',
    '/firma/{signature}',
    '/guida',
    '/privacy',
    '/scrivici',
  ],
  // Before the approval the area is the home alone: the other pages lead back there.
  candidato: ['/staff', '/guida', '/privacy', '/scrivici'],
  // Each area its pages (docs/spec.md 3.18): none may answer 403 nor lead out of the area.
  'admin-famiglie': [
    '/admin',
    '/admin/sessioni',
    '/admin/sessioni/{session}',
    '/admin/sessioni/{session}?tab=famiglie',
    '/admin/sessioni/{session}?tab=alloggi',
    '/admin/sessioni/{session}?tab=gruppi',
    '/admin/sessioni/{session}?tab=mensa',
    '/admin/sessioni/{session}?tab=programma',
    '/admin/sessioni/{session}?tab=risorse',
    '/admin/sessioni/{session}?tab=comunicazioni',
    '/admin/famiglie',
    '/admin/famiglie/{family}',
    '/admin/famiglie/liberatoria',
    '/admin/moduli',
    '/admin/moduli/family',
    '/admin/feedback',
    '/admin/feedback?vista=commenti',
    '/admin/risorse',
    '/admin/comunicazioni',
    '/admin/comunicazioni/nuova',
    '/account',
    '/guida',
  ],
  'admin-vteam': [
    '/admin',
    '/admin/sessioni',
    '/admin/sessioni/{session}',
    '/admin/sessioni/{session}?tab=alloggi',
    '/admin/sessioni/{session}?tab=v-team',
    '/admin/sessioni/{session}?tab=programma',
    '/admin/sessioni/{session}?tab=risorse',
    '/admin/sessioni/{session}?tab=comunicazioni',
    '/admin/v-team',
    '/admin/v-team/{volunteer}',
    '/admin/v-team/modulo',
    '/admin/moduli',
    '/admin/moduli/volunteer',
    '/admin/risorse',
    '/admin/comunicazioni',
    '/admin/comunicazioni/nuova',
    '/account',
    '/guida',
  ],
  'admin-formazione': [
    '/admin/formazione',
    '/admin/staff',
    '/admin/staff/{staff}',
    '/admin/v-team',
    '/admin/v-team/{volunteer}',
    '/admin/comunicazioni',
    '/account',
    '/guida',
  ],
}

if (!LOCAL) {
  console.log(`check-pages: dev server only (demo accounts and ids); for ${BASE} use page-check.mjs --as <email>`)
  process.exit(2)
}

const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null
const viewports = args.includes('--desktop') ? [false] : args.includes('--mobile') ? [true] : [false, true]

const browser = await launch()
let checked = 0
let failed = 0
try {
  for (const [who, paths] of Object.entries(PAGES)) {
    if (only && who !== only) continue
    for (const mobile of viewports) {
      const context = await newContext(browser, { mobile })
      await signIn(context, who)
      for (const raw of paths) {
        checked++
        try {
          const path = await resolvePath(context, raw)
          const shot = `.checks/pages/${who}-${slugOf(raw)}-${mobile ? 'mobile' : 'desktop'}.png`
          const result = await visit(context, path, { shot })
          if (result.problems.length) {
            failed++
            console.log(
              `✗ ${who} ${mobile ? 'mobile ' : 'desktop'} ${raw}: ${result.problems[0].slice(0, 200)}${result.problems.length > 1 ? ` (+${result.problems.length - 1})` : ''}`,
            )
          }
        } catch (error) {
          failed++
          console.log(`✗ ${who} ${mobile ? 'mobile ' : 'desktop'} ${raw}: ${error.message.split('\n')[0]}`)
        }
      }
      await context.close()
    }
  }
} finally {
  await browser.close()
}
console.log(`check-pages: ${checked} pages, ${failed} with errors (screenshots in .checks/pages)`)
process.exit(failed ? 1 : 0)
