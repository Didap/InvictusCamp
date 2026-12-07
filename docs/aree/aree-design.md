# Aree dell'amministrazione: matrice d'accesso (punto 5 di Nicola, PR 12 e 13)

**Raccomandazione.** Quattro aree sull'utente admin, che si sommano: Generale (cioè l'admin di oggi, che vede tutto), Famiglie, V-team, Formazione.
- Ogni area **agisce** solo sulle sue persone e sulla sua parte della sessione.
- Vedere il **nome** di una persona di un'altra area dove serve a coordinarsi (chi occupa un alloggio, chi guida un gruppo) non è un'invasione.
- Vederne i **dettagli** (contatti, esigenze, salute, valutazione, candidatura) sì, ed è escluso.
- Decide il server. L'interfaccia mostra solo quello che l'area può usare.

**Se non facciamo niente, peggiora.** Ogni nuovo account admin (per primo quello della formazione) vede i dati sanitari delle famiglie, le note e i tag dello staff, e può convocare o annullare sessioni.

**Costo.**
- PR 12 tocca ogni handler admin e tre endpoint condivisi, e aggiunge tre colonne.
- PR 13 tocca menu, sessione, cruscotto, utenti e guida.
- Da qui in poi ogni funzione nuova deve dire di quale area è.

Legenda: **G** Generale, **F** Famiglie, **V** V-team, **T** Formazione. G passa sempre.

## 1. Regole generali

**R1. Aree.**
- `ADMIN_AREAS = ['general', 'family', 'volunteer', 'training']` in `shared/utils/constants.ts`, con `ENUM_META` (Generale, Famiglie, V-team, Formazione).
- Le chiavi sono le stesse di `STAFF_TEAMS` e `CONTACT_KINDS`, così le corrispondenze sono dirette.
- Colonna `users.admin_areas text[] not null default '{}'` con un vincolo: un admin ha almeno un'area, famiglie e staff nessuna.
- Migrazione: ogni admin di oggi riceve `{general}`.

**R2. Somma.** Chi ha più aree ha l'unione dei loro permessi. Generale comprende tutte le altre: si salva soltanto `general`.

**R3. Area di una persona.**
- Famiglie: l'account famiglia, i suoi componenti e chi firma senza account per quella famiglia.
- V-team: gli account staff della squadra `volunteer`.
- Generale: gli account della squadra `staff` e gli account admin.
- Formazione **legge** (vista ridotta, §7) le persone di staff e v-team già nell'area staff (stato `approved` o `inactive`). I candidati mai.

**R4. Area di un documento.**
- Liberatoria: Famiglie.
- Scheda personale: l'area che la persona ha **oggi**. Se cambia squadra, passano anche le schede archiviate.
- Risorsa: colonna nuova `documents.area` (`general`, `family`, `volunteer`):
  - visibilità `family` dà `family`; `volunteer` dà `volunteer`; `staff` o `both` danno `general`;
  - «Solo a chi la assegno»: l'area di chi la crea, se ha una sola area tra Famiglie e V-team e non ha Generale. Altrimenti si sceglie nel modulo («Di quale area è», predefinita Generale). Il Generale può cambiarla.
- Il contratto di una sessione è `general`.
- Migrazione: dalla visibilità come sopra. Senza visibilità: `family` se tutte le richieste vive sono di famiglie, `volunteer` se sono tutte del v-team, altrimenti `general`.

**R5. Area di un messaggio.**
- Colonna nuova `communications.area` (`general`, `family`, `volunteer`, `training`), riscritta a ogni salvataggio.
- Vale la prima tra `family`, `volunteer`, `training` che (a) chi scrive ha e (b) ammette quei destinatari (§9.1); altrimenti `general`. Per questa regola il Generale conta come Famiglie e V-team, non come Formazione.
- Esempio: un messaggio del Generale alle famiglie di una sessione è `family`, quindi l'area Famiglie lo vede.
- Migrazione: come se l'avesse scritto il Generale. I destinatari di prima del 1/12: `all_families` dà `family`; `all_staff` e `staff_candidates` danno `general`.

**R6. Area di un'email del registro** (calcolata, senza colonna).
- `toUserId`: l'area della persona (R3).
- `contactId`: il tipo del contatto (Famiglia dà `family`, V-team dà `volunteer`, gli altri `general`).
- Altrimenti `general`.
- In più ognuno vede le email arrivate al proprio indirizzo (per esempio le prove).

