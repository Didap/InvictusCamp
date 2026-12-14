// The data model of the gestionale. Read it first. Column names are snake_case in the database
// (casing: 'snake_case' in drizzle.config.ts and server/utils/db.ts), camelCase here.
// Days are `date` columns in string mode ('YYYY-MM-DD', a day in Italy); instants are timestamptz.
import { relations, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type {
  SavedAudience,
  DisabilityInfo,
  FormAnswers,
  NonFoodAllergies,
  ProgrammeContent,
  UsefulInfo,
} from '../../shared/types/domain'
import type { FeedbackArchive } from '../../shared/types/feedback'
import type { FormContent, FormKey } from '../../shared/types/forms'
import type { EmailTexts } from '../../shared/utils/automatic-emails'
import type {
  AdminArea,
  ContactKind,
  ConvocationStatus,
  DocumentArea,
  DocumentCategory,
  EmailStatus,
  FamilyFormStatus,
  FilePurpose,
  ItalianRegion,
  LodgingFeature,
  LodgingLocation,
  MemberGender,
  MemberKind,
  MemberRelationship,
  ParticipationKind,
  ParticipationStatus,
  PersonalDocumentCategory,
  ProgrammeGroup,
  SessionStatus,
  SignatureStatus,
  ResourceVisibility,
  StaffResourceMode,
  StaffRole,
  StaffStatus,
  StaffTagColor,
  StaffTeam,
  TokenPurpose,
  UserRole,
  UserStatus,
} from '../../shared/utils/constants'
import {
  ADMIN_AREAS,
  CONTACT_KINDS,
  DOCUMENT_AREAS,
  LODGING_LOCATIONS,
  OPEN_CONVOCATIONS,
  RESOURCE_VISIBILITIES,
  STAFF_TAG_COLORS,
  STAFF_TEAMS,
} from '../../shared/utils/constants'
import { ACTIVE_STATUSES } from '../../shared/utils/slots'

const tz = { withTimezone: true } as const
const pk = () => uuid().primaryKey().defaultRandom()
const createdAt = () => timestamp(tz).notNull().defaultNow()
const updatedAt = () =>
  timestamp(tz)
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())
const day = () => date({ mode: 'string' })

/** A list of constants for `in (…)`. */
const sqlList = (values: readonly string[]) => sql.raw(values.map(value => `'${value}'`).join(', '))

// ─── Accounts ──────────────────────────────────────────────────────────────────────────────────────

/** Every person who signs in: administration, families (the family's account) and staff. */
export const users = pgTable(
  'users',
  {
    id: pk(),
    /** Always lowercase. */
    email: text().notNull(),
    /** Null until an invited user chooses a password. */
    passwordHash: text(),
    role: text().$type<UserRole>().notNull(),
    status: text().$type<UserStatus>().notNull().default('active'),
    firstName: text().notNull(),
    lastName: text().notNull(),
    phone: text(),
    /** Self-registered accounts sign in only after confirming the address. */
    emailVerifiedAt: timestamp(tz),
    /** Sessions signed in before this instant are refused (server/utils/auth.ts). */
    passwordChangedAt: timestamp(tz),
    lastLoginAt: timestamp(tz),
    /**
     * The areas of the administration an admin works in (shared/utils/admin-areas.ts, docs/spec.md 3.18): at least
     * one, `general` alone. Empty for families and staff. Read again at every request, like the role.
     */
    adminAreas: text()
      .array()
      .$type<AdminArea[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('users_email_key').on(t.email),
    index('users_role_idx').on(t.role),
    check(
      'users_admin_areas',
      sql`case when ${t.role} = 'admin' then cardinality(${t.adminAreas}) > 0 and ${t.adminAreas} <@ array[${sqlList(ADMIN_AREAS)}]::text[] and (cardinality(${t.adminAreas}) = 1 or not 'general' = any(${t.adminAreas})) else cardinality(${t.adminAreas}) = 0 end`,
    ),
  ],
)

/** One-time links sent by email (invite, address confirmation, password reset). Only the hash is kept. */
export const authTokens = pgTable(
  'auth_tokens',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text().$type<TokenPurpose>().notNull(),
    tokenHash: text().notNull(),
    expiresAt: timestamp(tz).notNull(),
    usedAt: timestamp(tz),
    createdAt: createdAt(),
  },
  t => [uniqueIndex('auth_tokens_hash_key').on(t.tokenHash), index('auth_tokens_user_idx').on(t.userId)],
)

// ─── Files ─────────────────────────────────────────────────────────────────────────────────────────

