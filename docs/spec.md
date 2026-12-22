# Specification · Sprint 1

What the gestionale does and how each flow behaves. PRODUCT.md says why, DESIGN.md how it looks,
docs/BUILD.md who builds what. Data model: `server/db/schema.ts`; enumerations: `shared/utils/constants.ts`.

## 0. Words

- **Sessione**: a period of the camp (dates, place, `familySlots` places for families, `staffNeeded`).
- **Titolare** (`kind: slot`): a family holding one of the places of a session.
- **Riserva** (`kind: reserve`): a family waiting, in `reserveRank` order, for a place to free up.
- **Invito**: a family is asked to confirm or decline its place. Sent when the session changes status.
- **Candidatura**: a person's application to the staff. **Staff approvato**: an accepted application.
- **Candidatura (famiglia)**: the family data sent the first time (`formSubmittedAt`). The families list
  (`/admin/famiglie`) shows its date and time and sorts by it; the families that have not sent their data come last.
- **Squadra**: the staff side has two teams, **Staff** and **V-team** (volunteers), each with its roles.
- **Disponibilità**: a staff or v-team member says «Sono disponibile» for a whole session (never part of it).
- **Convocazione**: a staff member called to a session. **Confermata** = accepted and, if the session
  has a contract, contract signed (derived, not stored).
- **Firma**: a simple electronic signature (FES) confirmed by a one-time code sent by email.
- **Risorsa**: a PDF or a link of the administration. **Visibilità**: who finds it in their «Risorse»: one team, both,
  the families, or nobody (only who it is assigned to).

## 1. Roles

| | Administration | Family | Staff |
|---|---|---|---|
| Sessions | all, every action | their own, after being invited | their own, after a convocation |
| Families | all, health details included | their own | no |
| Staff | all | no | their own |
| Resources and documents | add, choose who sees them, assign, follow who signed and who opened them | sign their own, upload personal ones, read the families' resources | sign their own, upload personal ones, read their team's resources |
| Communications | write, send, read the log | receive | receive |
| Accounts | invite, delete and restore, reset | their own | their own |

The server enforces this on every request (`requireAdmin`, `requireFamily`, `requireStaff`); the client
middleware only keeps people on their own pages. A family or staff member never sees another person's data.

## 2. Pages

Public: `/accedi`, `/registrati` (family), `/candidati` (staff), `/password-dimenticata`,
`/reimposta-password?token`, `/invito?token`, `/verifica-email?token`, `/privacy`, `/disiscrizione/:contactId` (3.16).

Administration: `/admin` (Panoramica), `/admin/sessioni`, `/admin/sessioni/nuova`, `/admin/sessioni/:id`
(tabs Panoramica, Famiglie, Alloggi, Gruppi, Mensa, Staff, V-team, Programma, Risorse, Comunicazioni), `/admin/famiglie`,
`/admin/famiglie/:id`, `/admin/staff`, `/admin/staff/:userId`, `/admin/v-team`, `/admin/v-team/:userId`,
`/admin/moduli`, `/admin/moduli/:key` (3.8; the old `/admin/famiglie/moduli` addresses redirect), `/admin/formazione` (3.4),
`/admin/risorse`, `/admin/risorse/personali`, `/admin/risorse/:id` (the old `/admin/documenti` addresses redirect),
`/admin/comunicazioni`, `/admin/comunicazioni/nuova`, `/admin/comunicazioni/:id`, `/admin/programma`,
`/admin/programma/:year` (3.10), `/admin/alloggi` (3.11), `/admin/feedback` (3.13), `/admin/anagrafica` (3.16),
`/admin/utenti`.

Family: `/famiglia` (home), `/famiglia/sessioni`, `/famiglia/profilo` (the family data, 3.8),
`/famiglia/membri`, `/famiglia/documenti`, `/famiglia/risorse`, `/famiglia/programma/:sessionId`,
`/famiglia/questionario/:sessionId` (3.13). Staff: `/staff` (home), `/staff/scheda`,
`/staff/disponibilita`, `/staff/convocazioni`, `/staff/sessioni`, `/staff/documenti`, `/staff/formazione`,
`/staff/risorse`,
`/staff/programma/:sessionId`.
Everyone: `/account`, `/firma/:requestId`, `/guida` (3.15), `/privacy` (3.17, open to who is signed out too).

## 3. Flows

### 3.1 Accounts (foundation, done)

- A family registers at `/registrati` (family name, referent with birth date, email, phone, password, privacy):
  user `family`, a `families` row and the referent as first member (an adult, born with the birth date); an
  email confirms the address (7 days, `LINK_VALIDITY_HOURS`).
  Sign-in is refused until the address is confirmed. The "Partecipa" or "Iscriviti" button of the camp's
  website links here. Once in, the first thing to do is the family data (3.8).
- A staff member applies at `/candidati` with name, surname, email, phone, password and the CV as PDF: user
  `staff` and a `staff_profiles` row `registered` with the CV; same confirmation, and confirming the address
  sends the application (3.4). `/candidati?squadra=v-team` (the v-team link of «Accedi») gives the row the
  v-team.
- Passwords have at least 8 characters.
- The administration invites any role (`/admin/utenti`): user `invited` without password and an
  invitation email (7 days). Choosing the password activates the account. For a family the invitation also
  creates the `families` row; for staff the profile (`registered`, or `approved` when the administration
  says so).
- Password reset by email (24 hours). Changing the password closes the sessions on other devices.
- «Elimina l’account» (from the menu of its row in `/admin/utenti`, of the family page, of the staff page), never your
  own nor the last administrator. The confirmation says first what happens, which the server decides:
  - **nothing to keep** (no session that reached it, as a family invited or as staff with a convocation sent, also
    declined; no signature; no file or document uploaded or made for it; for the administration, nothing done in the
    audit log but its own sign-ins): the account is erased with its data (`user.erase`, with the email, to show it);
  - **otherwise** it is deleted (`disabled`, «Eliminato», `user.delete`): it cannot sign in, its open sessions stop at the
    next request and its links stop working; its signatures still to give are cancelled; no list, search, choice or
    audience shows it, but a closed session where it came (confirmed, accepted) keeps it. Its data stay for the
    five years of the privacy notice. `/admin/utenti` shows it with «Mostra gli eliminati», where «Ripristina»
    brings it back (`active`, or `invited` without a password; `user.restore`); what it left (sessions, signatures,
    the groups of the Anagrafica) does not come back. Its page (family, staff) is only to read.
  Either way it first leaves the sessions still open (as «Togli» and «Annulla la convocazione», without emails) and
  the Anagrafica, with its groups (a contact of another type stays). No email leaves. Only an active administrator
  deletes. An address of a deleted account cannot register again nor be invited: it is restored; nor does a deleted
  family account move to the administration.
