import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { adminHome, adminPageAllowed, hasArea, savedAdminAreas } from '#shared/utils/admin-areas'
import { navFor } from '#shared/utils/nav'
import type { AdminArea } from '#shared/utils/constants'

// Every handler of /api/admin names the areas it serves (docs/spec.md 3.18, R9): this table is the matrix of §6.1,
// one line per file. A new handler that is not here, or that declares other areas, fails the test. G Generale,
// F Famiglie, V V-team, T Formazione. Where the table says more than one area, the handler checks the record
// (person, resource, message, team, key) with server/domain/admin-areas.ts.
const HANDLERS: Record<string, string> = {
  'automatic-emails/[key].delete.ts': 'G F',
  'automatic-emails/[key].get.ts': 'G F V',
  'automatic-emails/[key].put.ts': 'G F',
  'automatic-emails/[key]/active.put.ts': 'G F',
  'automatic-emails/[key]/preview.post.ts': 'G F V',
  'automatic-emails/[key]/send.post.ts': 'G F',
  'automatic-emails/[key]/test.post.ts': 'G F',
  'automatic-emails/index.get.ts': 'G F V',
  'communications/[id].delete.ts': 'G F V T',
  'communications/[id].get.ts': 'G F V T',
  'communications/[id].put.ts': 'G F V T',
  'communications/[id]/send.post.ts': 'G F V T',
  'communications/audience.post.ts': 'G F V T',
  'communications/drafts.post.ts': 'G F V T',
  'communications/index.get.ts': 'G F V T',
  'communications/index.post.ts': 'G F V T',
  'communications/options.get.ts': 'G F V T',
  'communications/preview.post.ts': 'G F V T',
  'contact-groups/[id].delete.ts': 'G',
  'contact-groups/[id].put.ts': 'G',
  'contact-groups/index.get.ts': 'G',
  'contact-groups/index.post.ts': 'G',
  'contacts/[id].delete.ts': 'G',
  'contacts/[id].put.ts': 'G',
  'contacts/bulk.post.ts': 'G',
  'contacts/export.get.ts': 'G',
  'contacts/import.post.ts': 'G',
  'contacts/index.get.ts': 'G',
  'contacts/index.post.ts': 'G',
  'convocations/[id]/cancel.post.ts': 'G V',
  'convocations/[id]/index.patch.ts': 'G V',
  'convocations/index.get.ts': 'G V',
  'convocations/index.post.ts': 'G V',
  'convocations/send.post.ts': 'G V',
  'dashboard.get.ts': 'G F V',
  'documents/[id].get.ts': 'G F V',
  'documents/[id].patch.ts': 'G F V',
  'documents/[id]/archive.post.ts': 'G F V',
  'documents/[id]/assign.post.ts': 'G F V',
  'documents/[id]/file.post.ts': 'G F V',
  'documents/[id]/remind.post.ts': 'G F V',
  'documents/[id]/staff-resource.put.ts': 'G F V',
  'documents/[id]/views.get.ts': 'G F V',
  'documents/index.get.ts': 'G F V',
  'documents/index.post.ts': 'G F V',
  'documents/link.post.ts': 'G F V',
  'documents/options.get.ts': 'G F V',
  'email-log/[id].get.ts': 'G F V',
  'email-log/index.get.ts': 'G F V',
  'email-log/queue.get.ts': 'G F V',
  'email-log/quota.get.ts': 'G F V T',
  'families/[id]/health.get.ts': 'G F',
  'families/[id]/index.get.ts': 'G F',
  'families/[id]/index.patch.ts': 'G F',
  'families/[id]/members/[memberId]/referent.put.ts': 'G F',
  'families/[id]/notes.put.ts': 'G F',
  'families/[id]/tags.put.ts': 'G F',
  'families/export.get.ts': 'G F',
  'families/index.get.ts': 'G F',
  'families/tags/[id].delete.ts': 'G F',
  'families/tags/[id].put.ts': 'G F',
  'families/tags/index.get.ts': 'G F',
  'families/tags/index.post.ts': 'G F',
  'feedback/[year].get.ts': 'G F',
  'feedback/index.get.ts': 'G F',
  'forms/[key].get.ts': 'G F V T',
  'forms/[key].put.ts': 'G F V',
  'forms/index.get.ts': 'G F V',
  'lodgings/[id].delete.ts': 'G',
  'lodgings/[id].put.ts': 'G',
  'lodgings/[id]/photos/[photoId].delete.ts': 'G',
  'lodgings/[id]/photos/[photoId].put.ts': 'G',
  'lodgings/[id]/photos/index.get.ts': 'G',
  'lodgings/[id]/photos/index.post.ts': 'G',
  'lodgings/[id]/photos/index.put.ts': 'G',
  'lodgings/index.get.ts': 'G F V',
  'lodgings/index.post.ts': 'G',
  'message-templates/[id].delete.ts': 'G F V T',
  'message-templates/[id].put.ts': 'G F V T',
  'message-templates/index.get.ts': 'G F V T',
  'message-templates/index.post.ts': 'G F V T',
  'programmes/[year].get.ts': 'G F V',
  'programmes/[year].put.ts': 'G',
  'programmes/index.get.ts': 'G F V',
  'programmes/index.post.ts': 'G',
  'release-text/index.get.ts': 'G F',
  'release-text/index.put.ts': 'G F',
  'release-text/preview.post.ts': 'G F',
  'release-text/renew.post.ts': 'G F',
  'sessions/[id]/call-reserve.post.ts': 'G F',
  'sessions/[id]/candidates.get.ts': 'G F',
  'sessions/[id]/canteen.get.ts': 'G F',
  'sessions/[id]/canteen/export.get.ts': 'G F',
  'sessions/[id]/canteen/pdf.get.ts': 'G F',
  'sessions/[id]/duplicate.post.ts': 'G',
  'sessions/[id]/export.get.ts': 'G F',
  'sessions/[id]/families.get.ts': 'G F',
  'sessions/[id]/families.post.ts': 'G F',
  'sessions/[id]/families/[participationId]/answer.post.ts': 'G F',
  'sessions/[id]/families/[participationId]/cancel.post.ts': 'G F',
  'sessions/[id]/families/[participationId]/resend.post.ts': 'G F',
  'sessions/[id]/groups.get.ts': 'G F',
  'sessions/[id]/groups/[participationId].put.ts': 'G F',
  'sessions/[id]/groups/distribute.post.ts': 'G F',
  'sessions/[id]/groups/export.get.ts': 'G F',
  'sessions/[id]/groups/leader.put.ts': 'G',
  'sessions/[id]/groups/pdf.get.ts': 'G F',
  'sessions/[id]/index.delete.ts': 'G',
  'sessions/[id]/index.get.ts': 'G F V',
  'sessions/[id]/index.patch.ts': 'G F',
  'sessions/[id]/lodgings.get.ts': 'G F V',
  'sessions/[id]/lodgings/[participationId].put.ts': 'G F',
  'sessions/[id]/lodgings/export.get.ts': 'G F',
  'sessions/[id]/lodgings/pdf.get.ts': 'G F',
  'sessions/[id]/lodgings/shared.put.ts': 'G F',
  'sessions/[id]/lodgings/staff/[convocationId].put.ts': 'G V',
  'sessions/[id]/programme.delete.ts': 'G',
  'sessions/[id]/programme.get.ts': 'G F V',
  'sessions/[id]/programme.post.ts': 'G',
  'sessions/[id]/programme.put.ts': 'G',
  'sessions/[id]/programme/pdf.get.ts': 'G F V',
  'sessions/[id]/reserves.put.ts': 'G F',
  'sessions/[id]/status.post.ts': 'G F',
  'sessions/by-family/[familyId].get.ts': 'G F',
  'sessions/contract-options.get.ts': 'G',
  'sessions/index.get.ts': 'G F V',
  'sessions/index.post.ts': 'G',
  'signatures/[id]/cancel.post.ts': 'G F V',
  'signatures/[id]/remind.post.ts': 'G F V',
  'signatures/index.get.ts': 'G F V',
  'staff/[userId]/availability-reopen.post.ts': 'G V',
  'staff/[userId]/health.get.ts': 'G',
  'staff/[userId]/index.get.ts': 'G V T',
  'staff/[userId]/notes.put.ts': 'G V',
  'staff/[userId]/outcome.post.ts': 'G V',
  'staff/[userId]/roles.put.ts': 'G V',
  'staff/[userId]/status.post.ts': 'G V',
  'staff/[userId]/tags.put.ts': 'G V',
  'staff/[userId]/team.put.ts': 'G',
  'staff/approve.post.ts': 'G V',
  'staff/export.get.ts': 'G V T',
  'staff/index.get.ts': 'G V T',
  'staff/labels.get.ts': 'G V',
  'staff/roles/[id].delete.ts': 'G V',
  'staff/roles/[id].put.ts': 'G V',
  'staff/roles/index.post.ts': 'G V',
  'staff/tags/[id].delete.ts': 'G',
  'staff/tags/[id].put.ts': 'G',
  'staff/tags/index.post.ts': 'G',
  'training/[id].delete.ts': 'G T',
  'training/[id].put.ts': 'G T',
  'training/index.get.ts': 'G T',
  'training/index.post.ts': 'G T',
  'users/[id]/areas.put.ts': 'G',
  'users/[id]/delete.post.ts': 'G',
  'users/[id]/deletion.get.ts': 'G',
  'users/[id]/invite.post.ts': 'G F V',
  'users/[id]/make-admin.post.ts': 'G',
  'users/[id]/password-reset.post.ts': 'G F V',
  'users/[id]/restore.post.ts': 'G',
  'users/index.get.ts': 'G F V T',
  'users/index.post.ts': 'G F',
}

