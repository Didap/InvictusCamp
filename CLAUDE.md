# Invictus Camp · Gestionale

Internal management app of Invictus Camp, the recreational therapy camp in Maruggio (TA) for families
with a child or teenager with a disability. Three roles: administration, families, staff. Italian UI.

- **PRODUCT.md**: who it is for, what it promises, principles. The authority on product decisions.
- **DESIGN.md**: the visual system. The authority on how things look.
- **docs/spec.md**: roles, pages, flows and their states, emails, privacy. The authority on behaviour.
- **docs/BUILD.md**: the first build: areas, contracts between them, rules.

## Stack and commands

Nuxt 4 (`app/` directory, SPA: `ssr: false`), Nuxt UI 4 (Tailwind 4), nuxt-auth-utils (email + password,
sealed cookie), PostgreSQL 17 + Drizzle ORM (postgres.js), zod 4, Resend, pdf-lib, vitest, Playwright.
Package manager: pnpm.

```bash
pnpm db:up                 # Postgres in Docker (container invictuscamp-db, port 5436)
pnpm db:generate           # after editing server/db/schema.ts
pnpm db:migrate            # apply migrations (one line)
pnpm dev                   # http://localhost:3080
pnpm db:seed [--fresh]     # demo data through the dev server: admin@ famiglia@ staff@ candidato@ nuova@
                           #   invictuscamp.local, password invictus-demo
pnpm test                  # unit + database tests (the db project recreates invictuscamp_test)
pnpm exec vue-tsc -b --noEmit 2>&1 | grep "error TS"     # typecheck, filtered
node scripts/page-check.mjs "/admin/sessioni/{session}" --as admin [--mobile]   # one page: errors + screenshot
node --env-file=.env.prod scripts/page-check.mjs /admin --as <email>   # same in production: real account and ids,
                           #   .env.prod (git-ignored) with INVICTUS_BASE_URL and INVICTUS_PASSWORD
node scripts/check-pages.mjs                # every page of every role, desktop and phone
node scripts/check-contrast.mjs             # the palette passes WCAG AA (DESIGN.md, Verified Rule)
node scripts/check-icons.mjs                # every i-lucide-* icon exists
node scripts/ci-local.mjs                   # local CI: format, types, icons, contrast, unit, db, build
node --env-file-if-exists=.env scripts/create-calendar.mjs [--apply --by <admin>]   # 2027 sessions as drafts
node --env-file-if-exists=.env scripts/import-feedback.mjs <folder> [--apply --by <admin>]   # feedback 2026 pages
```

Every check prints a few lines and exits with a code: read the outcome, not logs.

## Layout

```
app/
  pages/          public auth pages, account, admin/*, famiglia/*, staff/*, firma/[id]
  layouts/        default (dashboard shell), auth (public pages)
  components/ic/  shared building blocks <Ic...>: Page, Screen, Section, StatusBadge, StatCard, DataList,
                  CalendarMonth, FileUpload, FileLink, PdfViewer, PasswordInput, EmailSent, Logo, ConfirmModal, ReadingPage
  components/<area>/   sessions, staff, families, documents, communications, dashboard, users, programme, lodgings, feedback,
                       groups
  composables/    useApi, useApiFetch, useEnums, useConfirm, useNav
  utils/errors.ts notifyError, notifySuccess, apiErrorMessage
server/
  db/schema.ts    the data model (read it first); migrations in db/migrations
  api/            auth, account, files, documents (opening a link), dev (development only), admin/*, family/*,
                  staff/*, signatures/*
  utils/          auto-imported: db, auth (requireAdmin/Family/Staff), validation, rate-limit, email
                  (deliver), files, audit
  domain/         explicit imports, testable against a real database: tokens, storage, audit,
                  signature-requests, seed, errors (h3-compatible createError), and one module per area
  emails/         layout + one template file per area; templates return EmailMessage
shared/
  utils/          constants (every enumeration + ENUM_META labels/icons/colours), dates, format,
                  session-status, slots, routes
  schemas/        zod schemas shared by UForm and parseBody
  types/          DTOs of the API, jsonb shapes, the session user
  content/        forms.ts (the forms the admin builds, table questionnaires: family, feedback, the members' cards,
                  one per group: adults, youngWithCondition, youngWithoutCondition, and the sheets of the teams:
                  staff, volunteer), family-form.ts, member-form.ts, feedback-form.ts, staff-form.ts (the starting
                  questions of each)
                  programme-template.ts (the model week: Nicola's 2027 draft)
                  privacy.ts (the privacy notice, /privacy)
                  towns.ts (km by road from the camp: «Diurne» and «Residenziali», shared/utils/stay.ts)
tests/unit, tests/db   vitest projects `unit` and `db`
```