- A family account can move to the administration («Sposta nell’amministrazione», from the menu of its row): same
  account, email and password; the family goes with all it holds (members, participations, questionnaires,
  documents, signatures, the account's files), as if the account were deleted and an administrator invited. In the
  Anagrafica its address passes from «Famiglia» to «Altro». Open sessions stop, so the next sign-in is as
  administration. No email; audited as `user.role_change`. Not for staff, whose history stays with the sessions.

### 3.2 Life of a session

The 2027 calendar (`shared/content/calendar-2027.ts`) has 25 sessions numbered through the year: S1-S5
spring weekends (Friday to Sunday), S6-S18 summer weeks (Monday to Friday), S19-S25 autumn weekends.
Titles say the number and the kind ("Sessione 19 · Weekend d’autunno"), not the dates, which every list and
page, and the body of every email, show beside them. `scripts/create-calendar.mjs --apply --by <admin>`
creates them as drafts in a database, in the name of that administrator (audited), skipping a session
whose title is already there (cancelled or moved too) or whose days a session not cancelled takes; the
demo seed uses the same calendar. The admin Panoramica lists the next session and the three after it.

`draft` (Bozza) → `inviting` (Inviti aperti) → `confirmed` (Confermata) → `completed` (Conclusa);
`cancelled` (Annullata) from any of the first three. No other moves (`shared/utils/session-status.ts`).
Every move is a button of the administration that first shows what it sends and to how many people.

| Move | Families | Emails |
|---|---|---|
| draft → inviting | titolari `selected` → `invited`; reserves `selected` → `invited` | `session.invite` to titolari (with the answer deadline), `session.reserve` to reserves |
| inviting → confirmed | none | `session.confirmed` to titolari `confirmed` |
| confirmed → completed | none (the questionnaire opens, 3.13) | `session.feedback` to titolari `confirmed` |
| any → cancelled | `selected`/`invited`/`confirmed` → `cancelled`; staff convocations `sent`/`accepted` → `cancelled` (drafts deleted) and their pending contract requests cancelled, unless another accepted convocation of the person, in an open session, has the same contract | `session.cancelled` to those who had been invited (not to `selected`); `staff.convocation_cancelled` to staff whose convocation had been sent |

Moves to `completed` and `cancelled` are final: the confirmation says so ("Non si può tornare indietro").

While the session is `inviting` or `confirmed`, a family added as titolare is invited at once
(`session.invite`), a reserve gets `session.reserve`. In `draft` nothing is sent. "Ogni invito ad una
sessione avviene al cambio di stato": the status change is the moment invitations leave.

### 3.3 Families in a session: places and reserves

- `familySlots` places. Titolari `selected`, `invited` or `confirmed` hold a place; adding a titolare when
  no place is free is refused (add as reserve instead). Reserves are unlimited, ordered by `reserveRank`.
- A family answers an invitation from `/famiglia/sessioni` or its home: **Conferma** (`confirmed`) or
  **Rinuncia** with an optional reason (`declined`, the place frees up). Answers are allowed while the
  session is `inviting` or `confirmed`; after the answer deadline the button still works and the
  administration sees the date.
- The administration can also record an answer received by phone (same effect, audit `participation.answer_by_admin`).
- «Scarica le famiglie (CSV)» downloads the families of the session: referent, email, phone (the family's, else the
  account's), city, place, status, answer; no health details (audit `session.export`).
- In the card of a session ahead, once the layout of the lodgings is shown to the families, **Il tuo alloggio**:
  the lodging the family has, with its photos (3.11).
- **Storico** on `/famiglia/sessioni`: the past sessions, the declined and the cancelled ones. For a session
  the family was confirmed in that is over (completed, or past its last day): its activity group and who led it
  (an accepted convocation), its lodging with its area, and the programme when there is one.
- When a place is free, **Chiama la riserva** promotes the first waiting reserve (or the chosen one) to
  titolare: `kind: slot`, `reserveRank: null`; in `inviting`/`confirmed` it becomes `invited` and receives
  `session.slot_offered` ("si è liberato un posto"); in `draft` it becomes `selected`. Promotion is never
  automatic: the administration decides when to call.
- Removing a family: `cancelled` (with `session.removed` if it had been invited). Reserves can be reordered.
- A family sees a session only once invited: participations `selected` are invisible to families.

### 3.4 Staff application and review

`registered` → (the address confirmed, with the CV: the application is the account and the CV) → `applied` →
the administration reviews: `approved` or `rejected`, with internal notes never shown to the person →
`inactive` when someone is no longer convoked. A `registered` account without CV (made before the CV was asked
at registration, or invited by the administration) sends the application by uploading it from its home.
**Until the approval the area is the home alone**: the menu has nothing else, the other pages lead back
there (the session the client reads carries `staffStatus`, and `staffTeam` for the address to write to, read again at every fetch) and the server refuses
every staff endpoint but the home and the CV (`requireStaff`, access `area` by default). A password reset confirms the address too, so
it sends the application like the confirmation link; migration 0026 sent the drafts of the old form that had
a CV and a confirmed address. The home says «Grazie per la tua richiesta, stiamo valutando la candidatura e presto riceverai
aggiornamenti», with the address of the team (`contact.staffEmail`, staff@; for the v-team
`contact.volunteersEmail`, volontari@, as on invictuscamp.it), or asks for the CV; not selected, a kind
message. Applications sent with the older, longer form keep birth date, city, roles and texts.

Once approved, «Scheda personale» (`/staff/scheda`) takes the place of the application page; nothing of the
application is shown there (the CV is among the documents). Name, surname, email and phone are the account's, read
only (changed from `/account`). One page, one «Salva la scheda»: the personal data, then the questions of **the form of
the person's team**. Staff and v-team have one each, separate and different, which the administration builds like the
families' forms (3.8; same editor and engine, keys `staff` and `volunteer` of `questionnaires`): `/admin/staff/modulo`
and `/admin/v-team/modulo`, from «Modulo della scheda» in each list, and among all the forms in
`/admin/moduli`, under «Staff e v-team». Audited `staff_form.update`.
- **Personal data**, fixed: birth date (the age counts itself as it is typed), birthplace, codice fiscale (checked with
  its control letter, omocodia included), residence (street and number, city, CAP, region; the province never
  required). For each of the four the form of the team says how it is asked: required (as usual), optional or not at
  all (`FormContent.fields`); their words are the administration's too. What was written in a field no longer asked
  stays stored, out of the sheet.
- **Questions**: the starting forms ask the T-shirt size («Taglia della maglietta», for the uniform) and, of the staff
  only, the contract formula; then the health section. Both can be changed or taken out; they are stored in
  `staff_profiles.shirtSize` and `contractType`, the other answers in `formAnswers`. Conditions can read the age and
  the region, unless the form does not ask for them. A save keeps the answers to the questions taken out and to the form
  of the other team.
- **Health**: the section `health` is always there and the last one; every question in it is optional (the editor and
  the server never let it be required) and behind one consent, and no question moves in or out of it. The starting one
  asks food allergies («Altro» included) and diet, which reach the canteen (3.14: locked, kept in `usefulInfo`, the
  «Altro» as its notes), allergies not to food (`nonFoodAllergies`) and other details (`otherInfo`); the questions the
  administration adds are in `healthAnswers`. The consent box, under them, always starts empty: answers new or changed
  are saved only with it ticked then (the server checks it against what is stored), and its date is renewed; the same
  answers again keep the consent given, shown as «Consenso dato il …»; saving none, or «Cancella queste informazioni e
  ritira il consenso» (at once, whatever the rest of the sheet), withdraws it and deletes them all.
- Saving is audited with the names of what changed, never the values (`staff.sheet`, `staff.useful_info`). It carries
  the revision of the form and the version of the sheet the page read: if the administration changed the form, or the
  sheet was saved elsewhere (another window, a withdrawn consent, a move to the other team), 409 and the page loads what
  there is now, keeping what was typed in it: nothing is written over unseen, health data least of all. Until everything required is there the home and the sheet say what is missing, by name; a
  required question added later makes the sheet to complete again, its PDF in force stays until the next save. The
  admins see the sheet on the person's page with the words of the form, the health answers in a reserved section opened
  on demand and audited (`staff.health_view`), as for families.

Once the sheet is complete, the gestionale writes its PDF («Scheda personale · Nome Cognome», `staff-sheet-pdf.ts`: words
and looks of the Fondazione's template, 01/12/2026) and asks the person to sign it like every document, with the code by
email (3.6): the email «Hai un documento da firmare», «Firma la tua scheda» on the sheet and the document among those to
sign. Under the name «Staff Invictus Camp» or «V-team Invictus Camp»; then numbered cards: «Dati personali» (the account's
name, phone and email, the personal data asked), the residence, the answers section by section (the one the form starts
with is always «Dati per la collaborazione», the others have their title), «Dichiarazione» with the lines for place, date
and signature, which stay blank: the signature is in the certificate page. One A4 page as the forms start, more with the
questions the administration adds. No health data. A change of what the person gave (never of the form alone: its words,
its order, what it asks), or of name or phone from `/account`, makes it again: the old one archived, its signature
cancelled if still to sign (audited, `staff.sheet_document`); a PDF made before the template stays as it is until then.
Like a family's release it is never edited, assigned or restored by hand (`documents.staffUserId`); the administration
finds it in Risorse and in «Firme» on the person's page.
**Required documents** (`/staff/documenti`, «Documenti obbligatori» first): a CV and an ID, personal documents of
categories `cv` and `id_document`, in PDF only (a family never has `cv`). The CV sent with the application
(`staff_profiles.cvFileId`) counts as the CV and stays as it was; an updated one, or the first for someone invited as
approved, is uploaded in its place on the page. An ID uploaded earlier as a photo does not count. Until both are
there the home asks for them, and the person's admin page says which is missing. The other personal documents
(titles, certificates) keep their categories and are taken in PDF only too (the docx of 26/11/2026); those
uploaded earlier as photos stay.
**Formazione**: the administration proposes trainings (`/admin/formazione`: title, optional description, optional
«Data indicativa», migration 0048; add, edit, delete with its interests; audited `training.*`), and sees who is
interested, with a link to each person. Staff and v-team in the staff area tick on `/staff/formazione` those that
interest them, each tick saved at once (`training_interests`); the person's admin page lists them. Both lists show the
date when there is one («Data indicativa: 12 marzo 2027») and go by it, the trainings without one after, in the order
they were added.
The outcome email (`staff.approved` / `staff.rejected`, the texts of Comunicazioni › Automatiche) **leaves with the
decision**: approving (one person or «Approva le selezionate», one email each) or «Non selezionare»; the confirmation
says how many emails leave. Deactivating and reactivating send nothing. A disabled account receives nothing. One
outcome per decision: «Comunica l’esito», with a message the administration can edit, is offered only while the
outcome of the current status never left (a decision taken before the email went with it, or one not delivered),
never to a person invited as already approved, who never applied; the server refuses it once it has left, or while
another request is sending it. Until approved, a staff member cannot give
availability or receive convocations. The administration can move a person to the other team from their page
(audited).

- **Roles** are two lists the administration keeps, one per team ("Ruoli e valutazione" in `/admin/staff` and
  `/admin/v-team`, table `staff_roles`, column `team`): it creates, renames and deletes them, and gives them to
  people of that team from their page once the application is sent (audited, `staff.roles`); a role of the other
  team is refused, on a person and on a convocation. **The v-team is never «Responsabile» nor coordinator**: its
  only role, optional, is «V-team tecnico» (`volunteer_technical`, migration 0038, which also took the staff's
  roles away from the v-team, with the groups it led in the open sessions). Deleting a role takes it away from every
  person and convocation that has it. Migration 0023 keeps the four roles of the old fixed list with their keys:
  `coordinator` is the coordinator of the staff in a session (3.5), so it can be renamed but not deleted;
  `group_lead` comes first among the staff who can lead an activity group (3.12).
- **Valutazione**: tags the administration creates in the same place (name and colour, table `staff_tags`;
  0023 brings the camp's examples: Staff tecnico, Leader, Animatore, Top, Energia moderata, Da guidare, In
  training) and gives to people from their page (audited, `staff.tags`). Never shown to the person.
- **Staff and v-team are two separate lists**, two items of the menu: `/admin/staff` and `/admin/v-team`, each
  with the pages of its people (`/admin/staff/:userId`, `/admin/v-team/:userId`). A person's page opened under
  the other team (an old link, the users list, a change of team) moves to the list of their team. The
  application is one for both: the team comes from the link (`/candidati?squadra=v-team`), shown in the person's
  status; it changes only for a mistake, with «Sposta nel v-team» / «Sposta nello staff» in the page's menu (⋯),
  after a confirmation that says what the sheet of the other team will miss and whether an email leaves (audited
  `staff.team`; the contract formula is dropped and the sheet's PDF made again; what
  they still had to accept of the resources the new team does not see is cancelled, without emails, 3.6; the roles
  of the old team go, also in the sessions still open, and who passes to the v-team leads no group).
  The Valutazione is the same for both lists. The Panoramica has a tile of applications to review for
  each list.
- **«Esporta»** on the lists of staff, v-team and families (`/admin/famiglie`): the list as the page shows it (tab,
  search and filters; the families in the order of the list) as «Excel», a CSV with semicolons and a BOM that Excel
  in Italian opens as it is, or as a PDF on the Fondazione's paper: «Elenco staff» / «Elenco v-team» / «Elenco
  famiglie» over the filters in words («Toscana», «Tutte le famiglie»), how many and the day, then a block for each
  person (email, phone, city, age, roles) or family (referent, phone, email, city and province, region, members), and
  on every page «Dati personali: usali solo per lo scopo per cui li hai ricevuti.». Never the Valutazione, notes or
  health data; the filters on health data narrow the families but are never written in the file, where only
  «Famiglie selezionate» says the list is narrower («Toscana · Famiglie selezionate»). Audited: `staff.export` and
  `family.export`, with the format and how many.
- A person's page (`/admin/staff/:userId`): beside, «Stato» (status, what it means, roles, «Approva la
  candidatura» / «Non selezionare» while the application waits: the admin decides, the outcome email leaves, and
  approved the person enters the staff area: sheet, availability, convocations), «Valutazione» (tags, internal
  notes), contacts. The main column: personal sheet (the health data in its reserved section), availability,
  convocations (confirmed or to confirm), personal documents (the CV sent with the application first), signatures,
  and the trainings the person is interested in, closed until opened. Nothing else of the application: its older
  texts are not shown.
- Each list shows name, roles, city, age and Valutazione; status, application date and availability are on
  each person's page. Filters, in the query string so the back button returns to the same list: search, role, age
  (ranges of years at today), availability (at least one session, none, or a session not started yet) and
  **«Risposta della scheda»** (point 3 of 04/12/2026): a question of the team's sheet outside the health section, then
  one of its answers for a yes/no or a choice (Sì, No, an option, «Altro»), for a choice an answer without one of its
  options («Senza «BLSD»»: who answered without it), or for every kind «Ha risposto» / «Non ha risposto» (for a file
  question: whether the file was uploaded). «Non ha risposto» is said only of who is asked the question, as the
  person's page shows it: approved or inactive (the sheet is filled in once approved), and its conditions (the answers
  before it, age, region) say yes; so a file asked only after «Sì» finds who said Sì and has not uploaded it. Choosing
  a question picks its first answer; chosen in «Da valutare», where nobody has a sheet yet, the list moves to the
  approved people. The server filters (`GET /api/admin/staff?question=&answer=`, the rules of the form's conditions on
  the stored answers, size and contract formula included; a health question, one taken out or one the form does not
  ask is a 400) and the answers never reach the page; the tabs and the line under the filters count who matches, and
  «Esporta» holds the same people, with the filter in words («Attestato HACCP»: Sì).

### 3.5 Availability, convocations, contract

- `/staff/disponibilita` lists the sessions not started yet (neither concluded nor cancelled), by date: approved
  staff and v-team switch «Sono disponibile» on or off for each one, for the whole session (`session_availability`).
  Taking it back keeps the convocations already received; the administration sees it on them. The page opens
  with the camp's text («In questa sezione puoi esprimere le tue preferenze… non costituisce una convocazione
  ufficiale né comporta alcun vincolo per la Fondazione…», then «Sono disponibile vale per tutta la sessione»), in
  three paragraphs in a box as wide as the list, then «Hai indicato N sessioni». Each answer
  is saved at once; **«Conferma le preferenze»** fixes the answers of the sessions the page showed
  (`availability_confirmations`, one row per person and session; audited `staff.availability_confirm` with the
  sessions confirmed and those the person is in for): they can no longer be switched. A session not confirmed yet
  (created later, or whose dates the administration changed, which drops its confirmations) is answered and
  confirmed in turn. To change, **«Chiedi il reset»** (`staff_profiles.availabilityResetRequestedAt`, audited): the
  request is in the dashboard's to-do list and on the person's page, where **«Riapri la disponibilità»**
  (administration only, also without a request; approved staff only) drops the confirmations and the request,
  keeps the answers and sends `staff.availability_reopened`. Leaving the approved staff drops them too. The home
  asks to confirm while sessions are still open.