const LETTER: Record<AdminArea, string> = { general: 'G', family: 'F', volunteer: 'V', training: 'T' }
const ROOT = join(__dirname, '../../server/api/admin')

function handlerFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? handlerFiles(join(dir, entry.name))
      : entry.name.endsWith('.ts')
        ? [join(dir, entry.name)]
        : [],
  )
}

describe('every admin handler names its areas (R9)', () => {
  const files = handlerFiles(ROOT).map(file => relative(ROOT, file))

  it('lists every handler, and only those', () => {
    expect(files.filter(file => !(file in HANDLERS))).toEqual([])
    expect(Object.keys(HANDLERS).filter(file => !files.includes(file))).toEqual([])
  })

  it.each(files)('%s', file => {
    const source = readFileSync(join(ROOT, file), 'utf8')
    const calls = [...source.matchAll(/requireAdmin\(event(?:,([^)]*))?\)/g)]
    expect(calls.length, 'one requireAdmin per handler').toBe(1)
    const declared = [...(calls[0]![1] ?? '').matchAll(/'(\w+)'/g)].map(m => LETTER[m[1] as AdminArea] ?? m[1])
    expect(declared.join(' ')).toBe(HANDLERS[file])
  })
})

describe('areas', () => {
  it('lets the general area in everywhere and the others where named', () => {
    expect(hasArea(['general'], 'training')).toBe(true)
    expect(hasArea(['family'], 'general', 'family')).toBe(true)
    expect(hasArea(['family'], 'general', 'volunteer')).toBe(false)
    expect(hasArea(['volunteer', 'training'], 'general', 'training')).toBe(true)
    expect(hasArea([], 'general', 'family')).toBe(false)
    expect(hasArea(undefined, 'general')).toBe(false)
  })

  it('saves general alone, the others in order and once', () => {
    expect(savedAdminAreas(['training', 'family', 'general'])).toEqual(['general'])
    expect(savedAdminAreas(['training', 'family', 'training'])).toEqual(['family', 'training'])
    expect(savedAdminAreas([])).toEqual([])
  })
})

