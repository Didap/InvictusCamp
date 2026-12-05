# Piano: i 19 «task finali» di Nicola

Fonte: `~/Downloads/task finali.docx` (04/12/2026), sezione «CORREZIONI», punti 1-19. Il resto del documento
(scheda personale staff, richieste del 16/11, calendario, «DA INTEGRARE») è materiale delle richieste precedenti:
fuori da questo piano.

Una PR per volta per ogni filone di lavoro. Ogni PR chiude solo quando è in produzione; poi si spunta qui sotto in
«Avanzamento» e si aggiorna la memoria.

**Esecuzione del 04/12/2026.** William: «abbiamo circa 8 ore di tempo per svolgerli tutti», «usa [i token] che hai».
Si lavora in parallelo: la sessione principale fa le PR 1, 3, 4 e poi 12-13; subagenti Opus, ognuno nel suo worktree e
col suo database, fanno le PR 2, 5, 6, 8 e poi 7, 9, 10, 11. Le migrazioni nate in parallelo si rinumerano quando si
unisce. Finché una domanda aperta non ha risposta vale la proposta scritta qui.

## Come si lavora, PR per PR

1. Worktree da main: `git worktree add ../InvictusCampDashboard-<nome> -b <branch> origin/main`, `cp` del `.env`,
   `pnpm install --frozen-lockfile --prefer-offline`. La cartella principale non si tocca (altre sessioni).
2. Database propri: `invictuscamp_<nome>` per il dev (porta diversa da 3080, `NUXT_DATABASE_URL`), `invictuscamp_<nome>_test`
   per i test. Mai `db:seed --fresh` senza controllare il database.
3. Test nel progetto `db` per ogni regola nuova del dominio; `scripts/page-check.mjs` sulle pagine toccate, desktop e `--mobile`.
4. Tabella nuova = RLS attiva nella migrazione stessa (come `document_views`), così in produzione non c'è niente da rilanciare.
5. CI locale verde (`node scripts/ci-local.mjs` con `TEST_DATABASE_URL` sul proprio `_test`), poi `/code-review` sulla PR, poi
   `/simplify`, correzioni nella PR, CI di nuovo verde. Merge solo su richiesta di William, poi deploy su Coolify e verifica.
6. Testi: italiano con «tu», niente trattini lunghi, niente «l'amministrazione» (Nicola, docx del 17/11).

## I 19 punti letti sul codice

