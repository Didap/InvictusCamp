# Aree dell'amministrazione: matrice corretta (punto 5 di Nicola, PR 12 e 13)

Parte dalla matrice proposta e la completa. Le righe cambiate sono segnate con **(*)**. Legenda: **G** Generale, **F** Famiglie, **V** V-team, **T** Formazione. G passa sempre.

## 0. Le correzioni in breve

1. (*) Mensa: l'eccezione ai dati sanitari di staff e v-team è scritta in R7, come già dice l'informativa.
2. (*) Email: colonna `email_log.area` scritta all'invio. Il calcolo di R6 serve solo a riempire le righe vecchie.
3. (*) Risorse su due livelli: l'area proprietaria gestisce la risorsa; un'area che ha persone dentro la vede e sollecita le sue.
4. (*) Bozze e modelli: l'area dà la lettura. Modifica ed elimina chi li ha creati, e G.
5. (*) Ultimo Generale protetto da un lock. Primo admin, seed e test nascono con `{general}`.
6. (*) Filtri, ricerche e conteggi lavorano solo su campi e persone che l'area vede. Un filtro fuori area è un 403.
7. (*) Note interne della sessione solo a G e F. F conclude una sessione solo dopo l'ultimo giorno.
8. (*) T vede gli attestati, non i dati anagrafici né i documenti `other`, con la stessa regola in elenco, pagina ed esportazione.
9. (*) F e V gestiscono gli accessi dei loro account (invito, nuovo link, password). F e V leggono l'Anagrafica del loro tipo (domanda 4).
10. (*) Tabella degli handler allineata a #81, #87, #88, #91, #92, #93, #94.

## 1. Regole