describe('pages and menu of each area (docs/spec.md 3.18, §2 and §3)', () => {
  const menu = (areas: AdminArea[]) =>
    navFor('admin', true, areas)
      .flat()
      .map(item => item.label)

  it('shows each area its pages only', () => {
    expect(menu(['training'])).toEqual(['Staff', 'V-team', 'Formazione', 'Comunicazioni', 'Guida', 'Privacy'])
    expect(menu(['family'])).toEqual([
      'Panoramica',
      'Sessioni',
      'Famiglie',
      'Moduli',
      'Risorse',
      'Comunicazioni',
      'Feedback',
      'Guida',
      'Privacy',
    ])
    expect(menu(['volunteer'])).toEqual([
      'Panoramica',
      'Sessioni',
      'V-team',
      'Moduli',
      'Risorse',
      'Comunicazioni',
      'Guida',
      'Privacy',
    ])
    expect(menu(['general'])).toContain('Utenti')
    expect(menu(['family', 'volunteer', 'training'])).not.toContain('Anagrafica')
  })

  it('opens a page to the areas it is for, and starts Formazione on its page', () => {
    expect(adminPageAllowed(['volunteer'], '/admin/v-team/modulo')).toBe(true)
    expect(adminPageAllowed(['volunteer'], '/admin/staff/modulo')).toBe(false)
    expect(adminPageAllowed(['training'], '/admin/staff/123')).toBe(true)
    expect(adminPageAllowed(['volunteer'], '/admin/moduli/volunteer')).toBe(true)
    expect(adminPageAllowed(['volunteer'], '/admin/moduli/family')).toBe(false)
    expect(adminPageAllowed(['family'], '/admin/sessioni/nuova')).toBe(false)
    expect(adminPageAllowed(['family'], '/admin/comunicazioni/automatiche/session.invite')).toBe(true)
    expect(adminPageAllowed(['training'], '/admin/comunicazioni/automatiche/session.invite')).toBe(false)
    expect(adminPageAllowed(['training'], '/guida')).toBe(true)
    expect(adminPageAllowed(['general'], '/admin/utenti')).toBe(true)
    expect(adminHome(['training'])).toBe('/admin/formazione')
    expect(adminHome(['training', 'volunteer'])).toBe('/admin')
  })
})