## Rules

- **Access**: every API handler starts with `requireAdmin` / `requireFamily` / `requireStaff`; ids from the
  client are checked against ownership; never return `users` rows as they are (password hash). `requireAdmin(event,
  ...areas)` names the areas of the administration the handler serves (docs/spec.md 3.18; the table in
  `tests/unit/admin-areas.test.ts` must list it); rules on single records and lists come from
  `server/domain/admin-areas.ts`, never written again in a handler.
- **Validation**: `parseBody` / `parseQuery` with the zod schema from `shared/schemas`, the same one the
  form uses.
- **Domain logic** that spans tables or sends emails lives in `server/domain/<area>.ts`, returns
  `EmailMessage[]`; handlers run it in a transaction and call `deliver()` after the commit.
- **Emails**: `deliver()` sends with Resend or records them as simulated; everything lands in `email_log`.
  Access links and codes are `sensitive` (not stored). No health details in emails.
- **Forms** (`shared/types/forms.ts`, `shared/utils/forms.ts`): what families and staff answer is built by the admin,
  with conditions; a question the code reads needs a lock in `shared/content/forms.ts`, answers are by question and
  option id. The section `reserved` of a form is health data: behind the consent, last, never required.
- **Health data** (`family_members.disability`, `.useful_info`, `.form_answers`; of the staff `staff_profiles.useful_info`,
  `.non_food_allergies`, `.other_info`, `.health_answers`): only after the explicit consent, only in the family's (or
  the person's) pages, the admin family page and the Mensa tab of a session (allergies, diets, food selectivity
  with names, reading audited), audited on change. Of the administration, those of the families to the areas Generale
  and Famiglie (the Mensa, staff and v-team included, too), those of staff and v-team to Generale only. The administration opening a certificate or a diagnosis is audited
  too (`document.health_view`). The admin family list shows only the ages
  of the members with a condition (`hasDisability`), never the details (the type of condition
  and the answers of the cards are audited filters, never columns); the CSV export shows neither.
- **Resources**: a `documents` row is a PDF (`fileId`) or a link (`url`), exactly one, with who sees it
  (`visibility`). What is not an admin's opening goes through the endpoints that record it in `document_views`; the
  address of a link never travels in a DTO or an email of families and staff.
- **Privacy notice**: `shared/content/privacy.ts` tells what is collected, why, who reads it and where it goes: a
  change to any of these (a new field, a new reader, a new supplier) changes its text and `PRIVACY_UPDATED`. Nothing
  is loaded from other sites.
- **Files**: never public; upload with `readUpload` + `saveFile`, download through an authorised endpoint.
- **Imports**: shared code explicitly from `#shared/...`; domain and email modules with explicit imports
  only (no auto-imports) so tests can load them.
- **Client**: data with `useApiFetch` / `useApi()`; errors with `notifyError`; statuses with
  `<IcStatusBadge>`; dates with `#shared/utils/format`; destructive or email-sending actions through
  `useConfirm()` saying how many emails leave. With the typed `$fetch` of `useApi()`, build a dynamic URL
  as `const url: string` first: a template route can hit "excessive stack depth" or allow only GET.
- **Design** (DESIGN.md): semantic classes, never raw colours; one primary action per view; Italian copy
  with "tu", no em dashes; WCAG 2.2 AA; every page works at 390px.

## Infrastructure

- Local: Postgres 17 in Docker (`docker-compose.yml`).
- Production: Coolify on a Hetzner server, deployed at every push on `main` (`dashboard.invictuscamp.it`, also
  `invictuscamp.didap.it`); database on Supabase, London, through its pooler in session mode (`DATABASE_URL`); emails
  with Resend. The privacy notice (`shared/content/privacy.ts`) names these suppliers and where they are: changing one
  changes its text. The app uses plain Postgres. `scripts/migrate.mjs` can create a role and a database of its own
  through `DATABASE_ADMIN_URL` on the first start, as on the `shared-postgres` of the first deployment.
- `Dockerfile` builds the server and runs the migrations at start; uploads need a persistent volume
  (`NUXT_UPLOADS_DIR`).

## Workflow

Work on a branch and open a PR. Before asking for the merge: green local CI (`node scripts/ci-local.mjs`),
then `/code-review` on the PR and `/simplify` on its changes, fixes committed, CI green again.