- Staff and v-team of a session are **two tabs**, «Staff» and «V-team» (`?tab=staff`, `?tab=v-team`), each with
  its list, its coordinator, its «Aggiungi persone», its selection and «Invia la convocazione», and «Scrivi ai
  convocati» for that team only. The administration adds people as convocations `draft` with a role for the
  session, choosing only among the approved people of that team who said they are available for that session
  (the server does not refuse the others: the rule is about what is offered); the choice shows roles, age and
  Valutazione of each. The base of a session is `staffNeeded` people of the staff (10 by default) plus a
  **coordinator** of the staff (role `coordinator`), whom the Staff tab shows, or "da scegliere"; the v-team has
  none, and its people can have no role. Selecting and sending the convocations work across both lists.
- **Invia la convocazione** (one or many, optional formatted message with the fields of that email, shown to them in the gestionale too) → `sent` + `staff.convocation` email. Sending
  is always an explicit action ("puntualmente dalla dashboard").
- The staff member accepts or declines (with reason) from `/staff/convocazioni`. On accept, when the
  session has a contract document (`campSessions.contractDocumentId`, a PDF, never a link), a signature request is created
  (`requestSignatures`) and `signature.request` is sent. The convocation reads **Confermata** when accepted
  and the contract (if any) is signed.
- `/staff/convocazioni` shows only the convocations to answer, no history. `/staff/sessioni` has no calendar: an
  alert for each accepted session whose contract is still to sign, «Le tue prossime sessioni confermate» and
  «Sessioni fatte» (ended, not cancelled), each with its programme once readable.
- Cancelling a convocation (`cancelled`) sends `staff.convocation_cancelled` if it had been sent.

### 3.6 Resources, documents and signatures

- The administration adds a **resource** (`/admin/risorse`): a PDF (`documents.fileId`) or a link (`documents.url`,
  http or https, stored as `new URL()` writes it), exactly one of the two, with title, category, description, an
  optional session, for a PDF "da firmare" or "da leggere", and **who sees it** (`documents.visibility`): only the
  staff, only the v-team, both, only the families, or nobody («Solo a chi la assegno»). It has no default: a contract
  must not reach every volunteer by a choice nobody made. A PDF stays a PDF and a link a link. The releases and the
  personal sheets the gestionale prepares are not in that list: they have a page of their own (below).
- A **link** is always to read, never to sign, and never the contract of a session. Families and staff get its address
  only from `GET /api/documents/:id/open`, which records the opening and redirects (302, kept by nobody), by the same
  rules as a file; their DTOs carry only the site it is on. Confirming it needs neither code nor SHA-256: the audit
  (`signature.read`) keeps the address. Once somebody has confirmed it the address no longer changes, as a file is no
  longer replaced.
- It assigns it to: chosen people, all families, all approved staff (both teams or one), the families of a session
  (titolari invited or confirmed), the staff of a session (accepted, v-team included). Of a resource one team sees,
  the staff is the people of that team, and of one of the families there is no staff; chosen people are the
  administration's exception. Each assignment is a
  `signature_requests` row (idempotent); `signature.request` or `document.read` emails go out; an optional due date.
- Signing (`/firma/:id`, only the assignee, or by the link of who signs their release without an account, 3.8): read
  the document, tick "Ho letto il documento e lo accetto",
  type the full name, ask for the code (6 digits, 10 minutes, at most 5 attempts, a new code at most every
  60 seconds), enter it, sign. The server stores time, IP, user agent, typed name and the SHA-256 of the
  original, then produces the **signed copy**: the original PDF with a certificate page appended (who, email,
  when in Italian time, IP, SHA-256, request id, method "Firma elettronica semplice con codice OTP inviato
  via email"). Confirmation email `signature.signed`.
- Reminders (`signature.reminder`) one by one or for all pending; cancelling a request.
- `/admin/risorse` lists the resources added by hand, a tab for each group they are for («Tutte», «Famiglie»,
  «Staff», «V-team»: the live requests and the teams, or the families, that see it; «Tutte» has those for nobody yet
  too). What a resource asks (to sign, to read, only to consult), its format and its category sit behind «Filtri»;
  tab, search and filters live in the address. A row says what the resource is, who it is for (and its session) and
  one measure: signatures of one to sign, readings of one to read, openings of one only to consult. The archived ones
  are a view of their own (`?vista=archiviati`). On the page of a resource a summary comes first (who sees it, what it
  asks, the same measure); who sees it changes behind «Cambia»; of one to sign or to read the log of the openings
  opens with «Mostra chi l’ha aperta».
- `/admin/risorse/personali`: the families' releases and the personal sheets of staff and v-team, a tab each (from
  the document: `familyId` or `staffUserId`), who still has to sign first, then those not yet asked, then the signed
  ones, each group by name; those replaced or archived are a view of their own. They are on the page of the family or
  of the person too.
- Requests signed in the demo data have no signed copy: the copy is generated at the first download.
- Legal note: an FES is valid but freely assessed by a judge (eIDAS art. 25, CAD art. 20). A qualified
  provider (FEA/FEQ) can be added later behind the same flow if the contracts require it.
