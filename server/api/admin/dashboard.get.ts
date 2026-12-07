import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import {
  FAILED_EMAIL_DAYS,
  type DashboardDto,
  type DashboardSession,
  type DashboardTodo,
} from '#shared/types/dashboard'
import { emailsOfAreas, requestsOfAreas, teamsOfAreas } from '~~/server/domain/admin-areas'
import { notDeleted } from '~~/server/domain/db'
import { queuedCount } from '~~/server/domain/email-quota'
import { staffCountsOf } from '~~/server/domain/sessions'
import { hasArea, isGeneral } from '#shared/utils/admin-areas'
import { OF_TEAM, STAFF_TEAMS, enumLabel, type SessionStatus, type StaffTeam } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDay, fullName, plural } from '#shared/utils/format'
import { TEAM_SLUG, teamPath } from '#shared/utils/routes'
import { slotSummary } from '#shared/utils/slots'

const ACTIVE: SessionStatus[] = ['draft', 'inviting', 'confirmed']

/** The number of a `select({ total: count() })`. */
async function total(query: PromiseLike<{ total: number }[]>): Promise<number> {
  const [row] = await query
  return row?.total ?? 0
}

/**
 * The Panoramica (docs/spec.md, 3.9): the next session, the numbers that lead to action, the
 * sessions to come with their progress and a "Da fare" list whose items link where they are done. Of the areas
 * (docs/spec.md 3.18, §10): Famiglie the families' numbers and tasks, V-team the v-team's, each counted on its people.
 */