**R1. Aree.**
- `ADMIN_AREAS = ['general', 'family', 'volunteer', 'training']` in `shared/utils/constants.ts`, con `ENUM_META` (Generale, Famiglie, V-team, Formazione).
- Colonna `users.admin_areas text[] not null default '{}'`. Vincolo: un admin ha almeno un'area, solo valori di `ADMIN_AREAS`, e `general` sta da sola; famiglie e staff hanno `'{}'`.
- Migrazione: ogni admin di oggi riceve `{general}`.
- (*) Ogni punto che crea un admin o ne cambia il ruolo scrive le aree nello stesso `insert` o `update`: `ensureFirstAdmin` (`{general}`), `inviteUser`, `promoteToAdmin` (#84), `server/domain/seed.ts`, gli helper dei test db. Finché PR 13 non porta i moduli, un invito o «Sposta nell'amministrazione» senza aree vale `{general}`.
- (*) `ensureFirstAdmin` cerca un admin attivo con `general`, non un admin qualunque.

**R2. Somma.** Chi ha più aree ha l'unione dei loro permessi. `general` comprende le altre e si salva da sola.

**R3. Area di una persona.**
- Famiglie: l'account famiglia, i suoi componenti, chi firma senza account per quella famiglia (`signature_requests.memberId`, #91).
- V-team: gli account staff con `team = 'volunteer'`, in qualunque stato.
- Generale: gli account staff con `team = 'staff'` e gli account admin.
- Formazione legge (vista del §8) gli account staff delle due squadre con stato `approved` o `inactive`. Mai i candidati.

**R4. Risorse e documenti, su due livelli (*).**
- Colonna `documents.area` (`general`, `family`, `volunteer`) su **tutti** i documenti, scritta alla creazione:
  - liberatoria (`familyId`): `family`;
  - scheda personale (`staffUserId`): la squadra della persona. `team.put` la aggiorna nella stessa transazione, schede archiviate comprese;
  - contratto della sessione e risorse visibili a `staff` o `both`: `general`;
  - visibilità `family`: `family`; visibilità `volunteer`: `volunteer`;
  - «Solo a chi la assegno»: l'area di chi la crea, se ha una sola area tra F e V e non ha G. Altrimenti si sceglie nel modulo, con una proposta presa dal tipo di bersaglio (famiglie: `family`; v-team: `volunteer`; altri: `general`). Solo G la cambia dopo;
  - migrazione: le stesse regole. Senza visibilità: `family` se tutte le richieste vive sono di famiglie, `volunteer` se sono tutte del v-team, altrimenti `general`.
- **Proprietà** (l'area di `documents.area`): modifica, sostituzione del file, visibilità e «Chi la vede», «Assegna», archiviazione, annullamento di una richiesta, registro letture completo.
- **Persone dentro**: un'area ha persone dentro una risorsa se almeno una richiesta viva è di una sua persona (R3), oppure se la visibilità mostra la risorsa alle sue persone (`family` per F; `volunteer` o `both` per V). In questo caso:
  - la vede in sola lettura in Risorse e nella scheda Risorse della sessione, solo con le righe e le letture delle sue persone e con i conteggi calcolati su di loro;
  - ne apre il PDF o il link;
  - sollecita le sue persone, una per una o tutte insieme.
- Fuori da questi due casi, per l'area la risorsa non esiste (404).

**R5. Messaggi.**
- Colonna `communications.area` (`general`, `family`, `volunteer`, `training`), riscritta a ogni salvataggio. Vale la prima tra `family`, `volunteer`, `training` che (a) chi scrive ha e (b) ammette tutti i destinatari (§9.1); altrimenti `general`. Per questa regola G conta come F e V. Il destinatario `training` dà sempre `training`.
- L'area dà la lettura: elenco, pagina del messaggio, consegna.
- (*) Modificare, inviare o eliminare una bozza: solo chi l'ha scritta (`sentBy`) o G, e sempre con destinatari ammessi.
- Migrazione: come se ogni messaggio l'avesse scritto G. Per i destinatari di prima del 1/12: `all_families` dà `family`; `all_staff` e `staff_candidates` danno `general`.
- Se una persona cambia squadra, i messaggi già salvati restano nella loro area.

**R6. Email (*).**
- Colonna `email_log.area` (`general`, `family`, `volunteer`, `training`), scritta da `deliver()` dal campo `area` che ogni `EmailMessage` porta (`server/emails/types.ts`):
  - `session.*`, `family.*`, liberatorie (anche a chi firma senza account, #91): `family`;
  - `staff.*` e schede personali: la squadra della persona al momento dell'invio;
  - `signature.*`, `document.*`: l'area della persona della richiesta;
  - `auth.*`: l'area della persona (per gli admin `general`);
  - messaggi: `communications.area`;
  - anagrafica: `family` per i contatti di tipo Famiglia, `volunteer` per quelli di tipo V-team, altrimenti `general`.
- Migrazione: l'area di `toUserId`; se manca, il tipo di `contactId`; altrimenti `general`.
- Chi vede: G tutto; F e V la loro area più le email arrivate al proprio indirizzo; T non ha il registro.
- L'email resta nella sua area anche quando l'account viene eliminato (#94 mette `toUserId` a null) o il contatto cambia tipo.

**R7. Dati sanitari (*).**
- Delle famiglie (sezione riservata, documenti sanitari, file delle domande nelle schede dei componenti di #90, filtro «Tipologia», età con disabilità nell'elenco): G e F, con l'audit di oggi.
- Di staff e v-team (sezione riservata, `healthAnswers`, allergie non alimentari, `otherInfo`, documenti sanitari): solo G (domanda 1).
- Eccezione scritta: la Mensa (G F) mostra per nome allergie e intolleranze alimentari, diete e note per la cucina di staff e v-team, come dice l'informativa («Chi prepara i pasti»). La lettura resta registrata (`session.canteen_view`). Mai allergie non alimentari, mai `otherInfo`.
- Un file è sanitario se lo dice `healthDocument` (`server/domain/health-documents.ts`): categorie `medical_certificate` e `diagnosis`, più i file risposta delle schede dei componenti (#90). Nessuna regola d'area riscrive questo elenco per conto suo.

**R8. Risposte.**
- Sezione fuori area: 403 «Questa parte non è tra le tue aree».
- Record fuori area (persona, risorsa, messaggio, email, file): 404, come oggi per chi non ne è il proprietario.
- Destinatari, bersagli, persone, campi o filtri fuori area in una richiesta: 403 che dice cosa non si può fare. Non si fa niente a metà.

**R9. Dichiarazione e controllo.**
- Ogni handler sotto `server/api/admin` chiama `requireAdmin(event, ...aree)` con le aree esplicite, anche quando sono tutte.
- (*) Le regole sul singolo record stanno in un modulo solo, `server/domain/admin-areas.ts`: `areaOfUser`, `areaOfDocument`, `hasPeopleIn`, `areaOfCommunication`, più i frammenti SQL per gli elenchi (persone, documenti, richieste, messaggi, email dell'area). Filtri e controlli usano le stesse funzioni.
- Test sui file: nessun `requireAdmin(event)` senza aree, e ogni file di `server/api/admin` compare nella tabella del §6.1, tenuta come dato nel test.
- `/api/files/:id`, `/api/documents/:id/open` e `/api/signatures/:id/copy` usano lo stesso modulo (§6.2, §7).

**R10. Aree sempre aggiornate.**
- Server: le legge dalla riga utente, che `requireUser` rilegge a ogni richiesta.
- Client: `session.adminAreas`, aggiunto da `server/plugins/staff-session.ts` a ogni fetch della sessione e mai sigillato nel cookie.

**R11. Filtri, ricerche, conteggi (*).**
- Un filtro o una ricerca lavora solo sui campi che l'area vede. Un parametro su un campo nascosto risponde 403, non viene ignorato.
- Ogni conteggio (badge, schede, numeri del cruscotto, persone per tag o per ruolo, `StaffCounts`) si calcola nella query sulle persone e sui record dell'area, oppure non si manda.

**R12. Ultimo Generale (*).**
- Resta sempre almeno un admin attivo con `general`.
- `areas.put`, `delete.post` (#94) e ogni cambio di ruolo o di stato di un admin prendono lo stesso `pg_advisory_xact_lock` prima di contare. Il conteggio è «un altro admin attivo con `general`»; se non c'è, 409.
- Nessuno elimina il proprio account (#94 lo rifiuta già). Togliersi `general` si può solo se resta un altro G, e la schermata lo avvisa.

## 2. Menu (`navFor(role, staffInArea, adminAreas)`)

| Voce | G | F | V | T |
|---|---|---|---|---|
| Panoramica | sì | sì | sì | no |
| Sessioni | sì | sì | sì | no |
| Programma | sì | no (scheda Programma della sessione) | no (idem) | no |
| Alloggi (schema e foto) | sì | no (scheda Alloggi della sessione) | no (idem) | no |
| Famiglie | sì | sì | no | no |
| Staff | sì | no | no | vista formazione |
| V-team | sì | no | sì | vista formazione |
| Moduli | sì | i cinque delle famiglie | quello del v-team | no |
| Formazione | sì | no | no | sì |
| Risorse | sì | sì | sì | no |
| Comunicazioni | sì | sì | sì | Messaggi e Modelli |
| Anagrafica | sì | (*) contatti di tipo Famiglia (domanda 4) | (*) contatti di tipo V-team (domanda 4) | no |
| Feedback | sì | sì | no | no |
| Utenti | sì | no | no | no |
| Guida, Privacy, Il mio account | sì | sì | sì | sì |

## 3. Pagine e prima pagina

| Pagina | Aree | Note |
|---|---|---|
| `/admin` | G F V | blocchi del §10 |
| `/admin/sessioni` | G F V | «Nuova sessione» solo G |
| `/admin/sessioni/nuova` | G | |
| `/admin/sessioni/:id` | G F V | schede del §4; un `?tab=` fuori area apre la Panoramica |
| `/admin/programma`, `/admin/programma/:year` | G | |
| `/admin/alloggi` | G | |
| `/admin/famiglie`, `/:id`, `/liberatoria`, `/modulo` | G F | |
| `/admin/staff`, `/admin/staff/:userId` | G T | T: vista formazione |
| `/admin/staff/modulo` | G | |
| `/admin/v-team`, `/admin/v-team/:userId` | G V T | T: vista formazione |
| `/admin/v-team/modulo` | G V | |
| `/admin/moduli` | G F V | solo i moduli dell'area |
| `/admin/moduli/:key` | per chiave, §11 | |
| `/admin/formazione` | G T | |
| `/admin/risorse`, `/admin/risorse/:id`, i vecchi `/admin/documenti/*` | G F V | R4 |
| `/admin/comunicazioni`, `/nuova` | G F V T | §9 |
| `/admin/comunicazioni/:id` | area del messaggio | |
| `/admin/comunicazioni/automatiche/:key` | G F V | modifica secondo §9.4 |
| `/admin/anagrafica` | G; (*) F e V per tipo (domanda 4) | |
| `/admin/feedback` | G F | `?vista=staff` solo G |
| `/admin/utenti` | G | |

- Prima pagina: `ROLE_HOME.admin` diventa una funzione delle aree. `/admin` per chi ha G, F o V; `/admin/formazione` per chi ha solo T.
- Pagina fuori area: il middleware rimanda alla prima pagina.
- Persona, risorsa o messaggio di un'altra area: 404 «non trovato». Per V questo sostituisce il rimando di oggi da `/admin/v-team/:id` a `/admin/staff/:id`.
- (*) Le pagine di T non chiamano `staff/labels` né `/api/admin/sessions`, che oggi `app/pages/admin/staff/index.vue` e `[userId].vue` chiamano appena si aprono.

## 4. Schede della sessione

| Scheda | G | F | V | T |
|---|---|---|---|---|
| Panoramica | tutto | dettagli e numeri delle famiglie, note interne; «Modifica» con tre campi (posti per le famiglie, rispondere entro, note interne); passaggi a Inviti aperti e Confermata; (*) a Conclusa solo dopo l'ultimo giorno; «Prossimo passo» delle famiglie; menu ⋯ «Scarica le famiglie (CSV)» | (*) dettagli e numeri senza note interne, con i numeri del v-team; niente Modifica, passaggi di stato, Prossimo passo né menu ⋯ | no |
| Famiglie | sì | tutte le azioni (aggiungi, chiama la riserva, riordina, risposta per telefono, reinvia, togli, WhatsApp, scrivi) | no | no |
| Alloggi | sì | assegna le famiglie; «Mostra l'alloggio alle famiglie» (#87); PDF e CSV dello schema; staff e v-team per nome, in lettura | assegna il v-team; famiglie solo con `id`, `familyName`, `lodgingId`; staff per nome, in lettura; niente PDF né CSV | no |
| Gruppi | sì | sposta le famiglie, «Dividi le famiglie senza gruppo», PDF e CSV; chi guida in lettura | no | no |
| Mensa | sì | sì, intera, staff e v-team compresi (R7) | no | no |
| Staff (coordinatore compreso) | sì | no | no | no |
| V-team | sì | no | sì | no |
| Programma | sì | lettura e «PDF per le famiglie» | lettura e PDF | no |
| Risorse | sì | (*) le risorse di F; in sola lettura quelle con famiglie della sessione dentro; «Aggiungi una risorsa»; «Assegna» alle famiglie della sessione | (*) le risorse di V; in sola lettura quelle con il v-team della sessione dentro (contratto e `both` compresi, solo le righe del v-team); «Assegna» al v-team della sessione | no |
| Comunicazioni | sì | messaggi di area F, email `family`; «Scrivi alle famiglie» | messaggi di area V, email `volunteer`; «Scrivi al v-team» | no |

- Le schede di un'altra area non compaiono.
- Restano solo di G: annullare, duplicare ed eliminare la sessione; cambiare titolo, date, luogo, descrizione, persone di staff necessarie e contratto; «Crea una copia per questa sessione».
- (*) F porta una sessione a Conclusa solo dopo `endDate`, e lo controlla il server: concludere congela il programma e chiude convocazioni, alloggi e gruppi di staff e v-team.
- (*) Con «Apri gli inviti» F manda alle famiglie date e luogo decisi da G: la conferma li mostra.

## 5. Azioni fuori dalla sessione

**Famiglie (`/admin/famiglie`), G F:** cerca e filtri, «Tipologia» compreso (con audit); «Esporta» (Excel e PDF con #92); «Modifica il testo della liberatoria»; (*) «Invita una famiglia».

**Pagina di una famiglia, G F:** modifica dei dati, cambio del referente (#88), «Aggiungi a una sessione», Dati sulla salute (con audit), documenti personali (i sanitari con audit), Firme, Note interne, Scrivi, WhatsApp, (*) «Invia di nuovo l'invito», «Manda il link per la password». «Elimina l'account» (#94): solo G.

**Elenco Staff:** G tutto; T vista formazione.

**Elenco V-team:** G e V tutto; T vista formazione. Comprende le schede «Da valutare», «Approvato», «Tutti»; i filtri (con #93 anche «Risposta della scheda»); l'approvazione in blocco; «Modulo della scheda»; «Ruoli e valutazione». V crea, rinomina ed elimina i ruoli del v-team; i tag li crea, rinomina ed elimina solo G, V li assegna alle persone.

**Pagina di una persona:**

| Azione | persona dello staff | persona del v-team |
|---|---|---|
| Approva, Non selezionare, Approva comunque, Comunica l'esito, Disattiva, Riattiva | G | G V |
| Ruoli, Tag (assegnare), Note interne | G | G V |
| Riapri la disponibilità | G | G V |
| Sezione riservata sulla salute, documenti sanitari | G | G |
| Sposta nell'altra squadra | G | G |
| Firme: leggi e sollecita | G | G V |
| Firme: annulla | proprietà della risorsa | proprietà della risorsa |
| (*) Invia di nuovo l'invito, link per la password | G | G V |
| (*) Elimina l'account, Ripristina (#94) | G | G |
| Scrivi, WhatsApp | G T | G V T |

**Formazione (`/admin/formazione`), G T:**
- aggiungi, modifica (con la data, #86), elimina;
- interessati, con il link alla persona (T arriva alla vista formazione);
- (*) «Scrivi agli interessati»: apre il compositore con il destinatario `training` e `optionId`.

**Altre pagine:**
- Feedback: G e F leggono Voti e Commenti; la vista Staff solo G.
- Programma, Alloggi (schema e foto), Utenti: solo G.
- Anagrafica: §11.
- Il mio account: tutti; mostra «Le tue aree» in sola lettura, con la nota che le cambia chi ha l'area Generale.

## 6. API

### 6.1 Per cartella (`server/api/admin/**`)

| Handler | Aree | Filtro o vincolo |
|---|---|---|
| `automatic-emails/index.get`, `[key].get`, `[key]/preview.post` | G F V | anteprima con dati di esempio |
| `automatic-emails/[key].put`, `[key].delete`, `[key]/active.put`, `[key]/test.post` | per chiave | `session.*`, `family.*`: G F; `staff.*`, `signature.*`, `document.*`, `auth.*`: G |
| `automatic-emails/[key]/send.post` | G F | solo email alle famiglie di una sessione |
| `communications/index.get` | G F V T | per `communications.area`, bozze comprese |
| `communications/[id].get` | area del messaggio | 404 fuori area |
| `communications/[id].put`, `[id]/send.post`, `[id].delete` | (*) area del messaggio e autore della bozza, oppure G | destinatari ammessi (§9.1); area riscritta |
| `communications/index.post`, `drafts.post`, `audience.post`, `preview.post` | G F V T | destinatari ammessi; area scritta (R5); (*) con la domanda 4 respinta, `audience.post` dà a F e V solo il numero dei contatti, non `recipients` |
| `communications/options.get` | G F V T | per T `sessions` vuoto |
| `contact-groups/**` | G | |
| `contacts/index.get`, `index.post` | G; (*) F e V sul proprio tipo (domanda 4) | tipo forzato |
| `contacts/[id].put` | G; (*) F e V sul proprio tipo | il tipo non cambia |
| `contacts/[id].delete`, `bulk.post`, `import.post`, `export.get` | G | |
| `convocations/index.get` | G V | V: convocazioni e persone disponibili solo del v-team |
| `convocations/index.post`, `send.post` | per squadra | tutte nell'area, altrimenti 403 e niente fatto |
| `convocations/[id]/cancel.post`, `[id]/index.patch` | per squadra | ruolo della squadra (già controllato) |
| `dashboard.get` | G F V | §10; T 403 |
| `documents/index.get` | G F V | R4: proprie e con persone dentro, anche con `?sessionId=` |
| `documents/index.post`, `link.post` | G F V | visibilità ammesse (§11); area secondo R4 |
| `documents/options.get` | G F V | persone dell'area, documenti di proprietà |
| `documents/[id].get`, `[id]/views.get` | proprietà; persone dentro in lettura | chi non possiede vede solo le righe delle sue persone |
| `documents/[id].patch`, `[id]/archive.post`, `[id]/file.post`, `[id]/staff-resource.put`, `[id]/assign.post` | proprietà | l'area la cambia solo G; visibilità e bersagli del §11 |
| `documents/[id]/remind.post` | proprietà; (*) persone dentro | chi non possiede sollecita solo le sue persone |
| `email-log/index.get`, `[id].get`, `queue.get` | G F V | per `email_log.area`, più l'indirizzo proprio |
| `email-log/quota.get` | G F V T | solo i numeri del giorno |
| `families/**` (con `[id]/health.get`, `export.get`, `notes.put`, `[id]/members/[memberId]/referent.put` di #88) | G F | audit come oggi |
| `feedback/index.get`, `feedback/[year].get` | G F | per F senza la parte `staff` |
| `forms/index.get` | G F V | solo le chiavi dell'area |
| `forms/[key].get`, `forms/[key].put` | per chiave, §11 | |
| `lodgings/index.get` | G F V | |
| `lodgings/index.post`, `[id].put`, `[id].delete`, `[id]/photos/index.get`, `index.post`, `index.put`, `[photoId].put`, `[photoId].delete` (#87) | G | |
| `message-templates/index.get` | G F V T | tutti i modelli |
| `message-templates/index.post` | G F V T | (*) prende l'area di chi lo crea |
| `message-templates/[id].put`, `[id].delete` | (*) area del modello, oppure G | |
| `programmes/index.get`, `[year].get` | G F V | |
| `programmes/index.post`, `[year].put` | G | |
| `release-text/index.get`, `index.put`, `renew.post`, `preview.post` (#81) | G F | |
| `sessions/index.get` | G F V | (*) `StaffCounts` solo a G; a V i numeri del v-team |
| `sessions/index.post`, `[id]/duplicate.post`, `[id]/index.delete`, `contract-options.get` | G | |
| `sessions/[id]/index.get` | G F V | `moves`: F verso `inviting`, `confirmed` e `completed` (dopo `endDate`); V nessuno; (*) `notes` solo a G e F |
| `sessions/[id]/index.patch` | G F | F cambia solo `familySlots`, `responseDeadline`, `notes`: un altro campo diverso dal salvato dà 403 e non si salva niente |
| `sessions/[id]/status.post` | G F | F mai `cancelled`; (*) `completed` solo dopo `endDate` |
| `sessions/[id]/export.get`, `candidates.get`, `families.get`, `families.post`, `families/[participationId]/answer.post`, `cancel.post`, `resend.post`, `call-reserve.post`, `reserves.put`, `sessions/by-family/[familyId].get` | G F | |
| `sessions/[id]/canteen.get`, `canteen/export.get`, `canteen/pdf.get` | G F | audit come oggi; R7 |
| `sessions/[id]/groups.get`, `groups/[participationId].put`, `groups/distribute.post`, `groups/export.get`, `groups/pdf.get` | G F | |
| `sessions/[id]/groups/leader.put` | G | chi guida è dello staff |
| `sessions/[id]/lodgings.get` | G F V | per V le famiglie hanno solo `id`, `familyName`, `lodgingId` |
| `sessions/[id]/lodgings/[participationId].put`, `lodgings/export.get`, `lodgings/pdf.get`, `lodgings/shared.put` (#87) | G F | |
| `sessions/[id]/lodgings/staff/[convocationId].put` | secondo la squadra della convocazione | |
| `sessions/[id]/programme.get`, `programme/pdf.get` | G F V | |
| `sessions/[id]/programme.post`, `.put`, `.delete` | G | |
| `signatures/index.get?userId=` | area della persona | T 403 |
| `signatures/[id]/remind.post` | proprietà della risorsa o area della persona | |
| `signatures/[id]/cancel.post` | proprietà della risorsa | |
| `staff/index.get` | G V T | V: `team=volunteer` forzato. T: due squadre, `approved` e `inactive`, campi e filtri del §8. `question` (#93) solo sulle domande che l'area vede (salute già 400; `contractType` 403 per T) |
| `staff/export.get` (#92) | staff: G T; v-team: G V T | T: colonne e filtri del §8 |
| `staff/labels.get` | G V | V: ruoli del v-team; tag con conteggi sul solo v-team |
| `staff/approve.post` | per squadra | tutte nell'area, altrimenti 403 e nessuna approvata |
| `staff/roles/index.post`, `roles/[id].put`, `roles/[id].delete` | secondo la squadra del ruolo | |
| `staff/tags/**` | G | |
| `staff/[userId]/index.get` | per squadra; T | T: DTO ridotto del §8 se la persona è nell'area staff, altrimenti 404 |
| `staff/[userId]/health.get` | G | |
| `staff/[userId]/notes.put`, `tags.put`, `roles.put`, `status.post`, `outcome.post`, `availability-reopen.post` | per squadra | |
| `staff/[userId]/team.put` | G | aggiorna `documents.area` delle schede; la conferma dice cosa passa all'altra area |
| `training/**` | G T | |
| `users/index.get` | G; F V T solo con `ids=` | solo gli account dell'area, niente `q`; gli altri id spariscono dalla risposta |
| `users/index.post` | G; (*) F con `role: 'family'` | per un admin le aree sono obbligatorie (fino a PR 13 valgono `{general}` se mancano) |
| `users/[id]/invite.post`, `password-reset.post` | G; (*) F sugli account famiglia, V sugli account del v-team | |
| `users/[id]/make-admin.post` | G | aree scritte nello stesso update |
| `users/[id]/areas.put` (nuovo) | G | almeno un'area; R12; audit `user.admin_areas` |
| `users/[id]/delete.post`, `deletion.get`, `restore.post` (#94) | G | R12 per gli admin. `disable.post` ed `enable.post` spariscono con #94 |

### 6.2 Endpoint condivisi

- `/api/files/:id`: tabella del §7.
- `/api/documents/:id/open`: proprietà o persone dentro (R4). Per gli admin nessuna lettura registrata, come oggi.
- `/api/signatures/:id/copy`: proprietà della risorsa o area della persona. L'accesso con il link di #91 resta com'è.
- Senza area perché non sono admin: `signatures/[id]/file.get` e `family/releases/*` (#91), `family/members/file.post` e `staff/sheet/file.post` (#90), `/api/dev/*` (solo sviluppo).

### 6.3 Handler che filtrano

`dashboard.get`, `sessions/index.get`, `sessions/[id]/index.get`, `sessions/[id]/index.patch`, `sessions/[id]/status.post`, `sessions/[id]/lodgings.get`, `feedback/[year].get`, `forms/index.get`, `staff/index.get`, `staff/export.get`, `staff/labels.get`, `staff/[userId]/index.get`, `convocations/index.get`, `documents/index.get`, `documents/[id].get`, `documents/[id]/views.get`, `documents/options.get`, `communications/index.get`, `communications/options.get`, `communications/audience.post`, `email-log/index.get`, `email-log/queue.get`, `users/index.get`, `contacts/index.get` (domanda 4), più i tre endpoint condivisi.

Filtri e conteggi si fanno nella query, mai dopo (R11): così numeri, pagine e badge restano giusti.

## 7. File (`/api/files/:id`)

| File | G | F | V | T |
|---|---|---|---|---|
| PDF di una risorsa (liberatorie e schede personali comprese) | sì | proprietà `family` o famiglie dentro | proprietà `volunteer` o v-team dentro | no |
| Copia firmata | sì | risorsa di F o persona di F | risorsa di V o persona di V | no |
| Documento personale di una famiglia o di un componente | sì | sì (i `healthDocument` con audit) | no | no |
| Documento personale di una persona del v-team | sì | no | sì, tranne i `healthDocument` | `certification` (anche `id_document` se la domanda 2 dice sì), solo per persone nell'area staff |
| Documento personale di una persona dello staff | sì | no | no | come sopra |
| CV | sì | no | solo del v-team | no |
| Foto degli alloggi (#87) | sì | sì | sì | no |
| Qualunque altro file (sostituito, orfano, non classificato) | sì | no | no | no |

- (*) Per gli admin decide solo l'area. La regola «caricato da te» resta per famiglie e staff, come oggi.
- L'audit `document.health_view` resta per G e F e si scrive prima di mandare il file.

## 8. Campi nascosti

**Formazione, elenchi Staff e V-team:**
- Righe: solo `approved` e `inactive`, delle due squadre.
- Campi: `userId`, nome, cognome, email, telefono (con WhatsApp), squadra, stato (Attiva o Inattiva).
- Mai: `roles`, `tags`, `city`, `birthDate`, `appliedAt`, `availableSessions`, `available`.
- (*) Filtri nel server: `q` cerca solo in nome, email e telefono; `question` (#93) solo sulle domande visibili, mai salute né `contractType`. `tab` diverso da `approved`, `role`, `age`, `availability`, `sessionId`: 403. Le stesse regole valgono per `staff/export.get`.
- Nell'interfaccia spariscono le schede «Da valutare» e «Tutti», i filtri per ruolo, età e disponibilità, «Modulo della scheda», «Ruoli e valutazione», «Approva». Restano «Cerca» e «Risposta della scheda».

**Formazione, pagina di una persona** (DTO ridotto):
- Sì:
  - nome, email, telefono, squadra, stato;
  - le risposte della scheda, senza la sezione salute, senza `contractType` e senza `move`;
  - (*) senza i dati anagrafici di `StaffSheet` (nascita, codice fiscale, indirizzo), salvo risposta diversa alla domanda 2;
  - i documenti `certification`, compresi i file delle domande di #90 con quella categoria;
  - le formazioni a cui è interessata;
  - Scrivi e WhatsApp.
- Mai:
  - `tags`, `reviewNotes`, `reviewedAt`, `reviewedByName`, `appliedAt`, `cv`, `outcome`, `roles`, `healthConsentAt`;
  - disponibilità, convocazioni, `documentsMissing`;
  - documenti diversi da `certification` (salvo `id_document`, domanda 2);
  - le Firme e il menu ⋯.

**V-team, pagina di una persona del v-team:** come per G, tranne la sezione riservata, i file `healthDocument` (non compaiono nell'elenco e il file risponde 404), «Sposta nello staff» ed «Elimina l'account».

**V-team nella sessione:** in Alloggi le famiglie solo con `familyName`; la Panoramica in sola lettura, (*) senza note interne.

**Famiglie nella sessione:** nei Gruppi chi guida è in sola lettura; la Panoramica si modifica con tre campi; la Mensa è intera (R7).

**Famiglie, Feedback:** niente parte Staff e niente vista Staff.

**Famiglie e V-team, compositore:** dei contatti dell'anagrafica solo «Tutti i contatti di tipo Famiglia» o «Tutti i contatti di tipo V-team»; niente gruppi né scelta uno per uno.

**Tutti tranne G:** «Nuova sessione», «Duplica», «Elimina la sessione», «Annulla la sessione», «Crea una copia per questa sessione», Utenti, Programma, Alloggi (schema e foto), «Elimina l'account», «Ripristina», aree.

## 9. Comunicazioni

### 9.1 A chi scrive ciascuna area

| Destinatari | G | F | V | T |
|---|---|---|---|---|
| Contatti dell'anagrafica: gruppi o scelti uno per uno | sì | no | no | no |
| Contatti dell'anagrafica per tipo | tutti i tipi | solo Famiglia | solo V-team | no |
| Famiglie di una sessione | sì | sì | no | no |
| Staff di una sessione (squadra staff, o tutte e due) | sì | no | no | no |
| V-team di una sessione (`teams: ['volunteer']`) | sì | no | sì | no |
| Persone scelte (`users`) | tutte | account famiglia | account del v-team | account delle due squadre nell'area staff |
| (*) Interessati a una formazione (`training`, `optionId`) | sì | no | no | sì |

- `session_staff` senza `teams` vale per tutte e due le squadre: per V è un 403.
- Il server ricontrolla i destinatari a ogni salvataggio e a ogni invio, perché una persona può aver cambiato squadra.
- T non scrive un messaggio da zero: parte da una persona o da «Scrivi agli interessati».

### 9.2 Messaggi e bozze
- «Messaggi» e la scheda Comunicazioni della sessione mostrano i messaggi dell'area (R5), bozze comprese. G li vede tutti.
- (*) Una bozza la modifica, la invia o la elimina chi l'ha scritta, oppure G.

### 9.3 Modelli (*)
- Colonna `message_templates.area`: la prima tra F, V, T che ha chi crea il modello, altrimenti `general`. I modelli di oggi diventano `general`.
- Tutte le aree che scrivono usano tutti i modelli. Li modificano ed eliminano (con conferma) solo l'area del modello e G.

### 9.4 Email automatiche

| Email (catalogo) | Leggere e anteprima | Testi, accesa o spenta, «Invia una prova a me» | «Invia a mano» |
|---|---|---|---|
| Sessioni (`session.*`) e Famiglie (`family.age_notice`) | G F V | G F | G F |
| Staff (`staff.*`, comuni alle due squadre), Risorse e firme, Accesso | G F V | G | no |

T non vede le email automatiche.

### 9.5 Coda e quota
I numeri del giorno li vedono tutti. L'elenco della coda è filtrato per `email_log.area`; G lo vede intero.

### 9.6 Registro
- G vede tutto.
- F e V vedono la loro area e le email arrivate al proprio indirizzo; un'email fuori area dà 404.
- T non ha il registro: vede la consegna dei suoi messaggi nella pagina del messaggio.

## 10. Cruscotto

| Blocco | G | F | V |
|---|---|---|---|
| Prossima sessione e quelle dopo | famiglie e staff, come oggi | famiglie | v-team: accettate, in attesa, da inviare (servono conteggi nuovi) |
| Candidature staff da valutare | sì | no | no |
| Candidature v-team da valutare | sì | no | sì |
| Dati della famiglia da confermare | sì | sì | no |
| Firme e letture in attesa | tutte | (*) richieste di persone di F | (*) richieste di persone di V |
| Email non recapitate (30 giorni), Email in coda | tutte | `email_log.area = 'family'` | `email_log.area = 'volunteer'` |
| Da fare: sessione finita, riserva da chiamare, famiglie senza risposta oltre il termine | sì | sì | no |
| Da fare: convocazioni dello staff da inviare, persone dello staff da trovare | sì | no | no |
| Da fare: convocazioni del v-team da inviare | sì | no | sì |
| Da fare: firme o letture oltre la scadenza | tutte | (*) richieste di persone di F | (*) richieste di persone di V |
| Da fare: «chiede di cambiare la disponibilità» | tutte | no | solo del v-team |
| Da fare: inviti scaduti | sì | no (lo stato dell'invito si vede nella pagina della famiglia) | no (idem, nella pagina della persona) |

- Chi ha solo T non ha il cruscotto: la sua prima pagina è Formazione. Chi ha T insieme a un'altra area vede i blocchi dell'altra area.
- Ogni voce porta a una pagina dell'area.

## 11. Anagrafica, moduli, risorse, documenti generati, convocazioni

**Anagrafica.**
- G: tutto.
- (*) F e V (domanda 4): elenco filtrato sul proprio tipo; aggiungere e modificare contatti del proprio tipo, senza cambiarne il tipo.
- Gruppi, importazione, cambio di tipo, eliminazione, disiscrizioni e CSV: solo G.
- T: niente.

**Moduli.**

| Modulo (chiave) | G | F | V | T |
|---|---|---|---|---|
| Dati della famiglia (`family`), le tre schede dei componenti (`adults`, `youngWithCondition`, `youngWithoutCondition`), questionario di fine sessione (`feedback`) | sì | sì | no | no |
| Scheda dello staff (`staff`) | sì | no | no | no |
| Scheda del v-team (`volunteer`) | sì | no | sì | no |

**Risorse.**

| | G | F | V |
|---|---|---|---|
| Proprie | tutte | area `family` (risorse e liberatorie) | area `volunteer` (risorse e schede del v-team) |
| (*) In sola lettura (R4) | | con famiglie dentro | con v-team dentro (contratto e `both` compresi) |
| Visibilità ammesse (creazione e «Chi la vede») | tutte | Famiglie; Solo a chi la assegno | V-team; Solo a chi la assegno |
| Bersagli di «Assegna» | tutti | famiglie scelte, tutte le famiglie, famiglie di una sessione | persone del v-team scelte, tutto il v-team approvato, v-team di una sessione (filtro per squadra nuovo su `session_staff`) |
| Contratto della sessione (`contract-options`) | sì | no | no |
| Testo delle liberatorie e «Chiedi la firma sul nuovo testo» | sì | sì | no |

T non ha le Risorse.

**Documenti generati.**

| Documento | G | F | V | T |
|---|---|---|---|---|
| Liberatorie (PDF, firme, anteprima del testo) | sì | sì | no | no |
| Scheda personale PDF di una persona dello staff | sì | no | no | no |
| Scheda personale PDF di una persona del v-team | sì | no | sì | no |
| Mensa, PDF e CSV | sì | sì | no | no |
| Schema degli alloggi, PDF e CSV | sì | sì | no | no |
| Gruppi, PDF e CSV | sì | sì | no | no |
| Programma, «PDF per le famiglie» | sì | sì | sì | no |
| Famiglie della sessione (CSV) | sì | sì | no | no |
| Esporta famiglie (Excel e PDF, #92) | sì | sì | no | no |
| Esporta staff (#92) | sì | no | no | colonne e filtri del §8 |
| Esporta v-team (#92) | sì | no | sì | colonne e filtri del §8 |
| CSV dell'anagrafica | sì | no | no | no |
| Copie firmate | proprietà della risorsa o area della persona (§7) | | | |

**Convocazioni di staff e v-team.**
- Scheda Staff della sessione, coordinatore compreso: solo G.
- Scheda V-team: G e V. V:
  - aggiunge solo persone del v-team approvate;
  - dà o toglie «V-team tecnico»;
  - invia le convocazioni con il proprio messaggio e le ritira;
  - assegna gli alloggi;
  - usa «Scrivi ai convocati» solo per il v-team;
  - vede lo stato del contratto ma non lo cambia.
- Selezione e «Invia la convocazione» sulle due liste insieme: solo G.
- Testo dell'email `staff.convocation`: G. Il messaggio di un singolo invio lo scrive chi invia.
- Annullare la sessione, che ritira tutte le convocazioni: G.
- Disponibilità, approvazione, disattivazione: secondo la squadra.

## 12. Come si assegnano le aree

**Dove.**
- In `/admin/utenti`, solo G. Ogni riga admin mostra le sue aree.
- Dal menu della riga, «Cambia le aree». La schermata (da affidare a vitantonio) deve:
  - presentare le quattro aree con una frase ciascuna:
    - Generale: «Tutto il gestionale, compresi staff, utenti e anagrafica»;
    - Famiglie: «Famiglie con i loro dati, anche sanitari; sessioni dal lato delle famiglie; mensa (con le allergie alimentari di staff e v-team), alloggi e gruppi delle famiglie; liberatorie»;
    - V-team: «Candidature e persone del v-team, senza i dati sanitari; convocazioni, alloggi, risorse e messaggi del v-team»;
    - Formazione: «Formazioni proposte e, di staff e v-team, contatti e attestati»;
  - dire che Generale comprende le altre;
  - chiedere almeno un'area;
  - dire cosa cambia per quella persona;
  - avvisare se stai togliendo Generale a te stesso;
  - funzionare a 390px.

**Altri punti in cui si scelgono.**
- Invito di un admin: aree nello stesso modulo.
- «Sposta nell'amministrazione»: aree nella conferma, che diventa una schermata.
- Fino a PR 13, in tutti e due i casi le aree mancanti valgono `{general}`.

**Regole.**
- Almeno un'area per admin; R12 per l'ultimo Generale.
- Le modifiche valgono dalla richiesta successiva. Nessuna email.
- Audit: `user.admin_areas` con prima e dopo; `user.invite` e `user.role_change` registrano anche le aree.

**Admin di oggi:** tutti con Generale, quindi nulla cambia finché G non assegna aree diverse.

**Seed:** un admin di prova per area (`admin-famiglie@`, `admin-vteam@`, `admin-formazione@` invictuscamp.local, password demo), per `page-check` e `check-pages`.

## 13. Casi di confine

1. **La sessione è di tre aree.** Panoramica, Alloggi, Programma, Risorse e Comunicazioni sono condivise; ogni area vede le sue parti e agisce solo su quelle (§4).
2. **Stati della sessione.** F apre gli inviti e conferma; conclude solo dopo l'ultimo giorno, perché concludere congela il programma e chiude il lato di staff e v-team. Annullare resta di G, perché annulla anche le convocazioni.
3. **Campi della sessione riservati a G:** date, luogo, persone di staff necessarie, contratto, titolo, descrizione. Le date fanno decadere le conferme di disponibilità dello staff; la descrizione la leggono anche staff e v-team nella convocazione.
4. **Alloggi.** Un alloggio è di una famiglia oppure di staff e v-team, mai di tutti e due. V può mettere un volontario in un alloggio dove dorme già qualcuno dello staff, ma non toglie le persone dello staff. PDF e CSV contengono i telefoni dei referenti: solo G e F.
5. **Gruppi.** F divide le famiglie; chi guida è dello staff, lo sceglie G e F lo vede soltanto.
6. **Mensa.** G e F la vedono intera, comprese allergie alimentari e diete di staff e v-team per nome, come dice l'informativa. Il resto della sezione riservata di staff e v-team no. V non vede la Mensa.
7. **Cambio di squadra** (solo G). Passano all'altra area la pagina, le firme, la scheda in vigore e quelle archiviate (con `documents.area` aggiornata), le note interne, i tag, il CV e le email future. Messaggi ed email già partiti restano nell'area da cui sono partiti. La conferma lo dice.
8. **Contratto della sessione.** È una risorsa di G. V lo vede in sola lettura con le sole righe del v-team, sollecita i suoi, non lo annulla e non lo cambia.
9. **Firme.** Vedere e sollecitare seguono la persona; modificare, assegnare e annullare seguono la proprietà della risorsa.
10. **File.** Senza l'area in `/api/files/:id` chiunque abbia il ruolo admin scaricherebbe tutto, certificati medici compresi: vale la tabella del §7, che di default risponde solo a G.
11. **Compositore.** Carica i nomi delle persone scelte con `users?ids=`, che per F, V e T risponde solo con persone della loro area. T scrive da una persona o con il destinatario `training`.
12. **Messaggi di G.** Prendono l'area dei destinatari (R5): F e V vedono cosa è arrivato alle loro persone anche quando ha scritto G. Le bozze di G però le modifica solo G.
13. **Chi firma senza account (#91).** È delle Famiglie; le sue email hanno `email_log.area = 'family'` (R6).
14. **Più aree.** Vale l'unione. Nelle schede condivise si agisce sulle liste di ogni area; il messaggio prende l'area secondo R5.
15. **Ultimo Generale.** Togliergli l'area o eliminarlo dà 409, sotto lock (R12).
16. **Aree cambiate a pagina aperta.** La chiamata successiva risponde 403 e non si salva niente a metà. Il menu si aggiorna al caricamento successivo. I file che l'admin aveva caricato per l'area persa non si aprono più.
17. **Link vecchi ed email.** Una pagina di un'altra area porta alla prima pagina; una persona, risorsa o messaggio di un'altra area risulta «non trovato».
18. **Cruscotto e guida.** Ogni voce porta a una pagina dell'area. La guida descrive il menu dell'area (`guidePages(navFor(...))`).
19. **Admin senza aree.** Il vincolo lo impedisce. Se capitasse: 403 ovunque e una pagina che dice di chiedere a chi ha l'area Generale.
20. (*) **Account eliminato (#94).** Le sue email restano nell'area con cui sono partite; dei suoi documenti decide #94.
21. (*) **Filtro su un campo nascosto.** È un 403, anche nell'esportazione.

## 14. Cosa non fa

- Nessuna area per singola sessione o famiglia: chi ha Famiglie lavora su tutte.
- Nessun Generale in sola lettura.
- La squadra staff non ha un'area sua: resta del Generale.
- La Formazione non ha sessioni, risorse, cruscotto, registro email né invii a liste (a parte gli interessati a una formazione).
- I modelli dei messaggi hanno un'area solo per chi li modifica, non per chi li usa. L'audit non ha una colonna area. (*) Il registro email la ha (R6).
- Nessuna email quando cambiano le aree.
- L'informativa privacy non va cambiata: chi legge resta chi organizza il camp, e la Mensa è già descritta.

## 15. Come sappiamo che funziona

- **Test sui file (R9):** nessun handler admin senza aree; ogni file di `server/api/admin` è nella tabella del §6.1.
- **Test db per area:**
  - per ogni cartella, almeno un handler chiamato da ogni area, con l'esito atteso (200, 403 o 404);
  - ogni filtro del §6.3 controllato su ciò che deve mancare: per T niente `tags`, `reviewNotes`, `cv`, sezione salute, `contractType`, `StaffSheet`, documenti diversi da `certification`; per V sugli alloggi niente `people` e `needs`, nella sessione niente `notes`; per F sul feedback niente parte staff;
  - (*) per T l'esportazione e l'elenco con `tab=review`, `role`, `age`, `availability`: 403; `q` con il nome di una città: nessun risultato in più;
  - ogni riga della tabella dei file (§7), compreso un file non classificato (solo G) e un file `diagnosis` di una persona del v-team (404 per V);
  - (*) R4: una risorsa `both` con richieste del v-team, che V vede in sola lettura con le sole righe del v-team e non può modificare;
  - (*) R5: una bozza di G alle famiglie, che F legge ma non modifica né elimina; (*) i modelli: T non modifica un modello `general`;
  - (*) R6: l'email di #91 a chi firma senza account finisce in `family`; un account eliminato con #94 lascia le sue email in `family`;
  - (*) R12: due transazioni parallele che tolgono Generale ai due ultimi G, una sola passa; `ensureFirstAdmin` crea `{general}`;
  - (*) F conclude una sessione prima di `endDate`: 403; F cambia `startDate`: 403 e niente salvato;
  - destinatari dei messaggi, `users?ids=`, riempimento iniziale delle colonne.
- **Pagine:** `check-pages` per ogni admin di prova, desktop e telefono: nessuna voce di menu risponde 403 o porta fuori area. `page-check` della sessione come F e come V; della pagina di una persona come T.
- **In uso:** dopo la prima settimana chiediamo a Nicola quali azioni le sue persone hanno dovuto chiedere al Generale. Ognuna è un errore della matrice o una scelta da confermare.

## 16. Ordine del lavoro e testi

**PR 12 (dati e server)**, dalla parte più rischiosa alla rifinitura:
1. Aree sull'utente, vincolo e migrazione; `ensureFirstAdmin`, seed e helper dei test; default `{general}`; `requireAdmin(event, ...aree)`; `server/domain/admin-areas.ts`; `session.adminAreas`; test sui file (rosso finché la passata non è finita).
2. `/api/files/:id`, `/api/documents/:id/open`, `/api/signatures/:id/copy`.
3. Colonne `documents.area` (su tutti i documenti), `communications.area`, `email_log.area` (con `area` in `EmailMessage` e in ogni costruttore di email), `message_templates.area`, ciascuna con il suo riempimento iniziale e i suoi test.
4. Passata sugli handler, cartella per cartella, con i filtri del §6.3 e di R11.
5. Utenti: `areas.put`; invito e «Sposta nell'amministrazione» con le aree; #94 allineata a R12, con il lock; invito e password a F e V (domanda 5).

PR 12 si unisce dopo #91 e #94, che toccano `email_log`, `signature_requests` e `users`.

**PR 13 (interfaccia):**
1. `navFor` con le aree, mappa pagina → aree nel middleware, prima pagina.
2. Schede e azioni della sessione.
3. Viste ridotte: Formazione su Staff e V-team (senza chiamare `staff/labels` né `sessions`); Alloggi per V; Gruppi e Feedback per F; Panoramica per F e V.
4. Cruscotto per area, con i conteggi del v-team.
5. Utenti: schermata delle aree; `/account` con «Le tue aree».
6. Guida e FAQ per area (compresa la risposta su chi vede i dati sanitari), seed con gli admin di prova, `check-pages` per area.

In produzione nessuna area diversa da Generale finché PR 13 non è in produzione con `check-pages` verde per ogni admin di prova.

**Testi da aggiornare:**
- `docs/spec.md`: §1 ruoli, §2 pagine, §5 privacy, e una nuova §3.18 con questa matrice in breve.
- `CLAUDE.md`: regole Access (`requireAdmin(event, ...aree)` e `server/domain/admin-areas.ts`) e Health data (eccezione della Mensa, staff e v-team solo G).
- `PRODUCT.md`, sezione Users: una riga che dica che l'amministrazione lavora per aree e che i dati sanitari restano a Famiglie e Generale, Mensa a parte.
- `shared/content/guide.ts`.
- Testi dell'interfaccia senza «l'amministrazione»: per il 403 «Questa parte non è tra le tue aree».

## 17. Domande per William

1. **V e la salute del v-team.** Nicola scrive che l'admin v-team «vede tutto ciò che riguarda il vteam». Proposta: per ora no, perché si può aprire dopo senza danni; da dire a Nicola.
2. **T e i dati anagrafici.** Nascita, codice fiscale, residenza e `id_document` servono per iscrivere ai corsi o intestare gli attestati? Proposta: no, finché Nicola non lo chiede.
3. **Mensa.** F legge per nome allergie alimentari e diete di staff e v-team, come dice l'informativa? Proposta: sì.
4. **Anagrafica per tipo a F e V.** Proposta: sì, in lettura e per aggiungere contatti, visto che F legge già i contatti dal compositore. Se è no, `audience.post` dà a F e V solo il numero.
5. **Accessi.** F reinvia l'invito e il link per la password agli account famiglia, e V a quelli del v-team? Proposta: sì.
6. **Conclusa.** F conclude una sessione solo dopo l'ultimo giorno? Proposta: sì.

## Buchi trovati dal revisore
- Mensa contro R7, contraddizione interna. R7 dice che i dati sanitari di staff e v-team li vede solo G, ma §4 e §8.6 danno a F la Mensa intera, e la Mensa legge `staff_profiles.usefulInfo` (sezione riservata, sotto `usefulInfoConsentAt`) con nome e cognome (`server/domain/canteen.ts:51`). Se si implementa R7 alla lettera, o si toglie lo staff dalla Mensa di F (e la cucina perde i pasti speciali dello staff) o resta un'eccezione non scritta. L'informativa la prevede già (`shared/content/privacy.ts:349`, «Chi prepara i pasti ... dello staff e del v-team»). Va scritta in R7 come eccezione esplicita: solo allergie e intolleranze alimentari, diete e note per la cucina, solo dentro la Mensa, lettura registrata (`session.canteen_view`), mai allergie non alimentari né `otherInfo`.
- R6 (area dell'email calcolata, nessuna colonna per §13) non regge con le PR aperte. #91 manda codice e link a chi firma senza account con `toUserId` null e senza `contactId` (`issueSignatureCode` in `server/domain/signatures.ts`, branch `liberatoria-firma`: `toUserId: request.userId`, che è null quando firma un `memberId`). R6 le mette in `general` e F non vede le email delle sue liberatorie. §8.13 lo ammette ma non dice dove sta il dato, e PR 12 aggiunge solo tre colonne. #94: la cancellazione vera mette `email_log.toUserId` a null (`onDelete: 'set null'`, `server/db/schema.ts:874`) e lo storico di quella famiglia finisce in `general`. Cambiare `contacts.kind` sposta all'indietro le email già partite. Serve `email_log.area` scritta da `deliver()` leggendo un campo `area` di `EmailMessage` (`server/emails/types.ts:16`); R6 resta solo per il riempimento iniziale.
- L'ultimo Generale non è protetto dalla concorrenza. In #94 `deletableUser` (`server/domain/users.ts`, branch `elimina-account`) blocca con `for update` solo l'account da eliminare e poi cerca «un altro admin attivo». Se A elimina B mentre B elimina A, tutti e due vedono l'altro ancora attivo e restano zero admin. Con le aree succede lo stesso con due `areas.put` paralleli che tolgono `general`. In `areas.put`, `delete.post` e in ogni cambio di ruolo o stato di un admin serve un `pg_advisory_xact_lock` costante (o `for update` su tutti gli admin attivi con `general`) prima del conteggio. Il conteggio di #94 diventa «un altro admin attivo con `general`».
- `ensureFirstAdmin` (`server/domain/users.ts:329`, chiamata da `server/plugins/start.ts`) non compare nella matrice. Inserisce l'admin senza aree, quindi con il vincolo di R1 una installazione nuova non riesce a creare il primo account. In più considera «presente» qualunque admin attivo: se restano solo admin di area, il recupero con `NUXT_FIRST_ADMIN_EMAIL` non parte. Deve inserire `{general}` e cercare un admin attivo con `general`. Vale lo stesso per gli admin demo di `server/domain/seed.ts` (`--fresh` compreso), per `promoteToAdmin` (`server/domain/users.ts:163`, #84, nello stesso `update` di `role`) e per gli helper dei test db.
- Con le risorse su un livello solo (R4) V non vede le firme del suo v-team. Una risorsa per le due squadre (visibilità `both`) e il contratto della sessione sono `general`. Quindi V non li vede né in Risorse né nella scheda Risorse della sessione, il cruscotto non gli conta le firme in ritardo dei volontari (`server/api/admin/dashboard.get.ts:119-131` conta per richiesta, senza area) e `documents/[id]/remind.post` è fuori dalla sua area: può solo sollecitare persona per persona. F ha lo stesso problema con una risorsa `general` assegnata solo a famiglie, dato che R4 propone Generale come predefinito quando la crea G. Bisogna separare la proprietà della risorsa (modifica, file, visibilità, Assegna, archivia, annulla) dalle richieste: vederle, aprire il PDF e sollecitare seguono l'area della persona, in sola lettura e con le sole righe delle sue persone.
- I modelli dei messaggi sono scrivibili da tutte le aree (§9.3, §13): T o F possono modificare o eliminare «Convocazione staff» di G. È proprio l'invasione di campo che Nicola chiede di evitare, e `message_templates` non ha né area né autore (`server/db/schema.ts:841`). Proposta: colonna `area` sui modelli. Tutti li usano, li modificano ed eliminano solo l'area che li ha creati e G.
- Bozze: con R5 una bozza scritta da G alle famiglie prende area `family`, quindi F la apre, la cambia, la invia o la elimina. `deleteDraft` (`server/domain/audiences.ts:259`) non controlla l'autore. L'area deve dare solo la lettura: modificare, inviare ed eliminare una bozza spetta a chi l'ha scritta (`communications.sentBy`) e a G.
- Note interne della sessione: `camp_sessions.notes` è testo libero che F modifica (è uno dei tre campi della sua Modifica) e che V legge (`SessionDetail.notes`, `shared/types/sessions.ts:84`; §4 dà a V «dettagli e numeri in lettura»). Da lì un dato di una famiglia, anche sanitario, arriva all'area V-team. Le note vanno tolte dal DTO per V: note della sessione solo a G e F.
- «Segna come conclusa» data a F (§4; §8.2 la descrive come un passaggio che scrive solo alle famiglie) fa di più. `transitionSession` (`server/domain/sessions.ts:828`) congela il programma (`freezeSessionProgramme`, dato di G) e la sessione esce da `SESSION_EDITABLE_STATUSES`, quindi convocazioni, alloggi e gruppi di staff e v-team rispondono 409 (`server/domain/staff.ts:827,911`). Non c'è controllo sulla data: F può concludere una sessione che non è ancora cominciata e far partire il questionario alle famiglie. Per chi non ha G il server accetti `completed` solo dopo `endDate`.
- Filtri ed esportazione della Formazione. Oggi `staff/index.get` manda tutta la squadra, in tutti gli stati e con tutti i campi, e filtra il client (lo dice il commento in `server/api/admin/staff/index.get.ts`). #92 aggiunge `staff/export.get` con `tab` (`review`/`approved`/`all`), `role`, `age`, `availability`, `q` (`staffListFiltersSchema` in `shared/schemas/staff.ts`, branch `esporta-elenchi`). Per T, `tab=review` o `all` esporta i candidati, e `role`, `age`, `availability` sono oracoli sui campi che §7 gli nasconde. Anche `q` cerca in `city` (`shared/utils/staff-list.ts:41` sullo stesso branch). Per T il server forza `approved`/`inactive` e risponde 403 a `tab` diverso da `approved` e a `role`, `age`, `availability`, `sessionId`, oltre che alla `question` di #93 su `contractType`; `q` cerca solo in nome, email e telefono. #93 rifiuta già a tutti le domande della sezione salute.
- Nella vista formazione elenco e pagina non sono coerenti. §7 toglie `city` e `birthDate` dall'elenco, ma nella pagina dà «la scheda personale», cioè `StaffSheet` con data e luogo di nascita, codice fiscale e indirizzo (`shared/types/staff.ts:37-46`): dati più identificanti della città. Serve una sola regola per elenco, pagina ed esportazione. Se a T servono per iscrivere ai corsi o intestare gli attestati li vede ovunque, altrimenti da nessuna parte. Proposta: da nessuna parte, finché Nicola non dice che servono.
- T e i documenti `other` (§6.2, §7). `other` raccoglie tutto quello che non ha una categoria: ci può finire il certificato del casellario giudiziale (dato dell'art. 10 GDPR, che chi lavora con minori spesso deve presentare), un permesso di soggiorno, un certificato medico caricato nella categoria sbagliata. Nicola parla di «formazione/attestati»: T vede `certification` (compresi i file delle domande di #90 con quella categoria), `id_document` solo se William conferma che serve, `other` mai.
- Nei file «sanitario» è definito per categoria (§6.2 «tranne il certificato medico», §7 con elenchi di categorie). Le categorie sanitarie però sono due (`HEALTH_DOCUMENT_CATEGORIES` in `shared/schemas/families.ts:299`: `medical_certificate` e `diagnosis`), e con #90 è sanitario anche ogni file risposta della scheda di un componente, di qualunque categoria (`healthDocument` in `server/domain/health-documents.ts`, branch `domanda-file`). Tutte le regole d'area devono usare quel predicato, non un elenco riscritto. Manca anche la regola predefinita: un file che non rientra in nessuna riga della tabella (il PDF sostituito con `documents/[id]/file.post`, un file orfano) va aperto solo da G.
- La regola «File caricato da te: sì a tutti» (§6.2), applicata agli admin, scavalca l'area: chi ha caricato una risorsa delle famiglie e poi perde l'area Famiglie continua a scaricarla, contro §8.16. Per gli admin deve decidere solo l'area; la regola dell'autore resta per famiglie e staff (`server/api/files/[id].get.ts:19`).
- Il compositore mostra a F l'anagrafica che §11 gli nega. Con «Contatti dell'anagrafica per tipo: Famiglia», `communications/audience.post` risponde con `recipients` (`AudienceSummary`, `shared/types/communications.ts:16-28`), cioè nomi ed email di tutti i contatti di tipo Famiglia. Le strade sono due: F legge l'Anagrafica filtrata per tipo (e V la sua), oppure per F e V `audience.post` restituisce solo il numero. Nicola dice che F «vede tutto ciò che riguarda famiglie», quindi la prima.
- Gli account di famiglie e v-team li gestisce solo G (§5, `users/**`). F non può reinviare l'invito a una famiglia, mandarle il link per la password né invitarla; V lo stesso con il v-team. Sono le richieste più frequenti («non mi è arrivata l'email») e arriveranno tutte al Generale (§14, «In uso»). Proposta: `invite.post`, `password-reset.post` e `users/index.post` con `role: 'family'` a F sugli account famiglia; `invite.post` e `password-reset.post` a V sugli account del v-team; `make-admin`, aree, elimina e ripristina restano a G.
- La tabella §6.1 è già indietro rispetto alle PR aperte. #94 toglie `users/[id]/disable.post` ed `enable.post`, dove la matrice appoggia la regola dell'ultimo Generale, e aggiunge `delete.post`, `deletion.get`, `restore.post`, più «Elimina l'account» nel menu ⋯ di `app/pages/admin/famiglie/[id].vue` e `app/pages/admin/staff/[userId].vue`, che sono pagine di F e V. #92 aggiunge `staff/export.get`, #81 `release-text/preview.post`, #87 `lodgings/[id]/photos/**` e `sessions/[id]/lodgings/shared.put`, #88 `families/[id]/members/[memberId]/referent.put`. La tabella deve nominarli uno per uno, perché è l'elenco con cui il test di R9 confronta i file.
- Se PR 12 va in produzione prima di PR 13 si rompono due cose. PR 12 rende obbligatorie le aree nell'invito e in «Sposta nell'amministrazione», ma i moduli che le mandano arrivano con PR 13 (`app/components/users/InviteScreen.vue` e la conferma di #84): tra i due deploy G non può più invitare un admin. Inoltre le pagine che T dovrà usare chiamano già al caricamento handler che la matrice gli nega: `app/pages/admin/staff/index.vue:20,29` (`useStaffLabels`, che chiama `staff/labels`, e `/api/admin/sessions`) e `[userId].vue:33`. In PR 12 le aree mancanti valgono `{general}`, e in produzione nessuna area diversa da Generale si assegna prima di PR 13 e di un giro verde di `check-pages` per ogni admin di prova.
- V e la salute del v-team. Nicola scrive che l'admin v-team «vede tutto ciò che riguarda il vteam», mentre la decisione 2 e R7 la lasciano al solo G. È la scelta prudente (aprire dopo costa poco, tornare indietro dopo una lettura no), ma contraddice la frase e va detta a Nicola. Chi guida i volontari nelle attività può aver bisogno delle allergie non alimentari (punture d'insetto) e delle «altre informazioni».
- Conteggi fuori area. `staff/labels.get` dà a V tutti i tag con `people` contato su staff e v-team insieme (`StaffTagDto`, `shared/types/staff.ts:83-88`). `sessions/index.get`, `sessions/[id]/index.get` e il cruscotto danno a F e V gli `StaffCounts` della squadra staff. §6.3 chiede di filtrare nella query gli elenchi, non i numeri: ogni conteggio va calcolato sulle persone dell'area, o tolto.
- Cambio di squadra (§8.7). Spostare una persona dallo staff al v-team porta a V tutta la storia scritta da G: `reviewNotes`, tag, email di esito, CV, firme, schede archiviate. La conferma di `team.put` deve dirlo. R5 invece non segue il cambio, perché l'area del messaggio si scrive al salvataggio, e questo contraddice «passa con tutto». Va scritto quale delle due regole vale.
- «Scrivi agli interessati» con `?userIds=` (§5) congela l'elenco nell'indirizzo, si ferma a 200 persone (`ID_LIST_MAX`, `shared/schemas/common.ts:111`) e costringe il server a ricontrollare ogni id. È più semplice un nuovo tipo di destinatario `training` con `optionId` in `zAudience` (`shared/schemas/communications.ts:75`), risolto dal server all'invio: area Formazione per costruzione, nessun limite, nessun elenco vecchio.
- R9 verifica che ogni handler dichiari le sue aree, non che controlli il record. Metà della tabella dice «secondo la squadra», «area della risorsa» o «area del messaggio». Senza un modulo unico (`server/domain/admin-areas.ts` con `areaOfUser`, `areaOfDocument`, `areaOfCommunication` e i frammenti SQL per gli elenchi) ogni handler riscrive la regola, e filtri e controlli finiscono per divergere. Il test sui file deve anche confrontare i file di `server/api/admin` con l'elenco di §6.1.
- Testi: il 403 di R8, «Questa parte è di un'altra area dell'amministrazione», va contro la regola dei testi del piano (`docs/piano-task-finali.md:25`, niente «l'amministrazione»). Per esempio: «Questa parte non è tra le tue aree».