**R7. Dati sanitari.**
- Delle famiglie (sezione riservata, documenti sanitari, filtro «Tipologia», età con disabilità nell'elenco): G e F.
- Mensa: G e F.
- Di staff e v-team (sezione riservata della scheda, certificati medici): solo G.

**R8. Risposte.**
- Sezione fuori area: 403 «Questa parte è di un'altra area dell'amministrazione».
- Record fuori area (persona, risorsa, messaggio, email): 404, come oggi per chi non ne è il proprietario. Non si dice che esiste.
- Destinatari, bersagli, persone o campi fuori area in una richiesta: 403 che dice cosa non si può fare. Nulla viene fatto a metà.

**R9. Ogni handler dichiara le sue aree.**
- Ogni handler sotto `server/api/admin` chiama `requireAdmin(event, ...aree)` con le aree esplicite, anche quando sono tutte.
- Un test sui file fallisce se un handler chiama `requireAdmin(event)` senza aree.
- `/api/files/:id`, `/api/documents/:id/open` e `/api/signatures/:id/copy` applicano le stesse regole (§6.2).

**R10. Aree sempre aggiornate.**
- Server: legge le aree dalla riga utente, che `requireUser` rilegge già a ogni richiesta.
- Client: riceve `session.adminAreas`, letto a ogni fetch della sessione come `staffStatus` (`server/plugins/staff-session.ts`), mai sigillato nel cookie.

## 2. Menu (`navFor(role, staffInArea, adminAreas)`)

| Voce | G | F | V | T |
|---|---|---|---|---|
| Panoramica | sì | sì | sì | no |
| Sessioni | sì | sì | sì | no |
| Programma | sì | no (lo legge nella scheda Programma della sessione) | no (idem) | no |
| Alloggi (schema del campo) | sì | no (lo schema è nella scheda Alloggi della sessione) | no (idem) | no |
| Famiglie | sì | sì | no | no |
| Staff | sì | no | no | sì, vista formazione |
| V-team | sì | no | sì | sì, vista formazione |
| Moduli | sì | sì, i cinque delle famiglie | sì, quello del v-team | no |
| Formazione | sì | no | no | sì |
| Risorse | sì | sì | sì | no |
| Comunicazioni | sì | sì | sì | sì (solo Messaggi e Modelli) |
| Anagrafica | sì | no | no | no |
| Feedback | sì | sì | no | no |
| Utenti | sì | no | no | no |
| Guida, Privacy, Il mio account | sì | sì | sì | sì |

## 3. Pagine (mappa pagina → aree per il middleware) e prima pagina

| Pagina | Aree | Note |
|---|---|---|
| `/admin` | G F V | filtrata, §10 |
| `/admin/sessioni` | G F V | «Nuova sessione» solo G |
| `/admin/sessioni/nuova` | G | |
| `/admin/sessioni/:id` | G F V | schede §4 |
| `/admin/programma`, `/admin/programma/:year` | G | |
| `/admin/alloggi` | G | |
| `/admin/famiglie`, `/:id`, `/liberatoria`, `/modulo` | G F | |
| `/admin/staff`, `/admin/staff/:userId` | G T | T vede la vista formazione |
| `/admin/staff/modulo` | G | |
| `/admin/v-team`, `/admin/v-team/:userId` | G V T | T vede la vista formazione |
| `/admin/v-team/modulo` | G V | |
| `/admin/moduli` | G F V | solo i moduli dell'area |
| `/admin/moduli/:key` | per chiave, §11 | |
| `/admin/formazione` | G T | |
| `/admin/risorse`, `/admin/risorse/:id` (e i vecchi `/admin/documenti`) | G F V | una risorsa di un'altra area risulta «non trovata» |
| `/admin/comunicazioni`, `/nuova` | G F V T | §9 |
| `/admin/comunicazioni/:id` | secondo l'area del messaggio | |
| `/admin/comunicazioni/automatiche/:key` | G F V | modifica secondo §9.4 |
| `/admin/anagrafica` | G | |
| `/admin/feedback` | G F | la vista Staff solo G |
| `/admin/utenti` | G | |

- **Prima pagina** (`ROLE_HOME.admin` diventa una funzione delle aree): `/admin` per chi ha G, F o V; `/admin/formazione` per chi ha solo T.
- **Pagina fuori area:** il middleware rimanda alla prima pagina, come fa oggi per i ruoli.
- **Persona di un'altra area:** 404 «Persona non trovata». Per V questo sostituisce il rimando automatico di oggi da `/admin/v-team/:id` a `/admin/staff/:id`.

## 4. Schede della sessione

| Scheda | G | F | V | T |
|---|---|---|---|---|
| Panoramica | tutto | dettagli e numeri; «Modifica» con soli tre campi: posti per le famiglie, rispondere entro, note interne; passaggi a Inviti aperti, Confermata e Conclusa; «Prossimo passo»; nel menu ⋯ «Scarica le famiglie (CSV)» | dettagli e numeri in lettura; niente Modifica, passaggi di stato, Prossimo passo o menu ⋯ | no |
| Famiglie | sì | sì, tutte le azioni (aggiungi, chiama la riserva, riordina, risposta per telefono, reinvia, togli, WhatsApp, scrivi) | no | no |
| Alloggi | sì | assegna le famiglie; «Mostra l'alloggio alle famiglie» (#87); PDF e CSV dello schema; staff e v-team per nome, in lettura | assegna il v-team; famiglie e staff per nome, in lettura; niente PDF né CSV | no |
| Gruppi | sì | sposta le famiglie, «Dividi le famiglie senza gruppo», PDF e CSV; chi guida in lettura | no | no |
| Mensa | sì | sì, intera | no | no |
| Staff (coordinatore compreso) | sì | no | no | no |
| V-team | sì | no | sì | no |
| Programma | sì | lettura e «PDF per le famiglie» | lettura e PDF | no |
| Risorse | sì | risorse dell'area Famiglie; «Aggiungi una risorsa»; «Assegna» alle famiglie della sessione | risorse dell'area V-team; «Assegna» al v-team della sessione | no |
| Comunicazioni | sì | messaggi dell'area Famiglie ed email alle famiglie; «Scrivi alle famiglie» | messaggi dell'area V-team ed email al v-team; «Scrivi al v-team» | no |

- Le schede di un'altra area non compaiono. Un `?tab=` di un'altra area apre la Panoramica.
- Restano solo di G: annullare, duplicare ed eliminare la sessione; cambiare titolo, date, luogo, descrizione, persone di staff necessarie e contratto; «Crea una copia per questa sessione» del programma.

## 5. Azioni fuori dalla sessione

**Famiglie (`/admin/famiglie`), G F:**
- cerca e filtri, «Tipologia» compreso (con audit);
- «Esporta»;
- «Modifica il testo della liberatoria».

«Invita una famiglia» (nello stato vuoto, porta a Utenti): solo G.

**Pagina di una famiglia, G F, tutto:** modifica dei dati, cambio del referente (#88), «Aggiungi a una sessione», Dati sulla salute (audit), documenti personali (i sanitari con audit), Firme, Note interne, Scrivi, WhatsApp.

**Elenco Staff:** G tutto; T vista formazione.

**Elenco V-team:** G e V tutto; T vista formazione. Comprende:
- le schede «Da valutare», «Approvato», «Tutti»;
- i filtri;
- l'approvazione in blocco;
- «Modulo della scheda»;
- «Ruoli e valutazione»: V crea, rinomina ed elimina i ruoli del v-team. I tag sono comuni alle due squadre, quindi li crea, rinomina ed elimina solo G; V li assegna alle persone.

**Pagina di una persona:**

| Azione | persona dello staff | persona del v-team |
|---|---|---|
| Approva, Non selezionare, Approva comunque, Comunica l'esito, Disattiva, Riattiva | G | G V |
| Ruoli, Tag, Note interne | G | G V |
| Riapri la disponibilità | G | G V |
| Sezione riservata sulla salute | G | G |
| Sposta nell'altra squadra | G | G |
| Firme: leggi e sollecita | G | G V |
| Firme: annulla | area della risorsa | area della risorsa |
| Scrivi, WhatsApp | G T | G V T |

**Formazione (`/admin/formazione`), G T:**
- aggiungi, modifica (con la data, #86), elimina;
- interessati, con il link alla persona (T arriva alla vista formazione);
- **nuovo** «Scrivi agli interessati»: apre il compositore con `?userIds=` degli interessati che hanno l'account attivo (il compositore accetta fino a 200 id).

**Altre pagine:**
- Feedback: G e F leggono Voti e Commenti; la vista Staff (`?vista=staff`) solo G.
- Programma, Alloggi (schema e foto #87), Anagrafica, Utenti: solo G.
- Il mio account: tutti; mostra «Le tue aree» in sola lettura, con la nota che le cambia il Generale.

## 6. API

### 6.1 Per cartella (`server/api/admin/**`)

| Handler | Aree | Filtro o vincolo |
|---|---|---|
| `dashboard.get` | G F V | blocchi per area (§10); T 403 |
| `sessions/index.get` | G F V | |
| `sessions/index.post`, `[id]/duplicate.post`, `[id]/index.delete`, `contract-options.get` | G | |
| `sessions/[id]/index.get` | G F V | `moves`: per F solo verso `inviting`, `confirmed`, `completed`; per V nessuno |
| `sessions/[id]/index.patch` | G F | F cambia solo `familySlots`, `responseDeadline`, `notes`; un altro campo diverso dal valore salvato dà 403 e non si salva niente |
| `sessions/[id]/status.post` | G F | F non può mai andare a `cancelled` (403) |
| `sessions/[id]/export.get`, `candidates.get`, `families.get`, `families.post`, `families/[participationId]/*` (answer, cancel, resend), `call-reserve.post`, `reserves.put`; `sessions/by-family/[familyId].get` | G F | |
| `sessions/[id]/canteen.get`, `canteen/export.get`, `canteen/pdf.get` | G F | audit come oggi |
| `sessions/[id]/groups.get`, `groups/[participationId].put`, `groups/distribute.post`, `groups/export.get`, `groups/pdf.get` | G F | |
| `sessions/[id]/groups/leader.put` | G | chi guida è dello staff |
| `sessions/[id]/lodgings.get` | G F V | per V, `families` con solo `id`, `familyName`, `lodgingId` |
| `sessions/[id]/lodgings/[participationId].put`, `lodgings/export.get`, `lodgings/pdf.get`, `lodgings/shared.put` (#87) | G F | |
| `sessions/[id]/lodgings/staff/[convocationId].put` | secondo la squadra della convocazione | staff: G; v-team: G V |
| `sessions/[id]/programme.get`, `programme/pdf.get` | G F V | |
| `sessions/[id]/programme.post`, `.put`, `.delete` | G | |
| `families/**` (compresi `[id]/health.get` e `[id]/members/[memberId]/referent.put` di #88) | G F | audit come oggi |
| `release-text/**` | G F | |
| `feedback/index.get`, `feedback/[year].get` | G F | per F, `[year]` senza la parte staff |
| `forms/index.get` | G F V | solo le chiavi dell'area |
| `forms/[key].get`, `forms/[key].put` | secondo la chiave, §11 | |
| `staff/index.get` | G V T | V: solo `team=volunteer` (senza `team` vale volunteer); T: le due squadre, solo `approved` e `inactive`, solo i campi del §7, filtro nella query |
| `staff/labels.get` | G V | per V: ruoli del v-team e tutti i tag |
| `staff/approve.post` | secondo la squadra | tutte le persone della richiesta nell'area, altrimenti 403 e nessuna approvata |
| `staff/roles/index.post`, `roles/[id].put`, `roles/[id].delete` | secondo la squadra del ruolo | |
| `staff/tags/**` | G | |
| `staff/[userId]/index.get` | secondo la squadra; T | per T il DTO ridotto del §7 se la persona è nell'area staff, altrimenti 404 |
| `staff/[userId]/health.get` | G | |
| `staff/[userId]/notes.put`, `tags.put`, `roles.put`, `status.post`, `outcome.post`, `availability-reopen.post` | secondo la squadra | |
| `staff/[userId]/team.put` | G | |
| `convocations/index.get` | G V | per V solo le convocazioni del v-team e le persone del v-team da aggiungere |
| `convocations/index.post`, `send.post` | secondo la squadra | tutte nell'area, altrimenti 403 e nulla fatto |
| `convocations/[id]/cancel.post`, `[id]/index.patch` | secondo la squadra | |
| `training/**` | G T | |
| `documents/index.get` | G F V | per area della risorsa (R4), anche con `?sessionId=` |
| `documents/index.post`, `link.post` | G F V | visibilità ammesse (§11); area scritta come in R4 |
| `documents/options.get` | G F V | solo le persone dell'area e i documenti in uso dell'area |
| `documents/[id].get`, `[id].patch`, `[id]/archive.post`, `[id]/file.post`, `[id]/remind.post`, `[id]/views.get` | area della risorsa | 404 fuori area; cambiare l'area solo G |
| `documents/[id]/assign.post` | area della risorsa | bersagli ammessi (§11) |
| `documents/[id]/staff-resource.put` | area della risorsa | visibilità ammesse (§11) |
| `signatures/index.get?userId=` | area della persona | T 403 |
| `signatures/[id]/remind.post` | area della risorsa o della persona | |
| `signatures/[id]/cancel.post` | area della risorsa | |
| `communications/index.get` | G F V T | per `area` del messaggio (R5), bozze comprese |
| `communications/[id].get`, `[id].delete` | area del messaggio | 404 fuori area |
| `communications/[id].put`, `[id]/send.post`, `index.post`, `drafts.post`, `audience.post`, `preview.post` | G F V T | destinatari ammessi (§9.1); area riscritta come in R5 |
| `communications/options.get` | G F V T | per T nessuna sessione (il compositore deve funzionare lo stesso) |
| `message-templates/**` | G F V T | comuni |
| `automatic-emails/index.get`, `[key].get`, `[key]/preview.post` | G F V | |
| `automatic-emails/[key].put`, `[key].delete`, `[key]/active.put`, `[key]/test.post` | secondo la chiave | catalogo `sessions` e `families`: G F; `staff`, `documents`, `access`: G |
| `automatic-emails/[key]/send.post` | G F | |
| `email-log/index.get`, `[id].get`, `queue.get` | G F V | per area dell'email (R6) |
| `email-log/quota.get` | G F V T | sono solo i numeri del giorno |
| `lodgings/index.get` | G F V | |
| `lodgings/index.post`, `[id].put`, `[id].delete`, `[id]/photos/**` (#87) | G | |
| `programmes/index.get`, `[year].get` | G F V | |
| `programmes/index.post`, `[year].put` | G | |
| `contacts/**`, `contact-groups/**` | G | |
| `users/index.get` | G; F V T solo con `ids=` | per F, V e T solo gli account della loro area (famiglie; v-team; staff e v-team nell'area staff); gli altri id spariscono dalla risposta |
| `users/index.post`, `[id]/make-admin.post` | G | per il ruolo admin le aree sono obbligatorie |
| `users/[id]/invite.post`, `password-reset.post`, `enable.post` | G | |
| `users/[id]/disable.post` | G | mai l'ultimo Generale attivo (409) |
| `users/[id]/areas.put` (nuovo) | G | almeno un'area; mai senza un Generale attivo (409); audit `user.admin_areas` |

### 6.2 Endpoint condivisi e file

Endpoint:
- `/api/documents/:id/open`: area della risorsa.
- `/api/signatures/:id/copy`: area della risorsa o della persona.
- `/api/dev/*`: invariato (solo sviluppo).
- `/api/files/:id`: per tipo di file, come nella tabella sotto.

| File | G | F | V | T |
|---|---|---|---|---|
| PDF di una risorsa | sì | area `family` | area `volunteer` | no |
| Copia firmata | sì | risorsa o persona di Famiglie | risorsa o persona del V-team | no |
| Documento personale di una famiglia o di un componente | sì | sì (sanitari con audit, come oggi) | no | no |
| Documento personale di una persona del v-team | sì | no | sì, tranne il certificato medico | documento d'identità, attestato, altro (solo se la persona è nell'area staff) |
| Documento personale di una persona dello staff | sì | no | no | come sopra |
| CV | sì | no | solo del v-team | no |
| Foto degli alloggi (#87) | sì | sì | sì | no |
| File caricato da te | sì | sì | sì | sì |

### 6.3 Handler che filtrano i dati

`dashboard.get`, `sessions/[id]/index.get`, `sessions/[id]/index.patch`, `sessions/[id]/status.post`, `sessions/[id]/lodgings.get`, `feedback/[year].get`, `forms/index.get`, `staff/index.get`, `staff/labels.get`, `staff/[userId]/index.get`, `convocations/index.get`, `documents/index.get`, `documents/options.get`, `communications/index.get`, `communications/options.get`, `email-log/index.get`, `email-log/queue.get`, `users/index.get`, più i tre endpoint condivisi.

Il filtro va nella query, non applicato dopo: così conteggi, pagine e badge restano giusti.

### 6.4 PR in arrivo

- **PR 7** (filtro per risposta della scheda): segue `staff/index.get`. Per T non offre mai le domande della sezione salute né la formula contrattuale.
- **PR 9** (esportazioni) segue il suo elenco:
  - famiglie: G F;
  - staff: G, più T con le colonne della vista formazione;
  - v-team: G V, più T con le stesse colonne.
- **PR 10** (Risorse): segue `documents`.
- **PR 11** (elimina l'account): solo G, dovunque sia il pulsante, con la regola dell'ultimo Generale.

## 7. Campi nascosti

**Formazione, elenchi Staff e V-team:**
- Righe: solo `approved` e `inactive`, delle due squadre.
- Campi: `userId`, nome, cognome, email, telefono (con WhatsApp), squadra, stato (Attiva o Inattiva).
- Mai: `roles`, `tags`, `city`, `birthDate`, `appliedAt`, `availableSessions`, `available`.
- Nell'interfaccia spariscono: le schede «Da valutare» e «Tutti», i filtri per ruolo, età e disponibilità, «Modulo della scheda», «Ruoli e valutazione», «Approva».
- Restano: «Cerca» e, con la PR 7, «Risposta della scheda».

**Formazione, pagina di una persona** (DTO ridotto):
- Sì:
  - nome, email, telefono, squadra, stato;
  - la scheda personale senza la sezione salute, senza `contractType` e senza `move`;
  - i documenti personali `id_document`, `certification`, `other`;
  - le formazioni a cui è interessata;
  - Scrivi e WhatsApp.
- Mai:
  - `tags`, `reviewNotes`, `reviewedAt`, `reviewedByName`, `appliedAt`, `cv`, `outcome`, `roles`, `healthConsentAt`;
  - disponibilità, convocazioni, `documentsMissing`;
  - i documenti `cv`, `medical_certificate`, `health_card`;
  - le Firme e il menu ⋯.

**V-team, pagina di una persona del v-team:** come per il Generale, tranne:
- la sezione riservata sulla salute;
- i documenti `medical_certificate` (assenti dall'elenco, il file risponde 404);
- «Sposta nello staff».

**V-team nella sessione:**
- Alloggi: le famiglie compaiono solo con `familyName` (niente persone, esigenze, referente, telefono).
- Panoramica: in sola lettura.

**Famiglie nella sessione:**
- Gruppi: chi guida in sola lettura.
- Panoramica: Modifica con tre campi.

**Famiglie, Feedback:** niente parte e vista Staff.

**Famiglie e V-team:**
- Compositore: i «Contatti dell'anagrafica» si riducono a «Tutti i contatti di tipo Famiglia» o «di tipo V-team». Niente gruppi né scelta uno per uno.
- Risorse: solo le scelte dell'area (§11).
- Automatiche: le email di altre aree in sola lettura (niente salvataggio, interruttore, prova o invio a mano).

**Tutti tranne G:** «Nuova sessione», «Duplica», «Elimina la sessione», «Annulla la sessione», «Crea una copia per questa sessione», «Invita una famiglia», Utenti, Anagrafica, Programma, Alloggi (schema del campo).

## 8. Casi di confine

1. **La sessione è di tre aree.** Panoramica, Alloggi, Programma, Risorse e Comunicazioni le condividono; ognuna vede le sue parti e agisce solo su quelle (§4).
2. **Stati della sessione.** F apre gli inviti, conferma e conclude: sono passaggi che scrivono solo alle famiglie. Annullare resta di G, perché annulla anche le convocazioni di staff e v-team.
3. **Campi della sessione riservati a G.** Date, luogo, persone di staff necessarie, contratto, titolo e descrizione. Le date fanno decadere le conferme di disponibilità dello staff; la descrizione la leggono anche staff e v-team nella convocazione.
4. **Alloggi.** Un alloggio è di una famiglia oppure di staff e v-team, mai di entrambi. Ognuno vede chi occupa cosa, per nome, e agisce solo sui suoi. PDF e CSV dello schema contengono i telefoni dei referenti: solo G e F.
5. **Gruppi.** F divide le famiglie; chi guida è dello staff, quindi lo sceglie G e F lo vede soltanto.
6. **Mensa.** G e F la vedono intera. Quindi F legge anche allergie e diete di staff e v-team, per nome (da confermare con William). V non la vede.
7. **Cambio di squadra** (solo G). La persona passa subito all'altra area con tutto: pagina, firme, scheda in vigore e schede archiviate. Se va nello staff, V non la vede più.
8. **Contratto della sessione.** È una risorsa di G. V vede lo stato di firma dei suoi (scheda V-team e Firme della persona) e può sollecitare; non annulla e non cambia il contratto.
9. **Firme.** Leggere e sollecitare seguono la persona o la risorsa; annullare segue solo la risorsa.
10. **File.** Senza l'area in `/api/files/:id`, chiunque abbia il ruolo admin scaricherebbe tutto, certificati medici compresi: tabella §6.2.
11. **Compositore.**
    - Carica i nomi delle persone scelte con `users?ids=`, che per F, V e T risponde solo con persone della loro area.
    - Per T non c'è «Scrivi un messaggio» da zero: scrive da una persona o da «Scrivi agli interessati».
12. **Messaggi del Generale.** Prendono l'area dei destinatari (R5): F e V vedono cosa è arrivato alle loro persone anche quando ha scritto G. Nel registro lo vedono comunque (R6).
13. **Chi firma senza account** (PR in corso). È delle Famiglie. La sua email non ha `toUserId`, quindi deve portare la famiglia o la richiesta di firma.
14. **Più aree.** Vale l'unione. Nelle schede condivise (Alloggi) si agisce su entrambe le liste. Il messaggio prende l'area secondo R5.
15. **Ultimo Generale.** Deve sempre restare un admin attivo con Generale: togliergli l'area, disattivarlo o eliminarlo dà 409.
16. **Aree cambiate a pagina aperta.** La chiamata successiva risponde 403 e non si salva niente a metà. Il menu si aggiorna al caricamento successivo (R10).
17. **Link vecchi ed email.** Una pagina di un'altra area porta alla prima pagina. Una persona, risorsa o messaggio di un'altra area è «non trovato».
18. **Cruscotto e guida.** Ogni voce porta a una pagina dell'area. La guida descrive il menu dell'area (`guidePages(navFor(...))`).
19. **Admin senza aree.** Il vincolo lo impedisce. Se capitasse: 403 ovunque e una pagina che dice di chiedere al Generale.

## 9. Comunicazioni

### 9.1 A chi scrive ciascuna area

| Destinatari | G | F | V | T |
|---|---|---|---|---|
| Contatti dell'anagrafica: gruppi o contatti scelti uno per uno | sì | no | no | no |
| Contatti dell'anagrafica per tipo | tutti i tipi | solo Famiglia | solo V-team | no |
| Famiglie di una sessione | sì | sì | no | no |
| Staff di una sessione (squadra staff, o entrambe) | sì | no | no | no |
| V-team di una sessione | sì | no | sì | no |
| Persone scelte (`users`, da «Scrivi» o `?userIds=`) | tutte | account famiglia | account del v-team | account di staff e v-team nell'area staff |

### 9.2 Messaggi e bozze

- «Messaggi» e la scheda Comunicazioni della sessione mostrano i messaggi della propria area (R5), bozze comprese. G li vede tutti.
- Aprire, modificare, inviare ed eliminare: solo i messaggi della propria area.

### 9.3 Modelli

Comuni a tutte le aree che scrivono (G, F, V, T): usarli, aggiungerli, modificarli ed eliminarli (con conferma). Sono testi di partenza e non mandano niente.

### 9.4 Email automatiche

| Email (catalogo) | Leggere e anteprima | Testi, accesa/spenta, «Invia una prova a me» | «Invia a mano» |
|---|---|---|---|
| Sessioni (`session.*`) e Famiglie (`family.age_notice`) | G F V | G F | G F |
| Staff (`staff.*`, comuni alle due squadre), Risorse e firme, Accesso | G F V | G | no |

T non vede le email automatiche.

### 9.5 Coda e quota

- I numeri del giorno (inviate, limite, partenze previste) li vedono tutti.
- L'elenco della coda è filtrato con R6; G lo vede intero.

### 9.6 Registro

- G vede tutto.
- F e V vedono le email della loro area (R6) e quelle arrivate al proprio indirizzo; un'email fuori area dà 404.
- T non ha il registro: vede la consegna dei suoi messaggi nella pagina del messaggio.

## 10. Cruscotto

| Blocco | G | F | V |
|---|---|---|---|
| Prossima sessione e quelle dopo | Famiglie e Staff, come oggi | Famiglie | V-team: accettate, in attesa, da inviare. Servono conteggi nuovi: oggi `StaffCounts` conta solo lo staff rispetto a `staffNeeded`, tranne le bozze |
| Candidature staff da valutare | sì | no | no |
| Candidature v-team da valutare | sì | no | sì |
| Dati della famiglia da confermare | sì | sì | no |
| Firme e letture in attesa | tutte | risorse dell'area `family` | risorse dell'area `volunteer` |
| Email non recapitate (30 giorni), Email in coda | tutte | destinatari `family` | destinatari `volunteer` |
| Da fare: sessione finita, riserva da chiamare, famiglie senza risposta oltre il termine | sì | sì | no |
| Da fare: convocazioni dello staff da inviare, persone dello staff da trovare | sì | no | no |
| Da fare: convocazioni del v-team da inviare | sì | no | sì |
| Da fare: firme o letture oltre la scadenza | tutte | risorse `family` | risorse `volunteer` |
| Da fare: «chiede di cambiare la disponibilità» | tutte | no | solo del v-team |
| Da fare: inviti scaduti | sì | no | no |

- Chi ha solo T non ha il cruscotto: la sua prima pagina è Formazione.
- Chi ha T insieme a un'altra area vede i blocchi dell'altra.

## 11. Anagrafica, moduli, risorse, documenti generati, convocazioni

**Anagrafica.** Pagina e API solo G: gruppi, importazioni, tipi, eliminazioni e disiscrizioni toccano tutti. F e V scrivono a tutti i contatti del loro tipo dal compositore. T non ha accesso.

**Moduli.**

| Modulo (chiave) | G | F | V | T |
|---|---|---|---|---|
| Dati della famiglia (`family`), tre schede dei componenti (`adults`, `youngWithCondition`, `youngWithoutCondition`), questionario di fine sessione (`feedback`) | sì | sì | no | no |
| Scheda dello staff (`staff`) | sì | no | no | no |
| Scheda del v-team (`volunteer`) | sì | no | sì | no |

**Risorse.**

| | G | F | V |
|---|---|---|---|
| Elenco | tutte | area `family` (risorse e liberatorie) | area `volunteer` (risorse e schede del v-team) |
| Visibilità ammesse (creazione e «Chi la vede») | tutte | Famiglie; Solo a chi la assegno | V-team; Solo a chi la assegno |
| Bersagli di «Assegna» | tutti | famiglie scelte; tutte le famiglie; famiglie di una sessione | persone del v-team scelte; tutto il v-team approvato; v-team di una sessione |
| Contratto della sessione (`contract-options`) | sì | no | no |
| Testo delle liberatorie e «Chiedi la firma sul nuovo testo» | sì | sì | no |

- Per «v-team di una sessione» serve il filtro per squadra sul bersaglio `session_staff`, che oggi non c'è.
- T non ha le Risorse.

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
| Esporta famiglie (oggi CSV; con la PR 9 Excel e PDF) | sì | sì | no | no |
| Esporta staff (PR 9) | sì | no | no | colonne della vista formazione |
| Esporta v-team (PR 9) | sì | no | sì | colonne della vista formazione |
| CSV dell'anagrafica | sì | no | no | no |
| Copie firmate | area della risorsa o della persona (§6.2) | | | |

**Convocazioni di staff e v-team.**
- **Scheda Staff della sessione, coordinatore compreso:** solo G.
- **Scheda V-team:** G e V. V:
  - aggiunge solo persone del v-team approvate («Aggiungi persone» mostra solo loro);
  - dà o toglie «V-team tecnico»;
  - invia con il proprio messaggio e ritira le convocazioni;
  - assegna gli alloggi;
  - usa «Scrivi ai convocati» solo per il v-team;
  - vede lo stato del contratto ma non lo cambia.
- **Selezione e «Invia la convocazione» su entrambe le liste:** solo G.
- **Testo dell'email `staff.convocation`** (comune alle due squadre): G. Il messaggio di un singolo invio è di chi invia.
- **Annullare la sessione,** che annulla tutte le convocazioni: G.
- **Disponibilità, approvazione, disattivazione:** secondo la squadra.

## 12. Come si assegnano le aree

**Dove.**
- In `/admin/utenti`, solo G. Ogni riga admin mostra le sue aree.
- Dal menu della riga si apre «Cambia le aree». La schermata va a vitantonio, con questi obiettivi:
  - le quattro aree con una frase ciascuna:
    - Generale: «Tutto il gestionale, compresi staff, utenti e anagrafica»;
    - Famiglie: «Famiglie con i loro dati, anche sanitari; sessioni dal lato delle famiglie; mensa, alloggi e gruppi delle famiglie; liberatorie»;
    - V-team: «Candidature e persone del v-team; convocazioni, alloggi, risorse e messaggi del v-team»;
    - Formazione: «Formazioni proposte e, di staff e v-team, contatti, schede senza salute e attestati»;
  - Generale comprende le altre;
  - almeno un'area;
  - dice cosa cambia per quella persona;
  - avvisa se stai togliendo Generale a te stesso;
  - funziona a 390px.

**Altri punti in cui si scelgono.**
- Invito di un admin: aree obbligatorie nello stesso modulo.
- «Sposta nell'amministrazione»: aree obbligatorie nella conferma, che diventa una schermata.

**Regole.**
- Almeno un'area per admin.
- Sempre almeno un admin attivo con Generale.
- Le modifiche valgono dalla richiesta successiva.
- Nessuna email.
- Audit: `user.admin_areas` con prima e dopo; `user.invite` e `user.role_change` registrano anche le aree.

**Admin di oggi.** Partono tutti con Generale: nulla cambia finché G non assegna aree diverse.

**Seed.** Un admin di prova per area (`admin-famiglie@`, `admin-vteam@`, `admin-formazione@` invictuscamp.local, con la password demo), per `page-check` e `check-pages`.

## 13. Cosa non fa

- Nessuna area per singola sessione o famiglia: chi ha Famiglie lavora su tutte.
- Nessun Generale in sola lettura.
- La squadra staff non ha un'area sua: resta del Generale.
- La Formazione non ha sessioni, risorse, anagrafica, cruscotto né invii a liste.
- I modelli dei messaggi non hanno area. Il registro email e l'audit non hanno una colonna area (quella del registro si calcola).
- Nessuna email quando cambiano le aree.
- Nessun obbligo di cambiare l'informativa privacy, perché chi legge i dati resta l'amministrazione. Una frase del tipo «ognuno vede solo la sua parte» è facoltativa.

## 14. Come sappiamo che funziona

- **Test sui file (R9):** nessun handler admin senza aree.
- **Test db per area:**
  - per ogni cartella, almeno un handler chiamato da ogni area con l'esito atteso (200, 403 o 404);
  - ogni filtro del §6.3 controllato su ciò che deve mancare: per T niente `tags`, `reviewNotes`, `cv`, sezione salute, `contractType`; per V sugli alloggi niente `people` e `needs`; per F sul feedback niente parte staff;
  - ogni riga della tabella file (§6.2);
  - visibilità e bersagli delle risorse; destinatari dei messaggi; `users?ids=`;
  - l'ultimo Generale;
  - il riempimento iniziale delle due colonne.
- **Pagine:** `check-pages` per ogni admin di prova, desktop e telefono: nessuna voce di menu risponde 403 o porta fuori area. `page-check` della sessione come F e come V.
- **In uso:** dopo la prima settimana chiediamo a Nicola quali azioni le sue persone hanno dovuto chiedere al Generale. Ognuna è un errore della matrice o una scelta da confermare.

## 15. Ordine del lavoro e testi da aggiornare

**PR 12 (dati e server)**, dalla parte più rischiosa alla rifinitura:
1. Aree sull'utente, migrazione, `requireAdmin(event, ...aree)`, sessione del client, test sui file (rosso finché la passata non è finita).
2. `/api/files/:id`, `/api/documents/:id/open`, `/api/signatures/:id/copy`.
3. Colonne `documents.area` e `communications.area`, con riempimento iniziale e test.
4. Passata sugli handler cartella per cartella, con i filtri del §6.3.
5. Utenti: `areas.put`, invito e «Sposta nell'amministrazione» con le aree, regola dell'ultimo Generale.

**PR 13 (interfaccia):**
1. `navFor` con le aree, mappa pagina → aree nel middleware, prima pagina.
2. Schede e azioni della sessione.
3. Viste ridotte: Formazione su Staff e V-team; Alloggi per V; Gruppi e Feedback per F; Panoramica della sessione per F e V.
4. Cruscotto per area, con i conteggi del v-team.
5. Utenti: schermata delle aree; `/account` con «Le tue aree».
6. Guida e FAQ per area (anche la risposta su chi vede i dati sanitari); seed con gli admin di prova; `check-pages` per area.

**Testi da aggiornare:**
- `docs/spec.md`: §1 ruoli, §2 pagine, §5 privacy, e una nuova §3.18 «Aree dell'amministrazione» con questa matrice in breve.
- `CLAUDE.md`: regole Access e Health data.
- `PRODUCT.md`, sezione Users: una riga che dica che l'amministrazione lavora per aree e che i dati sanitari restano a Famiglie e Generale.
- `shared/content/guide.ts`.

## Rischi e domande
- Chi prende quale area è ancora aperto (domanda 1 del piano). Finché non lo sappiamo restano tutti Generale, quindi il rilascio non cambia niente per nessuno: serve l'elenco (Nicola, Paola, …) per assegnare le aree lo stesso giorno.
- La Mensa all'area Famiglie mostra anche allergie e diete di staff e v-team, con nome e cognome, perché servono al PDF del fornitore. Va bene così, o la Mensa resta solo al Generale?
- Conseguenza di «dati sanitari solo a Famiglie e Generale»: l'area V-team non vede la salute dei suoi volontari, cioè né la sezione riservata né i certificati medici né la Mensa. Confermi?
- Formazione: propongo di mostrarle la scheda (senza la sezione salute e senza la formula contrattuale), il documento d'identità e gli attestati. Così vede anche codice fiscale e residenza, utili per iscrivere ai corsi. Se è troppo, si riduce a contatti e attestati.
- Chi scrive le domande sugli attestati (es. HACCP) nei moduli di staff e v-team? Proposta: il Generale nel modulo dello staff, il V-team in quello del v-team. La Formazione non modifica i moduli.
- L'Anagrafica resta solo al Generale. Famiglie e V-team possono scrivere a tutti i contatti del loro tipo, ma non aggiungono né importano contatti (per esempio le famiglie conosciute agli eventi). Va bene?
- Restano solo al Generale: creare, annullare o spostare di date una sessione, scegliere chi guida i gruppi (è dello staff), il programma, lo schema e le foto degli alloggi (#87). Se le foto le cura chi segue le famiglie, quella parte va aperta all'area Famiglie.
- Oltre a `users.admin_areas` propongo due colonne nuove con migrazione: `documents.area` e `communications.area`. Senza, una risorsa «Solo a chi la assegno» o un messaggio della Formazione non hanno un'area di riferimento. È il costo in più della PR 12.
- Le email a chi firma senza account (PR in corso) non hanno `toUserId`. Devono portare un riferimento alla famiglia o alla richiesta di firma, altrimenti nel registro le vede solo il Generale. Va deciso in quella PR.
- Rischio: con le aree, `/api/files/:id` diventa il punto più facile da dimenticare (oggi a un admin basta il ruolo per scaricare qualsiasi file, certificati medici compresi). Va chiuso per primo. Inoltre ogni PR, aperta o futura, che aggiunge handler admin (#87, #88, esportazioni, eliminazione account) va ripassata: per questo le PR 12-13 restano ultime.
- Cosa mi farebbe cambiare idea: se l'amministrazione è fatta di 2-3 persone che fanno tutto, Famiglie e V-team aggiungono attrito senza molto guadagno. Il rischio vero sui dati è la Formazione, e in quel caso basterebbe quell'area da sola, a una frazione del costo.
- La Formazione non scrive a liste, solo a una persona o agli interessati di una formazione. Per annunciare un corso a tutti scrive il Generale, oppure le diamo i contatti di tipo Staff e V-team dell'anagrafica.
## Decisioni di William (07/12/2026)

- **Ampiezza:** quattro aree complete (Generale, Famiglie, V-team, Formazione), in due PR: 12 server, 13 interfaccia.
- **Dati sanitari:** delle famiglie e Mensa (anche con allergie e diete di staff e v-team) a Famiglie e Generale; quelli
  di staff e v-team solo al Generale. L'area V-team non vede la salute dei suoi volontari.
- **Formazione:** scheda ridotta: senza salute e senza formula contrattuale, più documento d'identità e attestati
  (codice fiscale e residenza servono per iscrivere ai corsi). Mai note, valutazioni, tag, candidature.
- **Squadra staff:** solo al Generale.
- **Il resto come proposto:** anagrafica al Generale; domande sugli attestati nei moduli: Generale (staff) e V-team
  (v-team); foto degli alloggi al Generale.
- **Ancora aperto:** chi prende quale area (Nicola, Paola, …), da chiedere a Nicola; serve solo al rilascio.