| # | Richiesta di Nicola | Oggi nel gestionale | Cosa facciamo | PR |
|---|---|---|---|---|
| 1 | Disclaimer «Gestionale Fondazione Vanni Longo ETS - Progetto Invictus Camp, Via Umberto I 55, 74020 Maruggio (TA), 90218300730, segreteria@» in home, documenti, email | Login: «Invictus Camp · Maruggio (TA), Puglia» (`app/layouts/auth.vue:14`); email: «Invictus Camp, Maruggio (TA)» (`server/emails/layout.ts:126,149`); PDF: «Documento generato automaticamente…» | Una costante `FOUNDATION` in `shared/content/foundation.ts` usata da login, piè delle email (HTML e testo) e piè di tutti i PDF | 1 (login, email), 3 (PDF) |
| 2 | Manca il banner dei cookie | Solo cookie tecnici (sessione sigillata); `/privacy#cookie` lo dice già | Nessun banner: con i soli cookie tecnici non serve (linee guida del Garante del 10/06/2021). Link «Privacy e cookie» nel piè del login | 1 |
| 3 | Filtro staff/v-team per attestato (es. HACCP) sì/no | Filtri: cerca, ruolo, età, disponibilità (`app/pages/admin/staff/index.vue:229-238`); gli attestati non sono domande | Filtro «Risposta della scheda»: scegli una domanda del modulo (sì/no, scelta, file) e la risposta; vale per ogni attestato che aggiungete come domanda | 7 |
| 4 | Domanda con caricamento di un documento, condizionata («hai l'attestato? sì → carica») | Tipi di domanda: testo, scelta, sì/no, scala, numero, data, ora, info (`FORM_QUESTION_TYPES`); condizioni già esistenti | Tipo di domanda nuovo «File» nel motore dei moduli (famiglia, componenti, staff, v-team). Il file diventa un documento della persona (categoria scelta nella domanda), quindi si vede anche in Documenti | 6 |
| 5 | Quattro admin: generale, v-team, famiglie, formazione | Un solo ruolo `admin`; `requireAdmin` in 146 handler | Aree dell'amministrazione sull'utente admin; controllo nel server per area, menu e schede della sessione filtrati, dati sanitari solo all'area famiglie | 12, 13 |
| 6 | Posti famiglie della sessione: non 8, deciso da voi o 20 | Già modificabile in «Modifica la sessione», campo «Posti per le famiglie»; predefinito `DEFAULT_FAMILY_SLOTS = 8` | Predefinito 20; le sessioni 2027 in bozza con 8 posti passano a 20 (vedi domande) | 1 |
| 7 | Foto degli alloggi, così le famiglie non le chiedono | `lodgings` senza foto; la famiglia vede l'alloggio solo nello storico (`app/pages/famiglia/sessioni.vue:106`) | Foto (più di una) sull'alloggio; la famiglia vede alloggio assegnato, descrizione e foto nella sua prossima sessione | 8 |
| 8 | **Importante:** liberatorie sul format della Fondazione e con la grafica della scheda staff | PR #81 (2/3) pronta, non unita: aspetta la 3/3 (firma senza account per chi firma da sé) | Si porta la #81 sulla base PDF comune, si fa la 3/3, si uniscono insieme | 4 |
| 9 | Stesso layout per tutti i documenti: mensa, alloggi, programma da rivedere | Mensa, alloggi, programma, gruppi usano `sessionPdf` (`server/domain/pdf.ts:155`), testo semplice; solo la scheda staff ha la grafica | Base PDF comune estratta da `staff-sheet-pdf.ts` (intestazione, colori, piè con il disclaimer); i quattro PDF della sessione ci passano sopra | 3 |
| 10 | Testi della registrazione famiglie e della home famiglia | `registrati.vue:45` frase lunga; «Password» (`registrati.vue:78`, `invito.vue:75`, `candidati.vue:80`); «Referente» da solo in 4 punti; `famiglia/index.vue:110` | «Crea l'account della tua famiglia»; «Crea una password» dove la password è nuova; «Referente famiglia» ovunque; home: «Ecco cosa occorre ancora fare:» | 1 |
| 11 | Documenti famiglia: solo documenti d'identità | `famiglia/documenti.vue:37` «Certificati, diagnosi…»; categorie: tutte tranne il CV (`FAMILY_DOCUMENT_CATEGORIES`) | Solo «Documento d'identità» (carta d'identità o patente); testo della pagina e FAQ (`shared/content/guide.ts:164`) allineati. I documenti già caricati restano | 1 |
| 12 | Cancellare un account è confuso: resta visibile | Solo «Disattiva» / «Riattiva» (`/admin/utenti`, scheda staff); i disattivati restano negli elenchi | «Elimina l'account»: sparisce da elenchi, ricerche, destinatari; cancellazione vera dove non c'è nulla da conservare (vedi domande) | 11 |
| 13 | Scheda del componente: il referente non si cambia; il tipo di scheda non si cambia; «Compila» anche per chi crea l'account | Casella «Persona di riferimento» e scelta «Di chi è questa scheda?» sempre modificabili (`MemberFormScreen.vue:216,246`); il titolare ha «Modifica» perché la sua scheda nasce compilata (`membri.vue:179`) | Casella del referente tolta alla famiglia (il referente è il titolare; lo cambia solo l'admin); tipo scelto solo quando si aggiunge la persona, poi non visibile; «Compila» finché la scheda ha domande senza risposta | 2 |
| 14 | Dopo il caricamento il riquadro sembra un errore | Anteprima vuota con l'icona del file (immagine nel docx) | Nome del file, peso e «File pronto» nel riquadro; dopo il salvataggio «Caricamento completato» | 2 |
| 15 | Esito della candidatura via email in automatico, sia sì sia no | Approva/rifiuta non manda email; l'esito parte da «Comunica l'esito» (`status.post.ts`, `outcome.post.ts`) | Approva e rifiuta mandano l'email di esito nello stesso passo (anche in blocco), con la conferma che dice quante email partono; «Comunica l'esito» resta per i casi vecchi | 5 |
| 16 | Formazione: data indicativa facoltativa | `training_options`: solo titolo e descrizione (`schema.ts:389`) | Campo «Data indicativa» facoltativo, visibile all'admin e a staff/v-team nella pagina Formazione | 5 |
| 17 | Esportare elenchi (soprattutto famiglie filtrate, es. Toscana) in Excel o PDF | Famiglie: «Esporta CSV» con i filtri (`server/api/admin/families/export.get.ts`); staff e v-team: niente | «Esporta» con due voci, Excel e PDF, in Famiglie, Staff e V-team, sempre sull'elenco filtrato; mai dati sanitari | 9 |
| 18 | La sezione Risorse è confusionaria | `/admin/risorse`: due schede, tre filtri, sei colonne (`app/pages/admin/risorse/index.vue`) | Prima lo screenshot con i dati veri; poi una vista per destinatari (Famiglie / Staff / V-team), meno colonne, il registro letture dietro il clic | 10 |
| 19 | Controllare che la mensa conti staff e v-team | `canteen.ts` conta famiglie con posto e staff/v-team con convocazione aperta (`activeStaff`), esclusi i disattivati | Test per ogni stato di convocazione e consenso; verifica su una sessione di produzione (sola lettura); correzione se manca qualcuno | 3 |

## Le sessioni, in ordine

Dimensioni: S = una sessione corta, M = una sessione piena, L = da spezzare.

### PR 1 · Intestazione della Fondazione e testi (punti 1, 2, 6, 10, 11) · S
- `FOUNDATION` e `FOUNDATION_LINES` in `shared/content/foundation.ts` (lo stesso file della #81); `privacy.ts` lo riusa.
- Piè del login (`app/layouts/auth.vue`) con il disclaimer e il link «Privacy e cookie».
- Piè delle email: HTML e testo (`server/emails/layout.ts`); aggiornare i test delle email che controllano il piè.
- `DEFAULT_FAMILY_SLOTS = 20`. Le sessioni di produzione: solo se William dice sì (domanda 3).
- Testi del punto 10 e del punto 11; `FAMILY_DOCUMENT_CATEGORIES` = solo `id_document`, con la scelta carta d'identità / patente.
- Nessuna migrazione.
- Risposta a Nicola sul punto 2 nella descrizione della PR.

### PR 2 · Scheda del componente e caricamento dei file (punti 13, 14) · S
- `MemberFormScreen.vue`: senza la casella del referente per la famiglia; la scelta del tipo solo alla creazione, poi
  nascosta; il server rifiuta il cambio di tipo e di referente che arriva da `/api/family/*` (test).
- Admin: il referente si cambia dalla pagina della famiglia (`/admin/famiglie/[id]`), se manca si aggiunge.
- «Compila» quando la scheda ha domande senza risposta, non solo quando è vuota (`membri.vue:179`, `isEmptyCard`).
- Riquadro del file (`app/components/ic/FileUpload.vue` o chi disegna quel riquadro): nome, peso, «File pronto»;
  messaggio «Caricamento completato» dopo l'invio, su tutti i caricamenti.

Ordine reale: la PR 4 va prima della PR 3. La #81 rende pubblici i pezzi di `staff-sheet-pdf.ts` e porta
`release-pdf.ts`, un documento che scorre su più pagine con l'aspetto della scheda: è la base giusta anche per mensa,
alloggi, programma e gruppi. Il piè con il disclaimer della Fondazione entra nei PDF con la PR 4 (scheda e liberatorie)
e con la PR 3 (documenti della sessione).

### PR 3 · Carta intestata dei PDF e mensa (punti 9, 1 nei documenti, 19) · M
- Da `server/domain/staff-sheet-pdf.ts` si estrae la base comune: pagina A4, font, colori, intestazione con il logo, piè
  con il disclaimer `FOUNDATION` e il numero di pagina. La scheda staff la usa senza cambiare aspetto.
- `sessionPdf` (mensa, alloggi, programma, gruppi) passa sulla base: titolo, sessione e date in testa, sezioni a schede.
- Mensa (punto 19): test in `tests/db/canteen.test.ts` per convocazioni in bozza, inviate, accettate, rifiutate, annullate;
  staff con e senza consenso ai dati utili (conta nel totale dei pasti anche senza dettagli?); coordinatori. Lettura di una
  sessione di produzione con `page-check` in sola lettura. Si corregge quello che manca.

### PR 4 · Liberatorie sul format della Fondazione (punto 8) · M
- La #81 (`liberatoria-per-persona`) si porta su main e sulla base della PR 3 (`release-pdf.ts` usa la base comune).
- 3/3: firma senza account per chi firma da sé (`signature_requests.userId` oggi obbligatorio): link con token e codice
  all'email della scheda; `releasePlan` prepara anche le liberatorie dei `self`.
- Unite insieme #81 e 3/3; in produzione le liberatorie per famiglia restano valide finché ognuno ha la sua.
- Prima di partire: le risposte della Fondazione alle domande del 02/12 (domanda 5).

### PR 5 · Esito automatico delle candidature e data della formazione (punti 15, 16) · S
- `changeStaffStatus` approva/rifiuta e restituisce l'email di esito (`staffOutcomeEmails`); `status.post.ts` la consegna
  dopo il commit; approvazione in blocco = una email a testa, detto nella conferma (`useConfirm`).
- Migrazione: `training_options.date` (data, facoltativa). Editor in `/admin/formazione`, data nella pagina Formazione di
  staff e v-team.

### PR 6 · Domanda con caricamento di un file (punto 4) · M
- `file` in `FORM_QUESTION_TYPES`; editor della domanda con la categoria del documento (attestato, documento d'identità, altro);
  risposta = id del documento caricato con `readUpload` + `saveFile`, mai pubblico, scaricabile solo da chi vede la scheda.
- Condizioni: «risposto / vuoto» valgono anche per il file.
- Il PDF della scheda staff mostra «File caricato: nome». Il file finisce anche in Documenti della persona.
- Probabile migrazione: collegamento documento → domanda (per sapere a quale risposta appartiene).

### PR 7 · Filtro per risposta della scheda (punto 3) · S
- In Staff e V-team: «Filtra per risposta», domanda del modulo + risposta (sì / no / opzione / file caricato o no);
  filtro nel server sul jsonb delle risposte, nell'URL come gli altri filtri.
- Dipende dalla PR 6 solo per il filtro «file caricato».

### PR 8 · Foto degli alloggi (punto 7) · M
- Tabella `lodging_photos` (file, ordine, didascalia) con RLS; caricamento e ordine nella scheda dell'alloggio.
- La famiglia vede nella sua sessione l'alloggio assegnato con descrizione, letti, accessibilità e foto (quando: domanda 4).

### PR 9 · Esportare gli elenchi (punto 17) · M
- Famiglie: il CSV di oggi diventa «Excel»; in più «PDF» con la base della PR 3. Stessi filtri dell'elenco, export registrato
  nell'audit come oggi.
- Staff e V-team: Excel e PDF con i filtri dell'elenco (nome, contatti, età, ruoli, città). Valutazione e note interne fuori.

### PR 10 · Risorse in ordine (punto 18) · M
- Prima: screenshot di `/admin/risorse` in produzione (`node --env-file=.env.prod scripts/page-check.mjs /admin/risorse --as <admin>`),
  lista di cosa confonde.
- Poi: vista per destinatari, colonne ridotte (risorsa, cosa chiede, avanzamento), filtri dietro un pulsante, liberatorie e
  schede nella loro pagina, registro letture solo nel dettaglio.

### PR 11 · Eliminare un account (punto 12) · M
- «Elimina l'account» al posto di «Disattiva» nei punti dove oggi c'è; gli account eliminati spariscono da elenchi, ricerche,
  destinatari e scelte; un filtro «Mostra gli eliminati» solo in `/admin/utenti`.
- Cancellazione vera per chi non ha niente da conservare (domanda 2); per gli altri i dati restano per i 5 anni
  dell'informativa.

### PR 12-13 · Aree dell'amministrazione (punto 5) · L, due PR
- 12: dati e controllo. `users.admin_areas` (generale / famiglie / v-team / formazione, più di una per persona); helper
  `requireAdmin(event, area)` e passata su tutti i 146 handler admin, con test per area; scelta delle aree in `/admin/utenti`
  (solo l'admin generale).
- 13: interfaccia. Menu (`useNav`), schede della sessione, cruscotto, pulsanti: ciascuno vede solo la sua area. Area
  formazione senza valutazione, tag, note interne. Dati sanitari solo all'area famiglie e al generale.
- Ultime perché toccano ogni handler: farle prima vorrebbe dire ripassare ogni PR successiva.

## Domande aperte

Da chiudere prima della PR indicata.

1. **Aree dell'amministrazione (PR 12).** L'admin v-team vede anche lo staff, o lo staff resta del solo admin generale? Chi
   prende quale area (Nicola, Paola, Marco…)? Proposta: una persona può avere più aree.
2. **Eliminare un account (PR 11).** Proposta: cancellazione vera solo per chi non ha mai avuto una sessione, una firma o un
   documento; tutti gli altri «eliminati» = spariscono ovunque ma i dati restano 5 anni. Va bene?
3. **Posti famiglie (PR 1).** Le sessioni 2027 già in produzione con 8 posti: le porto io a 20, o le cambiano loro una per una?
4. **Foto degli alloggi (PR 8).** La famiglia vede alloggio e foto appena assegnato, o solo quando confermate lo schema
   (pulsante «Mostra alle famiglie»)?
5. **Liberatorie (PR 4).** La Fondazione ha risposto alle domande del 02/12 (caselle immagine del modulo minori, art. 9 del
   modulo maggiorenni, maggiorenne con tutore, firma per le clausole 1341-1342)? Se no, procedo con i testi come sono.
6. **Punto 9.** Leggo «attualmente da rivedere» (il «non» come refuso): tutti i PDF con la grafica della scheda staff. Giusto?
7. **Export (PR 9).** Basta il CSV che Excel apre (come oggi per le famiglie) chiamato «Excel», o serve un vero `.xlsx`?

## Avanzamento

- [ ] PR 1 · Intestazione della Fondazione e testi (1, 2, 6, 10, 11)
- [ ] PR 2 · Scheda del componente e caricamento dei file (13, 14)
- [ ] PR 3 · Carta intestata dei PDF e mensa (9, 1, 19)
- [ ] PR 4 · Liberatorie sul format della Fondazione (8)
- [ ] PR 5 · Esito automatico delle candidature e data della formazione (15, 16)
- [ ] PR 6 · Domanda con caricamento di un file (4)
- [ ] PR 7 · Filtro per risposta della scheda (3)
- [ ] PR 8 · Foto degli alloggi (7)
- [ ] PR 9 · Esportare gli elenchi (17)
- [ ] PR 10 · Risorse in ordine (18)
- [ ] PR 11 · Eliminare un account (12)
- [ ] PR 12 · Aree dell'amministrazione: dati e controllo (5)
- [ ] PR 13 · Aree dell'amministrazione: interfaccia (5)