/** Every stored file. The bytes live in the uploads directory (server/utils/files.ts), never in a public URL. */
export const files = pgTable(
  'files',
  {
    id: pk(),
    storageKey: text().notNull(),
    originalName: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    purpose: text().$type<FilePurpose>().notNull(),
    /** Whose data this is (a family's or a staff member's account); null for documents of the administration. */
    ownerUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    uploadedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  t => [uniqueIndex('files_storage_key').on(t.storageKey), index('files_owner_idx').on(t.ownerUserId)],
)

// ─── Families ──────────────────────────────────────────────────────────────────────────────────────

/** A family, signed in through one account (the referent). */
export const families = pgTable(
  'families',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** How the family is called in lists, e.g. "Famiglia Rossi". */
    name: text().notNull(),
    /** Residence: street and number. */
    address: text(),
    city: text(),
    /** CAP, five digits. */
    postalCode: text(),
    province: text(),
    region: text().$type<ItalianRegion>(),
    phone: text(),
    /** The answers to the questionnaire (`questionnaires`, key 'family'), by question id. */
    formAnswers: jsonb().$type<FormAnswers>().notNull().default({}),
    formStatus: text().$type<FamilyFormStatus>().notNull().default('draft'),
    formSubmittedAt: timestamp(tz),
    /** Informativa privacy accepted. */
    privacyConsentAt: timestamp(tz),
    /** Explicit consent to the processing of health data (GDPR art. 9), required before disability details. */
    healthDataConsentAt: timestamp(tz),
    /** When the email about the camp's ages (5 to 21) left: it leaves once (server/domain/families.ts). */
    ageNoticeAt: timestamp(tz),
    /** Internal notes of the administration; never shown to the family. */
    adminNotes: text(),
    /** Ids of `family_tags`: labels of the administration (e.g. «Già venuta»), never shown to the family. */
    tags: jsonb().$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [uniqueIndex('families_user_key').on(t.userId)],
)

/**
 * The tags of the families (e.g. «Già venuta»): created by the administration, given to families in
 * `families.tags`, a filter of the list, never shown to the family.
 */
export const familyTags = pgTable(
  'family_tags',
  {
    id: pk(),
    name: text().notNull(),
    color: text().$type<StaffTagColor>().notNull().default('neutral'),
    position: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('family_tags_name_key').on(sql`lower(${t.name})`),
    check('family_tags_color', sql`${t.color} in (${sqlList(STAFF_TAG_COLORS)})`),
  ],
)

/**
 * Tags waiting for a family that has no account yet, by email (lowercase): e.g. the families of the past camps from
 * the camp's sheet (scripts/tag-families.mjs). When an account with that email gets its family (registration or
 * invitation) the tags are given and the rows go (server/domain/family-tags.ts).
 */
export const familyTagEmails = pgTable(
  'family_tag_emails',
  {
    email: text().notNull(),
    tagId: uuid()
      .notNull()
      .references(() => familyTags.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  t => [primaryKey({ columns: [t.email, t.tagId] })],
)

/**
 * A form of the families the administration builds, one row per key (FORM_KEYS): family data, members' cards,
 * end-of-session questionnaire (server/domain/questionnaires.ts). No row: the form of the code
 * (shared/content/forms.ts).
 * `revision` grows at every save: a save carrying an older one is refused (two people editing).
 */
export const questionnaires = pgTable('questionnaires', {
  key: text().$type<FormKey>().primaryKey(),
  content: jsonb().$type<FormContent>().notNull(),
  revision: integer().notNull().default(1),
  updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/**
 * The text of a release the administration edits, one row per kind (RELEASE_KINDS, server/domain/releases.ts):
 * 'adult' and 'guardian'; 'family', the release of before, one per family, is no longer read. No row: the text
 * of the Fondazione in the code (shared/content/release-texts.ts). `revision` grows at every save, as for the
 * questionnaires.
 */
export const releaseTexts = pgTable('release_texts', {
  key: text().primaryKey(),
  /** Formatted text (shared/utils/rich-text.ts) with the fields in braces (shared/content/release.ts). */
  body: text().notNull(),
  revision: integer().notNull().default(1),
  updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const familyMembers = pgTable(
  'family_members',
  {
    id: pk(),
    familyId: uuid()
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    /**
     * Name and relationship are null while the card is still to fill in: confirming the family data
     * creates one empty card per person declared (server/domain/families.ts, saveFamilyData).
     */
    firstName: text(),
    lastName: text(),
    birthDate: day(),
    relationship: text().$type<MemberRelationship>(),
    /** Null on the cards not filled in yet, and on those filled in before it was asked (30/11/2026). */
    gender: text().$type<MemberGender>(),
    kind: text().$type<MemberKind>().notNull().default('adult'),
    /** The person the camp talks to. */
    isReferent: boolean().notNull().default(false),
    /**
     * The card of the account holder, who signs their own release and those of whom they represent (cardSigner).
     * One per family: set when the account is created, never moved.
     */
    userId: uuid()
      .unique()
      .references(() => users.id, { onDelete: 'set null' }),
    /** What the release needs of everyone (02/12/2026): null on the cards filled in before. */
    birthPlace: text(),
    fiscalCode: text(),
    /** Of an adult who signs their own release without an account; the holder's are the account's and the family's. */
    email: text(),
    phone: text(),
    /** An adult young person with a condition whom the holder represents, as guardian or support administrator. */
    underGuardianship: boolean().notNull().default(false),
    hasDisability: boolean().notNull().default(false),
    /** Special category data: family and administration only. */
    disability: jsonb().$type<DisabilityInfo>(),
    /** Allergies, diet, notes («Informazioni utili»): behind the same consent, read by the canteen summary. */
    usefulInfo: jsonb().$type<UsefulInfo>(),
    /** The answers to the other questions of the card's form, by question id: health data like the two above. */
    formAnswers: jsonb().$type<FormAnswers>().notNull().default({}),
    notes: text(),
    position: integer().notNull().default(0),
    /**
     * When the family first saved the card. Null for a card the family data form made (empty, or only the name
     * it asked), which the «-» removes; every other card is born filled.
     */
    filledAt: timestamp(tz).defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [index('family_members_family_idx').on(t.familyId)],
)

// ─── Staff ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * The roles of staff and v-team, each with its own (`team`), created by the administration (docs/spec.md 3.4). The
 * id is text: the first four keep the keys they had as a fixed list (`coordinator` and `group_lead` mean something to the app, see
 * COORDINATOR_ROLE), the new ones get a uuid. Profiles keep the ids in `staff_profiles.roles`.
 */
export const staffRoles = pgTable(
  'staff_roles',
  {
    id: text()
      .primaryKey()
      .default(sql`gen_random_uuid()::text`),
    name: text().notNull(),
    /** The team whose people can have it: the v-team is never «Responsabile» nor coordinator. */
    team: text().$type<StaffTeam>().notNull().default('staff'),
    /** The order of the lists: the next free one for a new role. */
    position: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('staff_roles_name_key').on(t.team, sql`lower(${t.name})`),
    check('staff_roles_team', sql`${t.team} in (${sqlList(STAFF_TEAMS)})`),
  ],
)

/**
 * The tags of the «Valutazione» of staff and v-team (e.g. «Leader», «In training»): created by the
 * administration, given to people in `staff_profiles.tags`, never shown to the person.
 */
export const staffTags = pgTable(
  'staff_tags',
  {
    id: pk(),
    name: text().notNull(),
    color: text().$type<StaffTagColor>().notNull().default('neutral'),
    position: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('staff_tags_name_key').on(sql`lower(${t.name})`),
    check('staff_tags_color', sql`${t.color} in (${sqlList(STAFF_TAG_COLORS)})`),
  ],
)

/** The staff side of a staff account: the application (candidatura) and its review. */
export const staffProfiles = pgTable(
  'staff_profiles',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text().$type<StaffStatus>().notNull().default('registered'),
    /** Staff or v-team (volunteers): chosen in the application, changed by the administration. */
    team: text().$type<StaffTeam>().notNull().default('staff'),
    // The personal sheet (/staff/scheda), filled in once approved: birth, codice fiscale, residence, size.
    birthDate: day(),
    birthPlace: text(),
    fiscalCode: text(),
    /** Residence: street and number. */
    address: text(),
    city: text(),
    /** CAP, five digits. */
    postalCode: text(),
    province: text(),
    region: text().$type<ItalianRegion>(),
    // Answers to the form of the sheet (shared/content/staff-form.ts), which the administration builds for each team.
    /** For the uniform: the id of the option. */
    shirtSize: text(),
    /** The contract formula, in the staff's form only: the id of the option. */
    contractType: text(),
    /** The other answers, by question id: of the forms of both teams, and of the questions taken out. */
    formAnswers: jsonb().$type<FormAnswers>().notNull().default({}),
    /** Ids of `staff_roles`: chosen in the application, then given by the administration. */
    roles: jsonb().$type<StaffRole[]>().notNull().default([]),
    /** Ids of `staff_tags`: the «Valutazione» of the administration, never shown to the person. */
    tags: jsonb().$type<string[]>().notNull().default([]),
    /** The texts of the first application form: kept as they were, no longer shown or written. */
    qualifications: text(),
    experience: text(),
    motivation: text(),
    cvFileId: uuid().references(() => files.id, { onDelete: 'set null' }),
    /**
     * Allergies, diet, notes for the canteen (health data): kept only with `usefulInfoConsentAt`. The notes are
     * the «Altro» of the food allergies.
     */
    usefulInfo: jsonb().$type<UsefulInfo>(),
    /** Allergies not to food (dust mites, cat hair…): health data under the same consent, never to the canteen. */
    nonFoodAllergies: jsonb().$type<NonFoodAllergies>(),
    /**
     * What makes the camp more welcoming for the person (dyscalculia, colour blindness…): health data under the
     * same consent, read by the administration only, never by the canteen.
     */
    otherInfo: text(),
    /** The other answers to the section of health data of the sheet's form, under the same consent. */
    healthAnswers: jsonb().$type<FormAnswers>().notNull().default({}),
    /** The consent to health data: `usefulInfo`, `nonFoodAllergies`, `otherInfo` and `healthAnswers`. */
    usefulInfoConsentAt: timestamp(tz),
    appliedAt: timestamp(tz),
    reviewedAt: timestamp(tz),
    reviewedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    /** Internal notes of the review; never shown to the candidate. */
    reviewNotes: text(),
    /** «Chiedi il reset»: the person asks the administration to reopen the availability (availabilityConfirmations). */
    availabilityResetRequestedAt: timestamp(tz),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [uniqueIndex('staff_profiles_user_key').on(t.userId), index('staff_profiles_status_idx').on(t.status)],
)

/**
 * «Formazione»: the trainings the administration proposes (docs/spec.md 3.4), for staff and v-team to say they are
 * interested; by their indicative date, the ones without one after, in the order they were added.
 */
export const trainingOptions = pgTable('training_options', {
  id: pk(),
  title: text().notNull(),
  description: text(),
  /** «Data indicativa», optional: when the training might take place. */
  date: day(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** A staff or v-team member interested in a training («Formazione»). */
export const trainingInterests = pgTable(
  'training_interests',
  {
    id: pk(),
    optionId: uuid()
      .notNull()
      .references(() => trainingOptions.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  t => [
    uniqueIndex('training_interests_option_user_key').on(t.optionId, t.userId),
    index('training_interests_user_idx').on(t.userId),
  ],
)

// ─── Sessions ──────────────────────────────────────────────────────────────────────────────────────

/** A camp session (sessione): dates, places for families, staff needed. */
export const campSessions = pgTable(
  'camp_sessions',
  {
    id: pk(),
    title: text().notNull(),
    description: text(),
    location: text().notNull(),
    startDate: day().notNull(),
    endDate: day().notNull(),
    status: text().$type<SessionStatus>().notNull().default('draft'),
    /** Places for families (titolari). Reserves are not counted. */
    familySlots: integer().notNull(),
    staffNeeded: integer().notNull().default(0),
    /** Families answer the invitation by this day. */
    responseDeadline: day(),
    /** The contract staff members sign after accepting the convocation (optional). */
    contractDocumentId: uuid().references((): AnyPgColumn => documents.id, { onDelete: 'set null' }),
    /** Internal notes. */
    notes: text(),
    /**
     * Since when the families see the lodging they have in the session, with its photos (docs/spec.md 3.11). Null
     * while the layout is still being made: the families see nothing.
     */
    lodgingsSharedAt: timestamp(tz),
    statusChangedAt: timestamp(tz),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    index('camp_sessions_start_idx').on(t.startDate),
    index('camp_sessions_status_idx').on(t.status),
    check('camp_sessions_range', sql`${t.endDate} >= ${t.startDate}`),
    check('camp_sessions_slots', sql`${t.familySlots} >= 0 and ${t.staffNeeded} >= 0`),
  ],
)

/**
 * A lodging of the camp (alloggio, docs/spec.md 3.11): the bed layout the administration enters once and
 * every session uses. A family in a session gets one (session_families.lodgingId).
 */
export const lodgings = pgTable(
  'lodgings',
  {
    id: pk(),
    /** The room or the apartment, e.g. "Camera 3". */
    name: text().notNull(),
    /** Where it is: one of the camp's places, which also groups the layout. */
    location: text().$type<LodgingLocation>().notNull(),
    /** The people who can sleep in it. */
    beds: integer().notNull(),
    /** How the beds are made. */
    singleBeds: integer().notNull().default(0),
    doubleBeds: integer().notNull().default(0),
    sofaBeds: integer().notNull().default(0),
    /** Without architectural barriers. */
    accessible: boolean().notNull().default(false),
    features: jsonb().$type<LodgingFeature[]>().notNull().default([]),
    /** Anything else worth knowing: floor, keys, who to call. */
    description: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    check('lodgings_beds', sql`${t.beds} > 0`),
    check('lodgings_bed_kinds', sql`${t.singleBeds} >= 0 and ${t.doubleBeds} >= 0 and ${t.sofaBeds} >= 0`),
    check('lodgings_location', sql`${t.location} in (${sqlList(LODGING_LOCATIONS)})`),
  ],
)

/**
 * A photo of a lodging (docs/spec.md 3.11), shown to the families placed in it once the layout is shown to them.
 * The file is the photo's own: deleting the lodging or the file deletes the photo. The app owns the table, so its
 * row level security only closes it to the other roles of the database.
 */
export const lodgingPhotos = pgTable(
  'lodging_photos',
  {
    id: pk(),
    lodgingId: uuid()
      .notNull()
      .references(() => lodgings.id, { onDelete: 'cascade' }),
    fileId: uuid()
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    /** The order of the photos, the lowest first. */
    position: integer().notNull(),
    /** Optional; also what the photo shows to who cannot see it. */
    caption: text(),
    createdAt: createdAt(),
  },
  t => [
    index('lodging_photos_lodging_idx').on(t.lodgingId, t.position),
    uniqueIndex('lodging_photos_file_key').on(t.fileId),
  ],
).enableRLS()

/**
 * A titolare holding a place (shared/utils/slots.ts, holdsSlot): only it has a lodging and a group. Used by
 * the checks below and by the queries (server/domain/sessions.ts, holdingPlace).
 */
export const holdsPlace = (t: { kind: AnyPgColumn; status: AnyPgColumn }) =>
  sql`(${t.kind} = 'slot' and ${t.status} in (${sqlList(ACTIVE_STATUSES)}))`

/** A family in a session: titolare (slot) or riserva (reserve, called in reserveRank order). */
export const sessionFamilies = pgTable(
  'session_families',
  {
    id: pk(),
    sessionId: uuid()
      .notNull()
      .references(() => campSessions.id, { onDelete: 'cascade' }),
    familyId: uuid()
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    kind: text().$type<ParticipationKind>().notNull(),
    /** Calling order among reserves, 1 first. Null for slots. */
    reserveRank: integer(),
    status: text().$type<ParticipationStatus>().notNull().default('selected'),
    invitedAt: timestamp(tz),
    respondedAt: timestamp(tz),
    declineReason: text(),
    /** Where the family sleeps; only while it holds a place (cleared when it declines or is removed). */
    lodgingId: uuid().references(() => lodgings.id, { onDelete: 'set null' }),
    /** The activity group of the family (docs/spec.md 3.12); like the lodging, only while it holds a place. */
    activityGroup: text().$type<ProgrammeGroup>(),
    /** Internal notes. */
    notes: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('session_families_session_family_key').on(t.sessionId, t.familyId),
    index('session_families_family_idx').on(t.familyId),
    // One family per lodging in a session; lodging first, for the lookups by lodging.
    uniqueIndex('session_families_lodging_session_key').on(t.lodgingId, t.sessionId),
    check('session_families_lodging', sql`${t.lodgingId} is null or ${holdsPlace(t)}`),
    check('session_families_activity_group', sql`${t.activityGroup} is null or ${holdsPlace(t)}`),
  ],
)

/** A staff or v-team member who can come to the whole of a session (docs/spec.md 3.5). */
export const sessionAvailability = pgTable(
  'session_availability',
  {
    id: pk(),
    sessionId: uuid()
      .notNull()
      .references(() => campSessions.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  t => [
    uniqueIndex('session_availability_session_user_key').on(t.sessionId, t.userId),
    index('session_availability_user_idx').on(t.userId),
  ],
)

/**
 * «Conferma le preferenze»: the sessions whose answer (yes or no, in session_availability) a staff member
 * confirmed, fixed until the administration reopens the availability, the person leaves the approved staff or
 * the session's dates change.
 */
export const availabilityConfirmations = pgTable(
  'availability_confirmations',
  {
    id: pk(),
    sessionId: uuid()
      .notNull()
      .references(() => campSessions.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  t => [
    uniqueIndex('availability_confirmations_session_user_key').on(t.sessionId, t.userId),
    index('availability_confirmations_user_idx').on(t.userId),
  ],
)

/** A staff member convoked to a session. Confirmed = accepted and, if the session has a contract, signed. */
export const sessionStaff = pgTable(
  'session_staff',
  {
    id: pk(),
    sessionId: uuid()
      .notNull()
      .references(() => campSessions.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Role in this session: lost if the administration deletes the role. */
    role: text()
      .$type<StaffRole>()
      .references(() => staffRoles.id, { onDelete: 'set null' }),
    status: text().$type<ConvocationStatus>().notNull().default('draft'),
    /** Message sent with the convocation, formatted: the HTML of shared/utils/rich-text.ts. */
    message: text(),
    sentAt: timestamp(tz),
    respondedAt: timestamp(tz),
    declineReason: text(),
    /** The activity group this person is responsible for (docs/spec.md 3.12): one per group. */
    activityGroup: text().$type<ProgrammeGroup>(),
    /** Where this person sleeps in the session (docs/spec.md 3.11): a lodging takes staff or one family. */
    lodgingId: uuid().references(() => lodgings.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('session_staff_session_user_key').on(t.sessionId, t.userId),
    index('session_staff_user_idx').on(t.userId),
    uniqueIndex('session_staff_activity_group_key').on(t.sessionId, t.activityGroup),
    // A convocation declined or withdrawn leads no group.
    check(
      'session_staff_activity_group',
      sql`${t.activityGroup} is null or ${t.status} in (${sqlList(OPEN_CONVOCATIONS)})`,
    ),
    // Nor does it sleep in a lodging.
    check('session_staff_lodging', sql`${t.lodgingId} is null or ${t.status} in (${sqlList(OPEN_CONVOCATIONS)})`),
    index('session_staff_lodging_idx').on(t.lodgingId),
  ],
)

/**
 * The week programme (docs/spec.md 3.10): one per year (`year`), and the copy a session may have of it
 * (`sessionId`), never both. A session without a copy uses the programme of the year it starts in.
 * `revision` grows at every save: a save carrying an older one is refused (two people editing).
 */
export const programmes = pgTable(
  'programmes',
  {
    id: pk(),
    year: integer(),
    sessionId: uuid().references(() => campSessions.id, { onDelete: 'cascade' }),
    content: jsonb().$type<ProgrammeContent>().notNull(),
    revision: integer().notNull().default(1),
    updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('programmes_year_key').on(t.year),
    uniqueIndex('programmes_session_key').on(t.sessionId),
    check('programmes_owner', sql`(${t.year} is null) <> (${t.sessionId} is null)`),
  ],
)

/**
 * A year of end-of-session feedback imported from outside (docs/spec.md 3.13): the 2026 pages of the camp,
 * kept whole. Administration only; the staff part has names.
 */
export const feedbackArchives = pgTable('feedback_archives', {
  year: integer().primaryKey(),
  data: jsonb().$type<FeedbackArchive>().notNull(),
  /** Where it came from, e.g. the address of the pages. */
  source: text(),
  importedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  importedAt: timestamp(tz).notNull().defaultNow(),
})

/**
 * The end-of-session questionnaire of a family (docs/spec.md 3.13), one per family and session, sent once.
 * The administration reads it only summed up with the others of the year, the family as a number.
 */
export const feedbackResponses = pgTable(
  'feedback_responses',
  {
    id: pk(),
    sessionId: uuid()
      .notNull()
      .references(() => campSessions.id, { onDelete: 'cascade' }),
    familyId: uuid()
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    /** Votes from 1 to 5 by label: the activities of the session's programme (and, once, FEEDBACK_VOTES). */
    votes: jsonb().$type<Record<string, number>>().notNull(),
    /** The answers to the questions of the form, by question id, only the ones filled in. */
    answers: jsonb().$type<FormAnswers>().notNull(),
    createdAt: createdAt(),
  },
  t => [
    uniqueIndex('feedback_responses_session_family_key').on(t.sessionId, t.familyId),
    index('feedback_responses_family_idx').on(t.familyId),
  ],
)

// ─── Documents and signatures ──────────────────────────────────────────────────────────────────────

/** A document uploaded by the administration (PDF), to read or to sign. */
export const documents = pgTable(
  'documents',
  {
    id: pk(),
    title: text().notNull(),
    description: text(),
    category: text().$type<DocumentCategory>().notNull(),
    /** Its PDF; null for a link. */
    fileId: uuid().references(() => files.id, { onDelete: 'restrict' }),
    /** Or the address it opens (http or https, as `new URL()` writes it): to read, never to sign. */
    url: text(),
    requiresSignature: boolean().notNull().default(true),
    /**
     * A document the gestionale prepares for one family, the release of one of its people (server/domain/releases.ts),
     * with the digest of the data it was made from, a dot, the digest of its text: never edited, assigned or
     * restored by hand.
     */
    familyId: uuid().references(() => families.id, { onDelete: 'cascade' }),
    /**
     * The person of the family the release is for (02/12/2026): null on the release of before, one per family.
     * Set null when the card goes, and the release archived with it.
     */
    memberId: uuid().references((): AnyPgColumn => familyMembers.id, { onDelete: 'set null' }),
    /**
     * Or for one staff or v-team member, the PDF of their personal sheet (server/domain/staff-sheets.ts), with
     * the digest of the sheet in `sourceDigest`: the same rules.
     */
    staffUserId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    sourceDigest: text(),
    /** In the «Risorse» of who sees it: to accept (each approved person of the teams, or family, asked) or to consult. */
    staffResource: text().$type<StaffResourceMode>(),
    /** Which teams see it there, or the families; always with `staffResource`. Null: only who it is assigned to. */
    visibility: text().$type<ResourceVisibility>(),
    /** Set when the document belongs to one session (e.g. its contract). */
    sessionId: uuid().references((): AnyPgColumn => campSessions.id, { onDelete: 'set null' }),
    /**
     * The area of the administration the document belongs to (server/domain/admin-areas.ts, R4): it edits, assigns,
     * archives it. A release `family`, a personal sheet the team of its person, the others by who they are for.
     */
    area: text().$type<DocumentArea>().notNull(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    archivedAt: timestamp(tz),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    index('documents_session_idx').on(t.sessionId),
    // One sheet in force per person: the new one is inserted after the old one is archived.
    uniqueIndex('documents_staff_sheet_key')
      .on(t.staffUserId)
      .where(sql`${t.archivedAt} is null`),
    // One release in force per person, as for the sheets.
    uniqueIndex('documents_member_release_key')
      .on(t.memberId)
      .where(sql`${t.archivedAt} is null`),
    check('documents_member', sql`${t.memberId} is null or ${t.familyId} is not null`),
    check('documents_area', sql`${t.area} in (${sqlList(DOCUMENT_AREAS)})`),
    check('documents_source', sql`(${t.fileId} is null) <> (${t.url} is null)`),
    check('documents_link', sql`${t.url} is null or (${t.url} ~ '^https?://' and not ${t.requiresSignature})`),
    // A document the gestionale prepares for one person is in nobody's «Risorse».
    check(
      'documents_visibility',
      sql`(${t.visibility} is null) = (${t.staffResource} is null) and (${t.visibility} is null or (${t.visibility} in (${sqlList(RESOURCE_VISIBILITIES)}) and ${t.familyId} is null and ${t.staffUserId} is null))`,
    ),
  ],
)

/**
 * Who opened each resource (docs/spec.md 3.6): a row each time someone who is not an admin opens its file or its
 * link, openings a few minutes apart once (server/domain/document-views.ts). The app owns the table, so its row
 * level security only closes it to the other roles of the database.
 */
export const documentViews = pgTable(
  'document_views',
  {
    id: pk(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    viewedAt: timestamp(tz).notNull().defaultNow(),
  },
  t => [
    index('document_views_document_idx').on(t.documentId, t.userId, t.viewedAt),
    index('document_views_user_idx').on(t.userId),
  ],
).enableRLS()

/**
 * A document assigned to one person. Signing is a simple electronic signature (FES) confirmed by a
 * one-time code sent by email; the record keeps who, when, from where and the SHA-256 of the original.
 */
export const signatureRequests = pgTable(
  'signature_requests',
  {
    id: pk(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    /** The account asked to sign or read; null when `memberId` signs. */
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    /**
     * Or who signs without an account (04/12/2026): an adult of a family who signs their own release (cardSigner
     * `self`), by the link of their email (server/domain/signature-links.ts) and a code sent to the email of their card.
     * Emptied when the card is removed: what was signed stays, with the typed name (what was not is cancelled first).
     */
    memberId: uuid().references(() => familyMembers.id, { onDelete: 'set null' }),
    sessionId: uuid().references(() => campSessions.id, { onDelete: 'set null' }),
    status: text().$type<SignatureStatus>().notNull().default('pending'),
    dueDate: day(),
    requestedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    requestedAt: timestamp(tz).notNull().defaultNow(),
    remindedAt: timestamp(tz),
    otpHash: text(),
    otpExpiresAt: timestamp(tz),
    otpAttempts: integer().notNull().default(0),
    signedAt: timestamp(tz),
    /** Full name typed by the signer. */
    signedName: text(),
    signedIp: text(),
    signedUserAgent: text(),
    /** SHA-256 of the original file at the moment of signing. */
    documentSha256: text(),
    /** The original with the signature certificate page appended. */
    signedFileId: uuid().references(() => files.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('signature_requests_document_user_key').on(t.documentId, t.userId),
    // One request per person and document, and the requests of a card found by it (the family's Documenti).
    uniqueIndex('signature_requests_member_document_key')
      .on(t.memberId, t.documentId)
      .where(sql`${t.memberId} is not null`),
    index('signature_requests_user_idx').on(t.userId),
    index('signature_requests_status_idx').on(t.status),
    // An account or a card, never both; neither once the card of who signed is removed.
    check('signature_requests_signer', sql`${t.userId} is null or ${t.memberId} is null`),
  ],
)

/** Documents uploaded by a family or a staff member (certificates, IDs, diagnoses, titles). */
export const personalDocuments = pgTable(
  'personal_documents',
  {
    id: pk(),
    /** The account the document belongs to. */
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyMemberId: uuid().references(() => familyMembers.id, { onDelete: 'set null' }),
    category: text().$type<PersonalDocumentCategory>().notNull(),
    title: text().notNull(),
    fileId: uuid()
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    /**
     * The question of the person's form the file was uploaded for (a question of kind `file`: the card of a member, or
     * the sheet of staff and v-team), whose answer is the id of this document (server/domain/form-files.ts). Null for
     * the documents uploaded from Documenti.
     */
    formQuestion: text(),
    notes: text(),
    uploadedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  t => [index('personal_documents_user_idx').on(t.userId)],
)

// ─── Communications ────────────────────────────────────────────────────────────────────────────────

/** A message written in the dashboard and sent to an audience. */
export const communications = pgTable(
  'communications',
  {
    id: pk(),
    subject: text().notNull(),
    /** Formatted: the HTML of shared/utils/rich-text.ts. */
    body: text().notNull(),
    audience: jsonb().$type<SavedAudience>().notNull(),
    sessionId: uuid().references(() => campSessions.id, { onDelete: 'set null' }),
    recipientCount: integer().notNull().default(0),
    /**
     * The area of the administration that reads it (server/domain/admin-areas.ts, R5), written at every save from who
     * writes and to whom: drafts are changed only by who wrote them, or by the general area.
     */
    area: text().$type<AdminArea>().notNull(),
    sentBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    sentAt: timestamp(tz),
    createdAt: createdAt(),
  },
  t => [
    index('communications_session_idx').on(t.sessionId),
    check('communications_area', sql`${t.area} in (${sqlList(ADMIN_AREAS)})`),
  ],
)

/**
 * A saved message the composer starts from ("Convocazione staff"). Subject and body may hold the fields
 * filled for each recipient ({nome}, {sessione}, {date}) and parts in square brackets to complete by hand.
 */
export const messageTemplates = pgTable(
  'message_templates',
  {
    id: pk(),
    name: text().notNull(),
    subject: text().notNull(),
    /** Formatted: the HTML of shared/utils/rich-text.ts. */
    body: text().notNull(),
    /** Every area uses it; only this area, and the general one, change or delete it (docs/spec.md 3.18). */
    area: text().$type<AdminArea>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [check('message_templates_area', sql`${t.area} in (${sqlList(ADMIN_AREAS)})`)],
)

/**
 * An automatic email the administration changed in Comunicazioni › Automatiche: switched off, or with its own
 * texts. An email without a row leaves, with the texts of shared/utils/automatic-emails.ts.
 */
export const automaticEmails = pgTable('automatic_emails', {
  /** The email's key, e.g. 'session.invite' (AUTOMATIC_EMAILS). */
  key: text().primaryKey(),
  /** Off: its event no longer sends it (deliver() records it as `disabled`); it can still be sent by hand. */
  active: boolean().notNull().default(true),
  /** The texts written in the dashboard; null keeps the defaults. */
  texts: jsonb().$type<EmailTexts>(),
  updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
})

/** Every email the platform sends (or simulates), automatic or from a communication. */
export const emailLog = pgTable(
  'email_log',
  {
    id: pk(),
    /** Template key, e.g. 'auth.invite', 'session.invite', 'communication'. */
    template: text().notNull(),
    toEmail: text().notNull(),
    toUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    subject: text().notNull(),
    /** The HTML sent; null for emails that carry access links or codes. */
    html: text(),
    /** The plain text of an email waiting in the queue; cleared once it has left. */
    textBody: text(),
    status: text().$type<EmailStatus>().notNull(),
    providerId: text(),
    error: text(),
    communicationId: uuid().references(() => communications.id, { onDelete: 'set null' }),
    sessionId: uuid().references(() => campSessions.id, { onDelete: 'set null' }),
    /**
     * The contact of the «Anagrafica» a mailing email is for: it carries the link to stop receiving them, leaves
     * after the other emails, and not at all when the contact unsubscribes while it waits.
     */
    contactId: uuid().references((): AnyPgColumn => contacts.id, { onDelete: 'set null' }),
    /**
     * The release that an email to who signs it without an account opens: its link is not stored, so while it waits
     * in the queue this is what writes it again when it leaves.
     */
    signatureRequestId: uuid().references(() => signatureRequests.id, { onDelete: 'set null' }),
    /**
     * The area of the administration whose log shows it (server/domain/admin-areas.ts, R6), written when it leaves:
     * it stays when the account goes or the contact changes kind.
     */
    area: text().$type<AdminArea>().notNull().default('general'),
    /** When it left or may have left: every row with a value counts against that day's limit. */
    sentAt: timestamp(tz),
    createdAt: createdAt(),
  },
  t => [
    index('email_log_created_idx').on(t.createdAt),
    index('email_log_sent_idx').on(t.sentAt),
    index('email_log_status_idx').on(t.status, t.createdAt),
    index('email_log_user_idx').on(t.toUserId),
    index('email_log_communication_idx').on(t.communicationId),
    index('email_log_session_idx').on(t.sessionId),
    index('email_log_contact_idx').on(t.contactId),
    index('email_log_signature_request_idx')
      .on(t.signatureRequestId)
      .where(sql`${t.signatureRequestId} is not null`),
    index('email_log_area_idx').on(t.area, t.createdAt),
    check('email_log_area', sql`${t.area} in (${sqlList(ADMIN_AREAS)})`),
  ],
)

// ─── Anagrafica ────────────────────────────────────────────────────────────────────────────────────

/**
 * A person the camp keeps in touch with (docs/spec.md 3.16), with an account or without: added by hand or
 * pasted in bulk by the administration, or entered by themselves with their account (server/domain/contacts.ts,
 * enterRegistry). The account, if any, is found by the email, never linked by id.
 */
export const contacts = pgTable(
  'contacts',
  {
    id: pk(),
    kind: text().$type<ContactKind>().notNull(),
    /** '' when the list it came from had no name. */
    firstName: text().notNull().default(''),
    lastName: text().notNull().default(''),
    /** Always lowercase: one contact per address. */
    email: text().notNull(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('contacts_email_key').on(t.email),
    index('contacts_name_idx').on(t.lastName, t.firstName),
    check('contacts_kind', sql`${t.kind} in (${sqlList(CONTACT_KINDS)})`),
  ],
)

/**
 * The addresses that asked for no more messages (the link in every message to a contact, or the administration for
 * them). By address, not on the contact: one deleted and imported again is still not written to.
 */
export const mailingOptOuts = pgTable('mailing_opt_outs', {
  /** Always lowercase. */
  email: text().primaryKey(),
  createdAt: createdAt(),
}).enableRLS()

/** A group of contacts the administration makes («Famiglie 2026», «Donatori»): a contact can be in many. */
export const contactGroups = pgTable(
  'contact_groups',
  {
    id: pk(),
    name: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [uniqueIndex('contact_groups_name_key').on(sql`lower(${t.name})`)],
)

export const contactGroupMembers = pgTable(
  'contact_group_members',
  {
    contactId: uuid()
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    groupId: uuid()
      .notNull()
      .references(() => contactGroups.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  t => [primaryKey({ columns: [t.contactId, t.groupId] }), index('contact_group_members_group_idx').on(t.groupId)],
)

// ─── Audit ─────────────────────────────────────────────────────────────────────────────────────────

/** Sensitive actions: status changes, reviews, signatures, health data changes, account changes. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: pk(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    /** e.g. 'session.status', 'staff.review', 'signature.sign', 'member.health_update'. */
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: uuid(),
    data: jsonb().$type<Record<string, unknown>>(),
    ip: text(),
    createdAt: createdAt(),
  },
  t => [index('audit_log_created_idx').on(t.createdAt), index('audit_log_entity_idx').on(t.entityType, t.entityId)],
)

// ─── Relations (for db.query.<table>.findMany({ with })) ───────────────────────────────────────────

export const usersRelations = relations(users, ({ one, many }) => ({
  family: one(families, { fields: [users.id], references: [families.userId] }),
  staffProfile: one(staffProfiles, { fields: [users.id], references: [staffProfiles.userId] }),
  availability: many(sessionAvailability),
  convocations: many(sessionStaff),
  signatureRequests: many(signatureRequests),
  personalDocuments: many(personalDocuments),
}))

export const familiesRelations = relations(families, ({ one, many }) => ({
  user: one(users, { fields: [families.userId], references: [users.id] }),
  members: many(familyMembers),
  participations: many(sessionFamilies),
}))

export const familyMembersRelations = relations(familyMembers, ({ one }) => ({
  family: one(families, { fields: [familyMembers.familyId], references: [families.id] }),
}))

export const staffProfilesRelations = relations(staffProfiles, ({ one }) => ({
  user: one(users, { fields: [staffProfiles.userId], references: [users.id] }),
  cvFile: one(files, { fields: [staffProfiles.cvFileId], references: [files.id] }),
}))

export const campSessionsRelations = relations(campSessions, ({ one, many }) => ({
  families: many(sessionFamilies),
  staff: many(sessionStaff),
  availability: many(sessionAvailability),
  documents: many(documents),
  contractDocument: one(documents, { fields: [campSessions.contractDocumentId], references: [documents.id] }),
}))

export const sessionFamiliesRelations = relations(sessionFamilies, ({ one }) => ({
  session: one(campSessions, { fields: [sessionFamilies.sessionId], references: [campSessions.id] }),
  family: one(families, { fields: [sessionFamilies.familyId], references: [families.id] }),
}))

export const sessionStaffRelations = relations(sessionStaff, ({ one }) => ({
  session: one(campSessions, { fields: [sessionStaff.sessionId], references: [campSessions.id] }),
  user: one(users, { fields: [sessionStaff.userId], references: [users.id] }),
}))

export const sessionAvailabilityRelations = relations(sessionAvailability, ({ one }) => ({
  session: one(campSessions, { fields: [sessionAvailability.sessionId], references: [campSessions.id] }),
  user: one(users, { fields: [sessionAvailability.userId], references: [users.id] }),
}))

export const documentsRelations = relations(documents, ({ one, many }) => ({
  file: one(files, { fields: [documents.fileId], references: [files.id] }),
  session: one(campSessions, { fields: [documents.sessionId], references: [campSessions.id] }),
  requests: many(signatureRequests),
}))

export const signatureRequestsRelations = relations(signatureRequests, ({ one }) => ({
  document: one(documents, { fields: [signatureRequests.documentId], references: [documents.id] }),
  user: one(users, { fields: [signatureRequests.userId], references: [users.id] }),
  session: one(campSessions, { fields: [signatureRequests.sessionId], references: [campSessions.id] }),
  signedFile: one(files, { fields: [signatureRequests.signedFileId], references: [files.id] }),
}))

export const personalDocumentsRelations = relations(personalDocuments, ({ one }) => ({
  user: one(users, { fields: [personalDocuments.userId], references: [users.id] }),
  member: one(familyMembers, { fields: [personalDocuments.familyMemberId], references: [familyMembers.id] }),
  file: one(files, { fields: [personalDocuments.fileId], references: [files.id] }),
}))

export const communicationsRelations = relations(communications, ({ one, many }) => ({
  session: one(campSessions, { fields: [communications.sessionId], references: [campSessions.id] }),
  emails: many(emailLog),
}))

export const emailLogRelations = relations(emailLog, ({ one }) => ({
  communication: one(communications, { fields: [emailLog.communicationId], references: [communications.id] }),
}))