export default defineEventHandler(async (event): Promise<DashboardDto> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const db = useDb()
  const t = tables
  const today = todayIso()
  const areas = admin.adminAreas
  const general = isGeneral(areas)
  const forFamilies = hasArea(areas, 'family')
  const teams = teamsOfAreas(areas)
  const requestsSeen = requestsOfAreas(areas)
  const emailsSeen = emailsOfAreas(areas, admin.email, t.emailLog)

  const sessions = await db
    .select({
      id: t.campSessions.id,
      title: t.campSessions.title,
      startDate: t.campSessions.startDate,
      endDate: t.campSessions.endDate,
      status: t.campSessions.status,
      responseDeadline: t.campSessions.responseDeadline,
      familySlots: t.campSessions.familySlots,
      staffNeeded: t.campSessions.staffNeeded,
      contractDocumentId: t.campSessions.contractDocumentId,
    })
    .from(t.campSessions)
    .where(inArray(t.campSessions.status, ACTIVE))
    .orderBy(asc(t.campSessions.startDate))
  const ids = sessions.map(s => s.id)

  const [participations, staffCounts, counts, expiredInvites, overdueSignatures, resetRequests] = await Promise.all([
    ids.length
      ? db
          .select({
            id: t.sessionFamilies.id,
            sessionId: t.sessionFamilies.sessionId,
            kind: t.sessionFamilies.kind,
            status: t.sessionFamilies.status,
            reserveRank: t.sessionFamilies.reserveRank,
          })
          .from(t.sessionFamilies)
          .where(inArray(t.sessionFamilies.sessionId, ids))
      : [],
    staffCountsOf(db, sessions, areas),
    Promise.all([
      db
        .select({ team: t.staffProfiles.team, total: count() })
        .from(t.staffProfiles)
        .innerJoin(t.users, eq(t.users.id, t.staffProfiles.userId))
        .where(and(eq(t.staffProfiles.status, 'applied'), notDeleted, inArray(t.staffProfiles.team, teams)))
        .groupBy(t.staffProfiles.team)
        .then(
          rows =>
            Object.fromEntries(
              STAFF_TEAMS.map(team => [team, rows.find(row => row.team === team)?.total ?? 0]),
            ) as Record<StaffTeam, number>,
        ),
      forFamilies
        ? total(
            db
              .select({ total: count() })
              .from(t.families)
              .innerJoin(t.users, eq(t.users.id, t.families.userId))
              .where(and(eq(t.families.formStatus, 'draft'), notDeleted)),
          )
        : 0,
      total(
        db
          .select({ total: count() })
          .from(t.signatureRequests)
          .innerJoin(t.documents, eq(t.documents.id, t.signatureRequests.documentId))
          .where(and(eq(t.signatureRequests.status, 'pending'), isNull(t.documents.archivedAt), requestsSeen)),
      ),
      total(
        db
          .select({ total: count() })
          .from(t.emailLog)
          .where(
            and(
              eq(t.emailLog.status, 'failed'),
              gte(t.emailLog.createdAt, sql`now() - make_interval(days => ${FAILED_EMAIL_DAYS})`),
              emailsSeen,
            ),
          ),
      ),
      queuedCount(db, emailsSeen),
    ]).then(([applicationsToReview, formsToComplete, signaturesPending, emailsFailed, emailsQueued]) => ({
      applicationsToReview,
      formsToComplete,
      signaturesPending,
      emailsFailed,
      emailsQueued,
    })),
    // The state of an invitation shows on the page of the family or of the person: the list is the general area's.
    total(
      db
        .select({ total: count() })
        .from(t.users)
        .where(
          and(
            general ? undefined : sql`false`,
            eq(t.users.status, 'invited'),
            sql`not exists (
              select 1 from ${t.authTokens}
              where ${t.authTokens.userId} = ${t.users.id} and ${t.authTokens.purpose} = 'invite'
                and ${t.authTokens.usedAt} is null and ${t.authTokens.expiresAt} > now()
            )`,
          ),
        ),
    ),
    total(
      db
        .select({ total: count() })
        .from(t.signatureRequests)
        .innerJoin(t.documents, eq(t.documents.id, t.signatureRequests.documentId))
        .where(
          and(
            eq(t.signatureRequests.status, 'pending'),
            isNull(t.documents.archivedAt),
            lt(t.signatureRequests.dueDate, today),
            requestsSeen,
          ),
        ),
    ),
    // «Chiedi il reset» of the availability, oldest first.
    db
      .select({
        userId: t.users.id,
        firstName: t.users.firstName,
        lastName: t.users.lastName,
        team: t.staffProfiles.team,
        at: t.staffProfiles.availabilityResetRequestedAt,
      })
      .from(t.staffProfiles)
      .innerJoin(t.users, eq(t.users.id, t.staffProfiles.userId))
      // Leaving the approved staff drops the request; a disabled account has nothing to change.
      .where(
        and(isNotNull(t.staffProfiles.availabilityResetRequestedAt), notDeleted, inArray(t.staffProfiles.team, teams)),
      )
      .orderBy(asc(t.staffProfiles.availabilityResetRequestedAt)),
  ])

  const progress = sessions.map((s): DashboardSession & { endsBeforeToday: boolean } => {
    const own = participations.filter(p => p.sessionId === s.id)
    const slots = slotSummary(s.familySlots, own)
    return {
      id: s.id,
      title: s.title,
      startDate: s.startDate,
      endDate: s.endDate,
      status: s.status,
      responseDeadline: s.responseDeadline,
      places: {
        total: slots.total,
        held: slots.held,
        confirmed: slots.confirmed,
        awaiting: own.filter(p => p.kind === 'slot' && p.status === 'invited').length,
        free: slots.free,
        reserves: slots.reserves,
      },
      staff: staffCounts.get(s.id)!,
      endsBeforeToday: s.endDate < today,
    }
  })
  const upcoming = progress.filter(s => !s.endsBeforeToday).map(({ endsBeforeToday: _, ...s }) => s)

  const todo: DashboardTodo[] = []
  const sessionTab = (id: string, tab?: string) => `/admin/sessioni/${id}${tab ? `?tab=${tab}` : ''}`
  for (const s of progress) {
    if (s.endsBeforeToday) {
      if (!forFamilies) continue
      todo.push({
        key: `${s.id}:ended`,
        label:
          s.status === 'confirmed'
            ? `«${s.title}» è finita: segnala come conclusa`
            : `«${s.title}» è finita ma è ancora «${enumLabel('sessionStatus', s.status)}»: aggiorna lo stato`,
        detail: `Ultimo giorno ${formatDay(s.endDate)}`,
        to: sessionTab(s.id),
        icon: 'i-lucide-flag',
      })
      continue
    }
    const open = s.status === 'inviting' || s.status === 'confirmed'
    if (forFamilies && open && s.places.free > 0 && s.places.reserves > 0) {
      todo.push({
        key: `${s.id}:reserve`,
        label: `«${s.title}»: ${plural(s.places.free, 'posto libero', 'posti liberi')}, chiama la riserva`,
        detail: `${plural(s.places.reserves, 'riserva in attesa', 'riserve in attesa')}`,
        to: sessionTab(s.id, 'famiglie'),
        icon: 'i-lucide-list-ordered',
      })
    }
    if (
      forFamilies &&
      s.status === 'inviting' &&
      s.responseDeadline &&
      s.responseDeadline < today &&
      s.places.awaiting > 0
    ) {
      todo.push({
        key: `${s.id}:answers`,
        label: `«${s.title}»: ${plural(s.places.awaiting, 'famiglia non ha', 'famiglie non hanno')} risposto`,
        detail: `Scadenza passata il ${formatDay(s.responseDeadline)}`,
        to: sessionTab(s.id, 'famiglie'),
        icon: 'i-lucide-phone',
      })
    }
    // Each team sends from its own tab.
    for (const team of STAFF_TEAMS) {
      const drafts = s.staff.drafts[team]
      if (!drafts) continue
      todo.push({
        key: `${s.id}:convocations:${team}`,
        label: `«${s.title}»: ${plural(drafts, 'convocazione', 'convocazioni')} ${OF_TEAM[team]} da inviare`,
        to: sessionTab(s.id, TEAM_SLUG[team]),
        icon: 'i-lucide-send',
      })
    }
    // "Da trovare": people nobody has been convoked for yet (the same words as the session pages).
    const missing = s.staff.needed - s.staff.accepted - s.staff.waiting - s.staff.toSend
    if (open && missing > 0) {
      todo.push({
        key: `${s.id}:staff`,
        label: `«${s.title}»: ${plural(missing, 'persona dello staff da trovare', 'persone dello staff da trovare')}`,
        detail: `Staff ${s.staff.confirmed}/${s.staff.needed} ${s.staff.confirmed === 1 ? 'confermato' : 'confermati'}`,
        to: sessionTab(s.id, 'staff'),
        icon: 'i-lucide-user-plus',
      })
    }
  }
  // Applications to review and emails not delivered are numbers of their own above the list (index.vue).
  if (overdueSignatures > 0) {
    todo.push({
      key: 'signatures',
      label: `${plural(overdueSignatures, 'firma o lettura oltre la scadenza', 'firme o letture oltre la scadenza')}: manda un promemoria`,
      to: '/admin/risorse',
      icon: 'i-lucide-pen-line',
    })
  }
  for (const request of resetRequests) {
    todo.push({
      key: `availability-reset:${request.userId}`,
      label: `${fullName(request)} chiede di cambiare la disponibilità: riaprila`,
      detail: `Richiesta del ${formatDay(todayIso(request.at!))}`,
      to: teamPath(request.team, request.userId),
      icon: 'i-lucide-calendar-clock',
    })
  }
  if (expiredInvites > 0) {
    todo.push({
      key: 'invites',
      label: `${plural(expiredInvites, 'invito scaduto', 'inviti scaduti')}: ${expiredInvites === 1 ? 'invialo' : 'inviali'} di nuovo`,
      to: '/admin/utenti?status=invited',
      icon: 'i-lucide-mail',
    })
  }

  return {
    today,
    nextSession: upcoming[0] ?? null,
    following: upcoming.slice(1, 4),
    counts,
    todo,
  }
})