- **Risorse** of staff and v-team (`/staff/risorse`) and of the families (`/famiglia/risorse`): the resources their
  team, or the families, see, «da consultare» or «da leggere e accettare» (`documents.staffResource`, always with a
  visibility; audited `document.staff_resource`; never a release or a staff sheet, never archived). A resource is of
  the staff side or of the families, never of both. A new one starts «da consultare»: nobody is asked anything. On its
  page («Cambia») the administration changes who sees it and how, saved together; a confirmation says first how many
  emails leave and how many requests are cancelled. Asking a team and moving a person to the other one never cross (a
  lock): nobody is left with a request of what they do not see.
  - To accept: the approved people of the visible teams, or every active family account, are asked as with «Assegna»
    (the request to read or to sign, as the resource says, and its email); whoever has no request yet (approved or
    registered later, re-enabled, moved to the team, after a restore) gets it, without an email, when they press
    «Leggi il documento», «Apri e conferma» or «Leggi e firma». Adding a team asks only that team. To consult: in the
    list, nothing to confirm.
  - Leaving «da leggere e accettare», leaving out a team or the families, or moving a person to a team that does not
    see it cancels the requests still to answer of who no longer has to (the staff's, but for the contract of a session
    they accepted; or the families'), without emails. Who already signed or confirmed keeps it among their documents:
    it is the proof. What was assigned by hand to the other side stays.
  - Nobody else opens it, not even by its address: a file or a link is for the administration, for whoever it is
    assigned to, and for the staff area of the visible teams or the families; 404 for anyone else.
- **Visualizzazioni**: every opening of the PDF or the link of a resource by someone who is not an admin is a row of
  `document_views` (who and when; the same person within ten minutes counts once, also for requests at the same
  moment; signed copies and previews of the administration do not count; browsers that only prefetch neither). On
  `/firma` the PDF loads by itself only where there is room for it, never on a phone, and not again after the reading
  is confirmed. The page of the resource shows who opened it
  (first and last time, how many times), one opening after the other, and who of the people it is for has not yet;
  the list shows «Vista da N su M» of one only to consult. M is the approved people of the visible teams, or the families, and whoever it is
  assigned to, with an active account; N also counts who signed or confirmed without an opening on record. Staff,
  v-team and families read on their page that openings are recorded. The rows go with the resource and with the
  account.

### 3.7 Communications and the email log

- The administration writes a message (subject, formatted text) to an
  audience (`Audience` in `shared/types/domain.ts`): **contacts of the «Anagrafica»** (3.16), i.e. whoever is in any of
  the groups, of any of the types or among the single contacts chosen, each once; the families of a session (by kind
  and status); the staff or v-team of a session (by team and status). «Scrivi» on the page of a family or of a person
  opens the composer on that account, which can only be taken off. The composer shows how many people receive it and
  how many are left out and why, previews the email, and confirms before sending. From the Anagrafica the composer
  opens on the ticked contacts, on a type or on a group. Messages sent before 1/12/2026 may show the audiences of
  accounts of then («Tutte le famiglie»…); a draft of those starts again from the contacts of the same type.
- **Messages to contacts** reach addresses with or without an account and carry, in the small print and in the
  `List-Unsubscribe` header, the link to receive no more of them (3.16). Who unsubscribed or has the account disabled
  receives nothing, also when that happens while the email waits in the queue; a contact deleted meanwhile neither.
  The messages to a session or to a person are about their participation: no link, and unsubscribing does not stop them.
- **The text** is written in an editor (`IcRichEditor`, on the one of Nuxt UI): two levels of headings,
  bold, italic, underline, strikethrough, links on words, lists, quotes, lines, undo, and the fields below from a menu.
  A web address typed or pasted becomes a link by itself. The same editor writes the body and the closing of the
  automatic emails, the outcome of a candidacy («Comunica l’esito») and the message of a convocation. It is
  kept as HTML rewritten from that short list (`shared/utils/rich-text.ts`): any other tag, attribute or address
  (`javascript:`…) goes and its words stay, at every save and again when it is shown or sent. The email has its HTML
  with inline styles (`server/emails/rich-text.ts`) and a text version with the address of each link. Migrations 0044 (messages and templates),
  0045 (automatic emails) and 0046 (convocations) turned the plain texts saved before into paragraphs.
- **Templates** ("Modelli", a tab of Comunicazioni): saved messages (name, subject, body) the composer starts
  from with "Parti da un modello"; the administration adds, edits and deletes them. Migration 0006 brings three
  examples: Convocazione staff, Convocazione famiglie, Promemoria documenti. A template may hold parts in
  square brackets ("[orario di arrivo]"): a message is not sent while one is left.
- **Fields** filled for each recipient, in the subject and the body: `{nome}` (the first name of the contact or
  of the account; for a contact without one it goes with the space before it: «Ciao {nome},» becomes «Ciao,») and, when the audience is the families or the staff of a session, `{sessione}` (its title) and `{date}`
  (its days). Any other word in braces, or a session field without a session, stops the sending with a
  message on the field. The preview fills them for the first recipient; the message keeps them as written.
- Sending records a `communications` row and one `email_log` row per recipient (`deliver()`). Disabled
  accounts never receive emails.
- The log lists every email the platform sent, automatic or written, with status (sent, failed,
  simulated, queued, withdrawn, disabled) and, for non-sensitive emails, the content. Access emails and codes are never stored.
- **Automatic emails** ("Automatiche", a tab of Comunicazioni; the catalog is `shared/utils/automatic-emails.ts`):
  every email the platform sends by itself (section 4), by area, with the event that sends it, who receives it
  and a switch. Each one opens a page (`/admin/comunicazioni/automatiche/:key`) with its texts on the left
  (subject, preview line, title, greeting, body and closing in the editor, button label, footnote) and on the right the email as
  it arrives, rendered by its real template with example data while the administration writes. Fields filled
  by themselves: `{nome}` always, `{sessione}`, `{date}`, `{luogo}` in the session and convocation emails,
  `{documento}` in the document ones; any other field stops the save. The facts (session, dates, deadline,
  document, code) and the button's address stay the platform's. Saving texts equal to the starting ones keeps
  no change; "Rimetti il testo iniziale" goes back to them; a save over someone else's later save is refused
  (409). Stored in `automatic_emails` (no row: on, starting texts), audited `email.texts`, `email.texts_reset`, `email.active`, `email.manual_send`.
  - **Off**: the event no longer sends the email; `deliver()` records it in the log as `disabled` ("Spenta"),
    outside the daily count, and so do the ones of its kind already waiting in the queue. The confirmation of
    a session move says which emails are off, and the toasts after an action count only the emails that left. Access emails
    (invitations, address confirmation, password reset), the signature code and the outcomes of a candidacy
    (they leave with the decision) cannot be switched off.
  - **Invia una prova a me**: the email as written, with example data, to the administrator's address; it asks
    first, as it counts in the daily limit.
  - **Invia a mano** (the session emails, to the families of a chosen session by kind and status, starting from
    those the event reaches): the saved texts, with the session's facts, leave now even when the email is off.
    The other emails need what their event creates (a link, a convocation, a document to sign).
- **WhatsApp**: for a family (the record; the list, an icon in each row; the families of a session, "Scrivi su
  WhatsApp" in a row's menu) and for staff and v-team (the record; the lists, an icon in each row; the Staff and
  V-team of a session, in a row's menu), the administration has a button that opens the chat with their number
  (`https://wa.me/…`) in a new tab, from the WhatsApp of the device in use. Only for numbers that
  can have WhatsApp: an Italian mobile (3…, +39 added when missing) or a foreign number with its prefix;
  Italian landlines get no button (`whatsappUrl` in `app/utils/whatsapp.ts`). Nothing is sent or logged.

### 3.8 The family: family data, member cards, documents

- **Family data** (`/famiglia/profilo`, "Dati della famiglia"), the first form of the family: the family's
  surname, stored as «Famiglia Rossi» (the lists show it so), and phone (required); residence (street and number, city, CAP and region required, province optional); the
  composition, i.e. how many adults (the account holder included), how many young people with a severe or
  chronic illness, a neurodevelopmental disorder or a disability (at least one: the camp is for them, a family
  without any cannot confirm its data), how many without; and the questions of the form, which the
  administration builds (below). The starting ones, in
  `shared/content/family-form.ts`: how they found the camp, association, preferred sessions (weekend with 2
  nights and/or summer week with 4 nights), accommodation needs (kitchen, bathroom without architectural
  barriers, microwave), whether a dog comes along (with the notice that dogs cannot stay in the apartments and
  kennels nearby are at the family's expense), and the preference on photos and videos: none, private use or
  promotional use, each with what it means (Nicola's words, 30/11/2026), with a link to the privacy page. Answers in
  `families.formAnswers` by question id, a choice as the id of its option. Every save needs the whole form.
- **The forms** (`/admin/moduli`, «Moduli» in the menu, with the sheets of staff and v-team of 3.4): the administration builds the five forms
  the families fill in, with one editor (`FamiliesFormEditor`) and one engine (`shared/utils/forms.ts`): `family`
  (the questions of the family data), three cards of the members, behind the consent, one per group of the
  composition (`adults`, `youngWithCondition`, `youngWithoutCondition`), each edited on its own, and
  `feedback` (the end-of-session questionnaire, 3.13). A card added by hand starts from «Di chi è questa scheda?», which
  picks its form (without the consent the young person with a condition cannot be picked); the cards made from the
  composition have it already. No card changes it afterwards (Nicola, 04/12/2026): the screen of a card does not ask
  it again and a save that changes it is refused (409); a wrong one goes by removing the card and adding the person
  again. The name and the help of each choice are among the fixed texts of its form. Until 30/11/2026 the cards had one form: each
  of the three starts from it, with only what its group saw (`upgradeForm`, migration 0039). Sections and questions are added, removed, ordered,
  duplicated and edited; a question has its text, help, an optional short name for the administration, whether it
  is required, and one of twelve kinds of answer: short or long text, single choice (all in view or as a menu),
  multiple choice (all in view or as a menu: «Menu a tendina», «Più risposte», stored as a multiple choice with
  `menu`; with the least and the most options, and options that go alone), yes/no, scale (0 or 1 to 10,
  with the words of its ends), number (with limits), date, time, a file (below), or a text to read. A choice can have «Altro»
  with a text of one's own (stored as `other:` and the text), and an option what it means, under its label. A
  question can have a link («Per maggiori info, clicca qui») to a page of the gestionale or of the web, in a new tab. The
  help and the link come under the question, before the answers, and every text keeps its line breaks. The words of the fields the app needs (name, phone,
  residence, composition, name and birth date of a member…) are edited too; what those fields are is not.
  A preview shows the form as the family sees it, conditions included; «Prova a salvare» says what is missing.
- **Conditions** (`showIf`): a section, a question or a single option shows only when the answers before it say
  so: all the rules or at least one, each comparing a question (is, is not, at least, at most, has an answer,
  has none) or something the app knows (`FORMS[key].sources`: the composition and the region; the age,
  gender and relationship of a member). A hidden question is not asked, is not required and its answer is
  not kept; a question that depends on it counts it as not answered. One made required («Rendi obbligatoria», in its
  menu or in the question) is so when it shows. A condition reads only what comes before
  it: the editor and the save say what does not work, and taking out a question or an option takes out the rules
  that read it. «Aggiungi una domanda collegata» and «Se la scelgono, chiedi altro» start from the answer.
- **A file** (point 4 of the docx of 04/12/2026): only in the cards of the members and in the sheets of staff and v-team
  (3.4), never in the family data, in the questionnaire or among the health data of a sheet (the editor does not offer it,
  the save refuses it). The question says what the file becomes among the person's documents (`document`: attestato o
  titolo, documento d'identità, altro). The file chosen is uploaded at once (`POST /api/family/members/file`: PDF, JPG or
  PNG; `POST /api/staff/sheet/file`: PDF only, like the other documents of the staff) and becomes a personal document of
  the person, the question as its title and in `personal_documents.form_question` (migration 0048); the answer is the id
  of that document, kept when the form is saved, which checks it is the person's own and of that question (on a card, of
  that card or uploaded before the card was added, which then takes it). Conditions read whether it has a file
  («Hai l'attestato?» Sì, then «Carica qui»). While it is the answer of a question of the form it is not deleted from
  Documenti (409: it changes from the form); one uploaded and never saved, or replaced, stays among the documents. The
  person's form and the admin record show it as its link, the PDF of the sheet as «File caricato: name». On the cards it
  is health data like the rest of the card: uploaded only with the consent, its opening by the administration audited
  (`document.health_view`), deleted with the consent. No file is an empty answer.
- Stored in `questionnaires` (one row per form; no row: the form of the code, `shared/content/forms.ts`), saved
  whole with its revision (two people editing: the later save is refused, 409), audited `family_form.update` with
  the form before the save. A form saved when options were texts reads with each text as the option's id, so the
  answers given stay right. The rules that keep the answers:
  - the questions the code reads (`locks`: accommodation needs, read by the lodgings; the preference on photos, read
    by the release; allergies, diet and notes in the three cards, type of condition and food selectivity in that of the
    young person with one, read by the Famiglie filter and by the canteen, which names each person's needs in the words
    of their form) stay in the form with the kinds of answer the code understands; texts, place and options are
    the administration's (the accommodation needs keep their three options, the preference on photos its three, and stays required and
    unconditional).
  - an option keeps its id: renaming it changes no answer. It never takes the name another option still there has,
    or has for the code (400): the answers would change meaning; the order is changed with «Sposta su» and «Sposta giù».
    One taken out goes to the question's `retiredOptions` (the records still read it), and who chose it answers again;
  - the kind of answer changes freely among texts and among choices; any other change (also of the ends of a
    scale) makes it a new question, the old one with its answers goes to `retired` (changed back before saving, it is
    the one it was; the conditions that read it follow). Saving says by name what was taken out, what starts again
    and what is now required;
  - a question taken out goes to `retired`: its answers stay, the admin record shows them under «Domande non
    più nel modulo», the family's saves keep them (answers to ids neither in the form nor retired go);
  - a required question to answer after a change (new, made required, its option taken out) leaves the family
    confirmed and the card complete: the home, the form and the Componenti page say so, and the next save needs
    the answer;
  - a family's save carries the revision of the form it answered: if the form changed meanwhile, 409 and
    the page loads the new questions, keeping what was typed. The two saves never cross (a lock on the form).
  The editor of the family data warns that health data does not belong there (it goes in the member cards); the
  one of the cards that every answer is reserved.
- **Confirming** it (`formStatus` `draft` → `submitted`, `formSubmittedAt` the first time) creates one
  **card** (`family_members` row) per person declared: the cards already there count, so the account
  holder is the first adult, and the missing ones are created empty (no name, no relationship), with their
  `kind` (`adult`/`young`) and, for a young person with a condition, `hasDisability`. The young people
  with a condition are always asked their first name next to their number, one field per person: the added ones'
  cards are born with it and the family's surname, so the others' relationship names them from the start; those
  with a card show the name on it, which the form can correct.
  Until the family saves a card (`filledAt`), it is still the form's: the «-» removes it like an empty one. The page then opens
  Componenti. Example: 2 adults, 1 young person with a disability, 1 without → 3 new cards, 4 in all.
- Afterwards the family data stays editable and the composition shows the cards there. The «+» creates the
  cards missing; the «-» removes empty cards (the last ones first). A number below the cards filled in is
  refused (409): a person with data goes away by removing their card in Componenti.
- Declaring a young person with a condition is health data: when the family has not given the consent
  yet, the form asks for it next to the composition and gives it with the save (`family.health_consent`).
  Without it, the save is refused.
- **Member cards** (`/famiglia/membri`, "Componenti"): name, birth date, gender (Maschio, Femmina, Altro), relationship to the young person
  with a condition ("Legame di parentela rispetto a Matteo": genitore, fratello/sorella, nonno/nonna,
  zio/zia, tutore, altro; that young person's own card has none), adult or young person. **Referents** (the people
  the camp talks to) are not the family's to say (04/12/2026): the account holder is one from the registration, a card
  the family adds never is, and a referent sent by the family is ignored. The administration changes them from the
  family's record («Rendi referente» on a filled card of an adult, «Togli referente»; audited `member.referent`),
  and a family always keeps one (409); when the family removes the only one, the account holder is again (without a
  holder's card the removal is refused). With
  the consent: for a young person the question "ha una patologia o disabilità?" (Sì/No, No by default), then
  the form of the cards (above). The starting one (`shared/content/member-form.ts`): on Sì, the details as
  multiple choices (tipologia, supporto, mobilità, comunicazione, terapie, at least one each) with two optional
  texts, «Selettività alimentare» and «Altro da sapere»; for everyone «Informazioni utili su …»: allergies and
  intolerances (the 14 EU allergens), one food preference, other notes. The details are in
  `family_members.disability`, the useful info in `useful_info` (the canteen reads it), the answers to the
  administration's own questions in `form_answers`: all of it is health data, covered by the same consent;
  withdrawing it deletes everything. A card asks «Compila» (its screen «Compila la scheda») while it is to complete
  or has questions to answer, the holder's too, and «Modifica» only when nothing is missing. An empty card reads "Adulto 2", "Ragazzo o ragazza 1" with "Da compilare"; filling it in
  requires name, surname, relationship (but for the young person with a condition) and everyone's birth date and
  gender. The gender was asked later than the rest (30/11/2026): a card filled in without it stays complete, and the
  family is told it has a question to answer.
- **What the release needs** (02/12/2026, the Fondazione's model: one release per person): every card asks birthplace
  and codice fiscale (checked like the staff's), never health data; a card without them is again to complete, though the
  release of the family of now (which reads names, birth dates and relationships) stays in force. Who signs
  (`cardSigner`): the account holder their own, from their card (`family_members.userId`, set when the account is
  created and, for the accounts of before, by migration 0047 on the adult with the holder's name, else the first
  adult; that card cannot be removed); the holder for a minor, and for an adult young person with a condition the card
  says has a guardian or support administrator (`underGuardianship`, asked from 18); anyone else of age signs their
  own without an account, so their card asks email and phone too (kept only for them). The family data asks two
  emergency contacts (section «Contatti di emergenza», before «Autorizzazioni»: name and phone each, the first
  required), questions the code reads (`locks`), added to a form saved before them (`upgradeForm`).
- **Photos and videos** (`photoUse`, the question of the «Autorizzazioni» section): one choice, no photos, private
  use or promotional use. It took the place of two yes/no questions (30/11/2026): a form saved before has it in
  their place at once (`upgradeForm`), their answers read as of questions taken out, and who had confirmed the data
  is asked it: none of the old answers allowed sharing the photos with the other families.
- **Releases** (liberatorie, 02/12/2026): one per person, on the two forms of the Fondazione Vanni Longo, of the kind of
  who signs it (`cardSigner`): `adult` («Modulo per maggiorenni»), the holder's own and that of an adult who signs
  their own without an account (`self`); `guardian` («Modulo per minori»), signed by the holder for a minor or for an
  adult they represent as guardian. When the family data is
  confirmed with the emergency contacts and the choice on photos, and the cards of the holder and of the person are
  complete, the camp prepares the release as a PDF document of the family and of the person (category consent,
  `documents.familyId` and `memberId`, one in force per person, `sourceDigest` = digest of its data, a dot, digest of
  its text), for the holder to sign in Documenti, or for who signs their own by the link of their email (below; audited
  `family.release`, one email each). It carries who signs
  (name, birth, codice fiscale, residence, phone, email: of who signs their own, the residence of the family and the
  phone and email of their card), who takes part (name, birth, codice fiscale), the emergency
  contacts and the choice on photos; never health data. When those data change (the family's or the
  administration's edits, the holder's from `/account`), a new release with the text in force replaces it: the old
  one is archived and its pending signature cancelled. A change of the family's own (data, cards, `/account`) that
  touches a release already signed is refused first (409, `releases_signed`, with the titles) and the family chooses
  (`?firmate=mantieni|rifai`, 14/12/2026): kept, the signed release stays in force as it is and takes the new data as
  its own (audited `family.release_kept`), unless who signs it changes; the administration's edits and the
  renewals redo it. A card no longer complete archives its release until it is,
  a card removed archives it for good. A release is never assigned to anyone else nor restored once archived. The
  release of before (one per family, no person) stays in force until each person has theirs, who signs alone too.
- **Signing without an account** (04/12/2026): the request of who signs their own release is of their card
  (`signature_requests.memberId`, the account empty: never both), and the email of their card gets
  `release.self` («la famiglia Rossi partecipa a Invictus Camp: ti chiediamo di firmare la tua liberatoria»), with
  the link `/firma/:id?t=<token>`. The token is the HMAC-SHA256 of the request id with a key derived from the app's
  secret (`NUXT_APP_SECRET`), compared in constant time: nothing stored, the same link in every email of the request
  (`release.self_reminder`, the confirmation), an access link (`sensitive`). It opens the request while it exists:
  to sign, then the signed copy; cancelled, or its release no longer in force, it is a 404. The page opened by it
  stands alone (no dashboard, the privacy notice at the foot) and signs as everyone does: the four boxes, the typed
  name, the code to the email of the card (the same limits; per request, not per account), the certificate page with
  the name and email of the card. The signed copy is a file of the family's account. In Documenti the holder sees
  each of these releases («Da firmare da Marco Rossi», «Firmata da Marco Rossi il…») and can send the link again
  («Manda di nuovo il link», one email, at most 3 an hour; when the email with the link waits in the queue, over the
  daily limit, or did not leave, the page says so), never sign it; the administration sees the person with
  the name and email of the card, «senza account», among the requests of the release and on the page of the family.
  A card removed archives its release and cancels what is still to sign; what was signed stays (the request loses
  the card, at most one of account and card), and where the signer is shown it is the name typed in the signature,
  «scheda tolta».
- **Signing a release**: the Fondazione's form has four signatures (privacy and consents, image, final declaration,
  approval of the clauses under artt. 1341-1342 c.c.): the signing page asks a box for each instead of the single
  «Ho letto il documento», and the server refuses the code without all four. They are in the audit
  (`signature.sign`) and in the certificate page of the signed copy.
- **The release texts** (`/admin/famiglie/liberatoria`, from the Famiglie list, a tab per kind; table `release_texts`,
  key = kind, audited `release_text.update` with the text before): formatted text (titles, bold, lists) the
  administration edits, the Fondazione's until the first save (`shared/content/release-texts.ts`). Its fields: alone
  in a paragraph {firmatario}, {partecipante} (only in `guardian`), {ente} (the Fondazione's data) and {contatti}
  become tables; at the start of a paragraph {casella} is a ticked box, {consenso_salute} the box of the explicit
  consent on health data (ticked when the family gave it in the app, `healthDataConsentAt`: withdrawing it redoes the
  releases), {uso_esterno} / {uso_interno} / {nessun_uso} the boxes of the choice on photos (promotional / private /
  none, the family's ticked), {firma} a line to sign with the words of the paragraph under it (two in a row side by
  side). {firmatario}, {contatti}, {consenso_salute}, the three boxes on photos and, in `guardian`, {partecipante}
  are required; a field it cannot fill, out of its place (what the PDF would leave in braces) or a lone brace is
  refused. «Prepara l'anteprima» shows the PDF of the text in the editor, saved or not, filled with an
  example person. The PDF has the look of the personal sheet (3.4): stripe, logo, the name of who takes part, blue
  titles. Two people editing: a save carrying an older revision is refused. A new text alone redoes nothing: the
  releases of that kind written with another one stay until their person's data changes, or until «Chiedi la firma
  sul nuovo testo» redoes them all (signed ones too: the confirm says how many emails leave and how many were signed).
- **Ages**: the camp takes young people with a condition from 5 to 21 (`GUEST_AGE`), counted today, as the
  admin list shows and filters them. One of them within the ages is enough. When
  every card is complete (after a save or a removal) and none is, the family gets one email (`family.age_notice`, never naming a
  condition; `families.ageNoticeAt`) and its home shows the same notice; the administration decides. Every filled card has «Carica il documento di identità», an upload of type `id_document` for
  that person, until one is there. Before the family data is confirmed the page shows only
  the account holder's card and points to the family data, and adding a card is refused (409); afterwards
  cards can also be added by hand, at most 12 per number of the composition (the most the form takes).
- The health data consent (`healthDataConsentAt`) can be given or withdrawn in Componenti; withdrawing
  deletes the details and the condition of every card (the card stays, as a young person without). A card never
  changes its kind: with the consent given again, the young person with a condition is added again (by hand or from
  the family data) and the old card removed.
- Personal documents: since 04/12/2026 (Nicola) a family uploads only the identity document of a member,
  identity card or driving licence, PDF, JPG or PNG up to 15 MB; the title says which one and whose. Those
  uploaded before (certificates, diagnoses, health card, documents of the whole family) stay. Medical
  certificates and diagnoses are health data: deleted with their files when the consent is withdrawn.

### 3.9 Panoramica (administration home)

Numbers that lead to action: the next session (dates, countdown, places confirmed/total, staff
confirmed/needed), applications to review (staff, v-team), families with the family data to confirm, signatures
waiting, emails failed in the last 30 days; the upcoming sessions with their progress; a "Da fare" list
(each item links to where it is done).

### 3.10 The week programme

The week of the camp, block by block, in `/admin/programma`. **One programme per year**: every session
uses the programme of the year it starts in, unless it has **a copy of its own** (tab Programma of the
session: "Crea una copia per questa sessione", edited there, valid for that session only; "Torna al
programma del 2027" deletes the copy). A new year starts from the model week (the 2027 draft by Nicola
Giulivo, `shared/content/programme-template.ts`), as a copy of another year, or empty.

- **Days and blocks**: Monday to Friday in the model week and an empty one; the editor adds a day ("Aggiungi un
  giorno", up to 14), renames it (name and subtitle; two days never share a name, accents and case aside, checked
  on save too), moves it and takes it out (asking first when it has blocks, which go with it), so a weekend
  session's copy becomes Venerdì, Sabato, Domenica. When the session's dates do not fit the year's
  programme, its Programma tab says why and suggests a copy; the editor says why the dates do not show. Each block has a time (start, optional end, or none), a title,
  a kind (attività a gruppi, tutti insieme, solo adulti, a scelta, accoglienza, pasto, riposo, libero,
  solo staff, partenza), who leads it, a note for everyone, an internal note, and the flag "Da
  confermare".
- **Groups**: Giallo, Rosso, Blu rotate through the year's list of activities; a `groups` block says what
  each group does and who leads it. Under the week the editor shows each group's rotation, flags an
  activity done twice or never, and lists what is still open (blocks to confirm, groups without an
  activity).
- **Editor**: the week as a board, one column per day side by side (one under the other on a phone).
  A block opens with a click or a tap and moves by dragging it, within its day or to another one (on a
  touch screen after a short press, so a swipe still scrolls), or from its menu (su, giù, a un altro
  giorno). Families and staff read the week as a list, one day after the other.
- **Saving**: the whole week at once with Salva; leaving with unsaved changes asks first. A save carries
  the revision it was loaded at: if someone saved in between, it is refused and nothing is overwritten.
- **Who reads it**: families invited to or confirmed in the session (link on their session card) and
  staff who accepted the convocation (`/staff/sessioni`), read-only, once the session is not cancelled.
  Families never see "solo staff" blocks or internal notes; staff see everything. The days carry the session's dates when the session is at least as long as the programme and
  every day named after a weekday ("Lunedì", "Sabato") falls on that weekday; other names ("Giorno 1") take any
  date.
- **On paper**: "PDF per le famiglie" in the Programma tab opens the programme the session uses as its
  families read it (no "solo staff" blocks, no internal notes), the saved version, to print and hand out;
  families open the same PDF from their programme page ("Stampa o scarica"). Day by day, each block with its
  time, title, kind, who leads it, the note and what each group does.
- **Closed sessions** keep the programme they had: completing or cancelling a session without a copy
  gives it one, and a closed session never falls back to the year's programme, so later changes to the
  year do not rewrite it. A completed or cancelled session's programme is no longer edited.

### 3.11 Lodgings

Where each family, and each member of the staff and v-team, sleeps during a session.

- **The layout** (`/admin/alloggi`, "Alloggi"): the lodgings of the camp, entered once and used by every
  session. Each one has a location, from a closed list that also groups the layout (B&B Melina, B&B Nu
  Suennu, Appartamenti Torricella, Alloggi Invictus Camp), a name (the room or the apartment), its beds
  (how many people sleep in it) and how many of them are single beds, double beds and sofa beds, whether
  it is accessible (without architectural barriers), what it offers (kitchen, bathroom without
  architectural barriers, microwave: the three needs the family data asks about) and notes. Editing a lodging leaves the families where they
  are and changes it everywhere, completed sessions included. Deleting one says in how many sessions it
  hosts a family: in open sessions those families are left without one (audited); a lodging in the
  layout of a completed session cannot be deleted. Its photos go with it.
- **Photos** («Aggiungi le foto», «3 foto» on each lodging): up to 20 per lodging (`lodging_photos`), JPG or PNG,
  several at once, made smaller in the browser before the upload (1600 pixels a side, JPEG). The administration
  puts them in order («Sposta prima», «Sposta dopo»), gives each an optional caption (also the text of the image;
  without one «Foto 2 di Camera 3 (B&B Melina)») and removes one after a confirmation, its file too. Adding and
  removing are audited (`lodging.photo_add`, `lodging.photo_remove`). A photo opens through `GET /api/files/:id`:
  the administration, and a family for the lodging it sees (below).
- **The Alloggi tab** of a session lists the families holding a place (titolari selected, invited or
  confirmed, by name) with how many people they are (their cards) and their needs ("Esigenze per
  l'alloggio"), never the health details. Each family gets one lodging, and a lodging hosts one family
  per session: a lodging of another family is shown with its name and cannot be chosen. The tab flags a
  family with more people than beds, or placed where something it needs is missing; it does not refuse
  the choice. A reserve gets a lodging once called. Saving a choice sends no email and is audited.
- **«Consigliato»** (`suggestLodgings`): each family still without a lodging gets one suggested among the free ones,
  with «Assegna». It has enough beds and all the family asked for in "Esigenze per l'alloggio"; who needs the bathroom
  without barriers gets an accessible lodging. Among those that fit, the one that wastes least (accessible lodgings
  stay for who needs them, then the fewest empty beds), never the same for two families, so that as many as possible
  have one. Without one the tab says why: no free lodging fits, or those that fit are suggested to other families.
  What the app cannot check, «Altro» and the options the administration added to that question, shows among the needs
  and beside the suggestion («Verifica tu: Piano terra»). Nothing is assigned by itself. A **diurna** family
  (section 5) says so, with its kilometres, and has no suggestion; it can still get a lodging by hand. The mobility
  written in the cards is health data and is not read here: only what the family asked for counts.
- **«Mostra l’alloggio alle famiglie»**, a switch of the tab, off for a new session
  (`camp_sessions.lodgingsSharedAt`): while it is off the administration moves families freely and they see
  nothing. Once on, each family invited or confirmed in the session with a lodging sees «Il tuo alloggio» in its
  card on `/famiglia/sessioni`: the location, the beds and how they are made, accessibility, what it offers, the
  notes and the photos, which open over the whole page (buttons and arrow keys). A change of lodging shows at
  once; turning it off hides it again. No email; audited (`session.lodgings_shared`). It changes only while the
  session is open.
- **Staff** and **V-team**, two lists: the people convoked to the session (a convocation not declined nor withdrawn) get a
  lodging each (`session_staff.lodgingId`, audited `convocation.lodging`). Several can share one, never
  with a family: a lodging of a family cannot be chosen for the staff and the other way round. More people
  than beds is flagged. Declining or withdrawing the convocation frees the lodging.
- **The layout of the session**: location by location, who sleeps in each lodging, the family or the
  staff. «Genera PDF dello schema» (the primary action) downloads it to print or send: each lodging with
  the family, its number of people and its referent with a phone (the family's, else the account's), or
  the staff, what to check and how the lodging is made; at the end, the families and the staff still
  without a lodging. «Scarica CSV» downloads the same as a table. Both are audited
  (`session.lodgings_export`, with `format: 'pdf'` for the PDF).
- A family that declines or is removed frees its lodging, and so does cancelling the session. A
  completed session keeps its layout, read-only. The staff does not see the lodgings; a family sees its own once
  the layout is shown to the families (above), and in the history of a completed session (3.3).

### 3.12 Activity groups

The families of a session split into the groups of the programme (3.10), Giallo, Rosso and Blu, that
rotate through the activities together.

- **The Gruppi tab** of a session lists the families holding a place (titolari selected, invited or
  confirmed), each with its people: the first name, and the age at the start of the session for the young
  ones; never the health details. A family is in one group; the families without one are listed first.
- **Each group** shows how many families and people it has, and its leader: one person of the staff of the
  session, not of the v-team (a convocation to send, sent or accepted). A person leads one group: choosing who leads another one moves
  them there.
- **"Dividi le famiglie senza gruppo"** puts every family without a group into one, the largest family first
  into the group with the fewest people, so the groups stay even; the families already in a group stay.
  Moving a family by hand is always possible: dragging it to another group, or back among those without one
  (on a touch screen after a short press; let go away from every list, it stays where it was), or from the
  menu next to its name. "Senza gruppo" stays as the place to drop it while the groups can change. The
  family moves at once and the change is saved: every page that shows the group (the history of the session, the feedback by group,
  the exports) reads the saved one.
- "Scarica i gruppi (CSV)" downloads one row per person, group by group with its leader, then the families
  without a group; "Genera PDF dei gruppi" has the same on paper, each group with its leader and size, then
  each family with its people (both audited). Saving a group or a leader sends no email and is audited.
- A family that declines or is removed leaves its group, and so does cancelling the session; a leader who
  declines or whose convocation is withdrawn leaves the group without one. A completed session keeps its
  groups, read-only. Families and staff do not see the groups of an open session; a family sees its own, with who led it, in
  the history of the session (3.3).

### 3.13 Feedback of the families

What the families said at the end of their session, year by year, administration only (`/admin/feedback`,
`?anno=` and `?vista=commenti|staff`). Three tabs:

- **Voti**: the questions with a vote from 1 to 5, for the year or one session. Each shows how its votes
  split into 5, 4 and 1-3 (a thin bar: 5 solid, 4 lighter, 1-3 in the warning colour; the percentages are in
  the text). Activities first, then reception, spaces and staff; the most liked first. Then the suggestions
  that came back from several families, when the year has them (an imported one).
- **Commenti**: the written answers question by question, with search and filters by session and question.
  Anonymous: a family is a number within its session.
- **Staff**: presences per session and the votes of the activities each person led, per person (open a
  person for the sessions) or per activity (the same activity session by session). It has names.

2026 comes from the pages the camp published (Nicola): `scripts/import-feedback.mjs <folder> --apply --by
<admin>` reads `feedback-2026.html`, `commenti-2026.html` and `staff-2026.html` and keeps the year whole in
`feedback_archives` (one row per year, `data` as `shared/types/feedback.ts`), audited (`feedback.import`). The
staff part is kept as turns (an activity in a session, who led it, its votes): a turn in pairs is one turn with
two names, and the import stops if their votes differ. The numbers are Nicola's (a vote given to two
activities done in one slot counts for both).

From 2027 the **end-of-session questionnaire** fills the same pages (the form `feedback`, which the
administration builds, 3.8; the starting one, `shared/content/feedback-form.ts`, has the questions of 2026 so that
the years compare):

- It opens when the administration marks the session completed: the titolari who came (`confirmed`) receive
  `session.feedback` and find it in `/famiglia/sessioni` and at `/famiglia/questionario/:sessionId`; their home
  reminds them for 30 days. Families that declined, reserves and the other sessions' families cannot open it.
  It never opens in a year that was imported: the administration reads that year's archive, and answers there
  would never be seen.
- A vote from 1 to 5 for each activity of the session's programme (its copy, fixed when the session closes,
  with "Non fatta"), then the questions of the form: at the start information, reception, sensory room, staff and
  V-Team on a scale from 1 to 5 and six written questions. The scales from 1 to 5 are summed up with the votes,
  every other answer reads among the comments. A scale named as an activity of the session is not asked twice.
  At least one vote or answer, and the required ones; sent once, never changed
  (`feedback.submit` in the audit, with how many votes and answers, not their content). The page tells the
  family the answers reach the administration without its name.
- A year with no archive is read from the answers (`feedback_responses`, one row per family and session). A
  session's number is the one the calendar puts in its title ("Sessione 7 · …"), so it does not move when
  sessions are added, copied or deleted; the others follow by start date. A family is a number within its
  session in the order it answered; the suggestions summed up by the camp are not there.
- Staff: the people with an accepted convocation and the people the programme names in its group blocks
  ("Chiara e Marco", "Chiara ed Elisa" are two; a first name is matched to the session's staff when only one
  person has it, otherwise it stays as written). A turn is an activity in a session with the people who led it
  for some groups, and the votes of the families of those groups; a family without a group counts only when
  the whole activity had the same people.
- The demo seed has an invented 2025 (imported) and the answers of four families to the completed 2026
  session; famiglia@ has not answered yet.

### 3.14 Canteen

What the supplier of the meals needs for a session: the **Mensa** tab of the session.

- **Who eats**: every member of the families holding a place (their cards; a card still to fill in counts
  as its family) and the staff and v-team still in play (activeStaff). «Totale pasti» is the people at each
  meal, said by group, only the groups with someone: «60 di 12 famiglie, 10 dello staff e 2 del v-team».
  Families without cards are not counted until they fill in their data: the tab and the CSV name them, the
  text and the PDF for the supplier say how many.
- **Needs**: allergies and intolerances («senza lattosio», «senza glutine»…) and food preferences
  («vegetariana»…), each with how many and who, by name; then «Da sapere»: the food selectivity of the young
  people with a condition and the other notes. They come from «Informazioni utili» of the cards (3.8) and, for
  the staff, from their personal sheet (3.4, `staff_profiles.usefulInfo`, with a consent of their own: saving
  nothing withdraws it; their allergies not to food and their other details never reach the canteen).
- «Genera PDF per il fornitore» (the primary action) downloads an A4 PDF: the session and its dates, «Totale
  pasti» with the groups, each need with how many and who by first and last name, then «Da sapere». «Copia il
  testo» copies «Totale pasti 72 (persone a ogni pasto: 60 di 12 famiglie, 10 dello staff e 2 del v-team) di
  cui: 5 senza lattosio (…)»; «Scarica CSV» downloads the same. Health data with names: administration only;
  reading and downloads are audited (`session.canteen_view`, `session.canteen_export`, with `format: 'pdf'`
  for the PDF).

### 3.15 The guide

`/guida`, «Guida», at the end of the menu of every role, before «Privacy» (staff not approved yet too): what each person can do
in the gestionale, in plain words for people not at ease with a computer. Static text in
`shared/content/guide.ts`, one guide per role (staff and v-team share one), changed with the flow it describes;
the menu it describes is `navFor` (`shared/utils/nav.ts`), and a test checks that every page of it has its text.
Signed in only: help to sign in stays on the public pages (`/accedi` offers the new confirmation link).

- **Cosa puoi fare**: the role's menu as it is now, in its order, each item with a sentence on what it is for and
  a link to it, then «Il mio account». Staff not approved yet see the home alone, as in the menu.
- **Passo passo**: the common tasks as numbered steps, one action each, the buttons named as the pages show them
  («Conferma la partecipazione», «Invia il codice»…): the family's first steps, an invitation, a signature, the
  questionnaire; the staff's application, personal sheet, availability, convocation; the administration's life of a
  session, applications, convocations, documents to sign, resources, lodgings, groups and canteen, messages.
- **Domande frequenti**: questions and answers that open one by one (password, emails not arrived, who sees the
  health data, the reserve list, the daily email limit…).
- Families and staff end with how to reach the camp (`useContact`).

### 3.16 Anagrafica

`/admin/anagrafica`, «Anagrafica»: every person the camp keeps in touch with, with an account or without
(families met at events, donors, schools, people of past years), for mailing lists and groups. Administration only.
Tables `contacts`, `contact_groups`, `contact_group_members` (migration 0033).

- **A contact**: a type (`CONTACT_KINDS`: Famiglia, Staff, V-team, Sostenitore, Ente o partner, Altro), name and
  surname (either may be empty: many lists hold only the address) and the email, lowercase, one contact per address.
  The list shows whether an account has the same email (its role); the two are never linked by id, and deleting a
  contact leaves the account.
- **Groups**: named by the administration («Famiglie 2026», «Donatori»), a contact in any number of them. «Gruppi»
  creates, renames (the name is saved when the field is left) and deletes them; deleting a group keeps its contacts.
  A new group can also be typed in the group picker of a contact or of an import.
- **The list**: search by name or email, filter by type and by group (or «Senza gruppo»), 50 per page, by surname.
  «Aggiungi» adds one contact; each row can be changed or deleted.
- **Many at once**: tick the contacts (or the whole page, then «Seleziona tutti i N contatti trovati» to act on every
  one the filters find, on every page), then «Aggiungi a un gruppo», «Togli da un gruppo», «Cambia tipo» or
  «Elimina» (confirmed).
- **Import** («Importa un elenco»): a list pasted from a spreadsheet (cells split by tabs) or a CSV file
  (semicolons or commas; UTF-8, or Windows-1252 as Excel in Italian saves it), read in the browser
  (`shared/utils/contacts-import.ts`). With a header row the columns are found by name (Nome, Cognome, Tipo, «Nome e
  cognome», «Cognome e nome», «Name»; «Nome» alone is not split) and the email is the column with the @, whatever
  its title; without one the cell with the @ is the email, a known type is the type
  (labels and synonyms: «donatore», «volontaria», «scuola»…), the other cells the name and the surname. The preview
  shows how many contacts are ready, the first rows, and the rows left out with the reason (no email, email not
  valid, email repeated in the list, two addresses in one row). The administration picks the type of the rows
  without one, the groups every contact of the list joins, and whether contacts already in the registry take the
  type and names of the list (a blank cell changes nothing); otherwise they stay as they are, but still join the
  groups. At most 5000 rows at a time.
- **Export**: «Esporta CSV», the contacts the filters find (name, surname, email, type, groups), e.g. to load a group
  into a mailing list.
- **The accounts enter by themselves** (`enterRegistry` in `server/domain/contacts.ts`): a family when its address is
  confirmed, staff and v-team when they are approved too, with the type of their role, and a disabled account when it is
  enabled again; an address already there stays as it is. Moving a person to the other team changes their type (unless it is neither Staff nor V-team). Administration
  accounts do not enter. Migration 0043 brought in the accounts already open.
- **Unsubscribing** (`mailing_opt_outs`, by address: a contact deleted and added or imported again is still not
  written to): the link in every message to a contact opens the public page
  `/disiscrizione/:contactId`, where one button stops the messages (opening it changes nothing: mail scanners open
  links) and another starts them again; the address is masked. Mail clients can do it by themselves with a POST to
  `/api/unsubscribe/:contactId/mail`, which opened in a browser goes to the page. The administration sees «Non vuole messaggi» in the list and in the CSV and can set it
  from the contact. A form opened before a click on the link does not undo it: only a change is saved.
- **Writing**: «Scrivi» on the ticked contacts, on a row, or next to a group in «Gruppi» opens the composer (3.7); no
  email leaves from this page. Audited: `contact.import`, `contact.bulk`, `contact.delete`, `contact.export`,
  `contact.unsubscribe|resubscribe`, `contact_group.create|rename|delete`.

### 3.17 The privacy notice

`/privacy`, «Informativa privacy»: the information of articles 13 and 14 of the GDPR, one text for everyone, in plain
words. Static, in `shared/content/privacy.ts`: who decides about the data (Fondazione Vanni Longo ETS), what is
collected about families, staff and v-team, contacts and whoever signs, where it comes from, why and on which legal
basis, health data and their consent, photos, who sees the data, where they are, how long they stay, cookies, rights.
**It tells what the gestionale really does**: a new kind of data, reader or supplier changes its text, with the day at
the top (`PRIVACY_UPDATED`). A test checks that it names every kind of document people upload, the choices on photos
and the pages as the app does.
The forms the administration builds (3.8) can ask more than the starting ones: the notice names the kinds of data the
saved ones ask, and leaves the rest to «le altre risposte». What it says of the foundation (who it is, where to write,
five years, who is told what at the camp, photos) is what invictuscamp.it and its forms say.

- **Signed out**: a page to read of its own (`layouts/reading.vue`), linked at the bottom right of the sign-in and of
  the other public pages (a new tab: a form half filled is not lost) and by the registrations' tick «Ho letto
  l’informativa privacy» (`families.privacyConsentAt`).
- **Signed in**: inside the dashboard, «Privacy», the last item of the menu of every role.
- Each section has an anchor; the question on photos (3.8) opens `/privacy#foto`.
- Nothing on a page comes from another site: fonts and icons are in the bundle (`icon` in `nuxt.config.ts`), so the
  notice can say so, and the only cookies are the session's and the sidebar's.

### 3.18 Areas of the administration

An admin works in one or more areas (`users.admin_areas`, `shared/utils/admin-areas.ts`): **Generale** (everything:
the administration of before, alone when it is there), **Famiglie**, **V-team**, **Formazione**. Several areas add up.
The full matrix, page by page and handler by handler, is in `docs/aree/aree-review.md`, with William's decisions of
07/12/2026 at the end of `docs/aree/aree-design.md`. In short:

- **Famiglie**: families with their data, health ones too (audited as today); the sessions on the families' side
  (places, deadline and internal notes; opening the invitations, confirming, concluding only after the last day; never
  cancelling); Mensa (with the food allergies and diets of staff and v-team, as the privacy notice says), lodgings and
  groups of the families; releases; its resources, messages and emails; the forms of the families; feedback without
  the staff part.
- **V-team**: applications and people of the v-team, without their health data; convocations, lodgings, resources,
  messages and emails of the v-team; the roles of the v-team (the tags are the general area's, V-team gives them).
- **Formazione**: the trainings and, of staff and v-team approved or inactive, contacts, the sheet without health and
  without the contract formula, the identity document and the certificates. Never notes, review, tags, applications.
  It writes to one person or to who is interested in a training; Messaggi and Modelli are its Comunicazioni.
- **Generale only**: the staff team, users and areas, Anagrafica, the programme, the layout and photos of the lodgings,
  creating, cancelling, duplicating or deleting a session and its dates, place, description, staff needed, contract.

Rules:
- Every handler of `/api/admin` names its areas (`requireAdmin(event, ...areas)`, a test compares them with the
  matrix); what depends on the record (person, resource, message, template, email, file, team, session move) is
  decided by `server/domain/admin-areas.ts`. A part outside the areas is 403 «Questa parte non è tra le tue aree»; a
  record of another area is 404; recipients, targets or filters outside them are 403 and nothing is done.
- Resources (`documents.area`), messages (`communications.area`), templates (`message_templates.area`) and emails
  (`email_log.area`, written when they leave) have an area. A resource of another area with people of yours in it is
  read-only, with your people's rows; a draft is changed only by who wrote it or by the general area.
- Files (`/api/files/:id`): for an admin only the areas decide; any file not of an area is the general area's.
- Always at least one active admin of the general area (`areas.put`, account deletion: 409, under a lock).
- Areas are read at every request (and, for the client, at every fetch of the session): a change counts at once. No
  email. Admins of today are all of the general area: nothing changes until the general area gives other areas.

## 4. Emails

**Do not reply.** Emails leave from `noreply@invictuscamp.it` and, while `NUXT_EMAIL_REPLY_TO` is empty (as in
production), nobody reads a reply: the layout (`server/emails/layout.ts`) then opens the small print of every one
with «Non rispondere a questa email» and a link to
`/scrivici`: a public page (contacts of the Anagrafica have no account) with the addresses to write to. Signed-in
families and staff see their own (`useContact`), everyone else the addresses of families, staff, v-team and the
general one.

**Daily limit.** At most 100 emails leave per day (`server/domain/email-quota.ts`), the quota of Resend's free plan.
Resend counts a UTC day, so the count restarts at 01:00 Italian time (02:00 in summer). If Resend refuses for its own
quota (received emails count there too, and the plan also stops at 3,000 a month), the emails go back in the
queue. Every email leaves at once or waits in the queue (`email_log`, status `queued`) and leaves by itself, so that the
places of the day go first to who is waiting for a link (on 8 December 2026 a mailing took 50 places at 8:00 and four
families were left without their confirmation link):
- access emails with a link (`sensitive`: confirmation, password, invitation, the release of who signs without an
  account) leave at once up to 100; over it they wait at the head of the queue and leave as soon as the count restarts.
  Their link is never stored: the queue keeps who and what (`to_user_id`, `signature_request_id`) and writes the email
  again when it leaves, with a fresh link (`server/domain/access-emails.ts`), or withdraws it when nobody needs it any
  more. One the same as an access email already waiting is withdrawn. Links last from when the email leaves, and long
  enough for an email that arrives at night: 7 days the confirmation and the invitation, 24 hours the password;
- a signature code lasts 10 minutes and its person waits on the page, so it never waits: over 100 the page says when to
  ask again;
- ordinary emails leave at once up to 50, so that 50 stay for the access emails; over it they wait;
- the messages to contacts (3.7) always wait.

Except the access emails, the queue leaves only at 23:59 Italian time, with whatever is left of the day up to 100: the
ordinary emails first, then the messages to contacts. The admin sees today's count, the expected departures and the
queue in Comunicazioni, and the queue size in the Panoramica.

| Template | When | To |
|---|---|---|
| `auth.invite_family` / `_staff` / `_admin` | invitation by the administration, or reset asked by an invited user | the person |
| `auth.verify_email` | registration, new link | the person |
| `auth.reset_password` | password reset | the person |
| `session.invite` | session to `inviting`, titolare added while open | titolare |
| `session.invite_reminder` | invitation sent again to a family that has not answered | titolare |
| `session.reserve` | session to `inviting`, reserve added while open | reserve |
| `session.slot_offered` | reserve called while open | promoted family |
| `session.confirmed` | session to `confirmed` | titolari confirmed |
| `session.cancelled` | session cancelled | families invited or confirmed |
| `session.removed` / `session.reserve_removed` | titolare / reserve removed after being told | that family |
| `session.feedback` | session to `completed` (the end-of-session questionnaire, 3.13) | titolari confirmed |
| `family.age_notice` | family data completed with nobody within the camp's ages (3.8) | family |
| `staff.convocation` | convocation sent | staff member |
| `staff.convocation_cancelled` | sent convocation cancelled | staff member |
| `staff.session_cancelled` | session cancelled with sent convocations | staff member |
| `staff.availability_reopened` | «Riapri la disponibilità» from the person's page | staff member |
| `staff.approved` / `staff.rejected` | application approved (one or in bulk) / not selected | candidate |
| `signature.request` / `signature.reminder` | document to sign assigned / reminder | assignee |
| `document.read` / `document.read_reminder` | document to read assigned / reminder | assignee |
| `release.self` / `release.self_reminder` | release of who signs their own prepared / reminder or «Manda di nuovo il link» (3.8) | the email of their card |
| `signature.otp` | code requested | signer |
| `signature.signed` | signature completed | signer |
| `communication` | message from the dashboard | audience (3.7) |

Every email but `communication` can have its texts changed and, except access links, the code and the outcomes,
be switched off in Comunicazioni › Automatiche (3.7). Older log rows carry `auth.invite` for every invitation.

Emails never contain health details. Without `NUXT_RESEND_API_KEY` every email is recorded as
`simulated` and access links are printed in the dev console.

## 5. Privacy and security

- Health details: only after consent; visible to the family and the administration; not in lists, emails,
  toasts or logs; changes audited (`member.health_update`). The one exception: the administration's family
  list shows the ages of the members with a condition (no names, no details), not in its export (3.4); it
  can be filtered by how many there are, their age (5-10, 11-14, 15-18, 19-21, or none within 5-21, the
  rule of the age notice) and the type of
  condition («Tipologia»), which is never shown and whose use is audited (`family.health_filter`, and in
  `family.export`), and by any answer of the card of the young people with a condition («Risposta della scheda», for
  example the level of support of autism: any question the administration puts in that form), audited the same way with
  the question and the answer. The other filters: questionnaire status, region then province (the provinces of the
  region chosen), number of members, tags, and **«Diurne o residenziali»** (`shared/utils/stay.ts`): a family is
  diurna within 40 km of the camp by road (`DAY_FAMILY_KM`), residenziale beyond, from the town of its residence with a
  table of the app (`shared/content/towns.ts`), never from a service outside; «Da verificare» are those without a town
  or with one not recognised, which the administration corrects in the family page. The certificates and the diagnoses people upload, and the files answering the
  questions of the cards of the members, are health data too: every time
  the administration opens or downloads one it is audited (`document.health_view`, with the document, its kind and the
  account it belongs to), before the file leaves.
- Files are never public: downloads go through an authorised endpoint (`/api/files/:id` or an area endpoint), and so
  do the links of the resources (`/api/documents/:id/open`). Who opened a resource is the administration's only.
- Every list or detail endpoint checks the role and the ownership; ids from the client are never trusted. The one
  door without an account: the signing endpoints (`/api/signatures/:id`, its code, signature, PDF and signed copy) also
  open by the link of who signs their release without one (3.8, `requireSigner`), its token checked against that
  request alone.
- Sensitive actions are recorded in `audit_log` (status changes, reviews, signatures, account changes).
- Rate limits on sign-in, registration, reset and signature codes.
- Feedback (3.13): administration only. The comments are anonymous but may speak of the children; the staff
  part names people and their votes.

## 6. Not in sprint 1

The details of each card beyond name, birth date and relationship (sprint 2, still to define with the
camp), automatic reserve promotion, Resend delivery
webhooks, a qualified e-signature provider, multilingual interface, dark mode.

Production runs on Hetzner (server and files, Germany), Supabase (database, London) and Resend (emails): the privacy
notice names them and where they are, so a change of supplier or region changes its text.
