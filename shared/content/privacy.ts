import { PHOTO_USE, type PhotoUse } from '#shared/content/family-form'

// The privacy notice (/privacy, docs/spec.md 3.17): the information of articles 13 and 14 of the GDPR, in plain words.
// It tells what the gestionale really keeps (server/db/schema.ts), who reads it, where it goes: when one of these
// changes, change its text here and PRIVACY_UPDATED. Pages are named in «» as the menu shows them.

/** A point of a section: what it is, then its words. */
export interface PrivacyDetail {
  label: string
  text: string
  /** The legal basis of a purpose, under its text. */
  basis?: string
  /** Where the text leads (an address to write to, a site). */
  href?: string
}

export type PrivacyBlock = { heading: string } | { text: string } | { list: string[] } | { details: PrivacyDetail[] }

export interface PrivacySection {
  /** The anchor of the section: /privacy#foto is linked by the question on photos (shared/content/family-form.ts). */
  id: string
  title: string
  blocks: PrivacyBlock[]
}

export const PRIVACY_UPDATED = '2026-11-30'

/** Who decides why and how the data is used, and where to write: as invictuscamp.it says it (30/11/2026). */
const CONTROLLER = {
  name: 'Fondazione Vanni Longo ETS',
  address: 'Via Umberto I, 55, 74020 Maruggio (TA)',
  fiscalCode: '90218300730',
  email: 'segreteria@fondazionevannilongo.it',
  certifiedEmail: 'fondazionevannilongo@pec.it',
  phone: '+39 353 202 3443',
}

const CONTACTS: PrivacyDetail[] = [
  { label: 'Email', text: CONTROLLER.email, href: `mailto:${CONTROLLER.email}` },
  { label: 'PEC', text: CONTROLLER.certifiedEmail, href: `mailto:${CONTROLLER.certifiedEmail}` },
  { label: 'Telefono', text: CONTROLLER.phone, href: `tel:${CONTROLLER.phone.replaceAll(' ', '')}` },
]

/** What each choice on photos means, in short: the full words are the form's. */
const PHOTO_WORDS: Record<PhotoUse, string> = {
  none: 'Eliminiamo le foto in cui compare una persona della famiglia, tranne quelle di gruppo. Chi non vuole comparire nemmeno in quelle ce lo può scrivere.',
  private:
    'Mandiamo le foto alla famiglia e alle altre famiglie della stessa sessione. Non le usiamo per promuovere il camp.',
  promotional: 'Oltre a mandare le foto alla famiglia, possiamo pubblicarle sui canali del camp.',
}

export const PRIVACY_INTRO =
  'Quali dati raccogliamo con il gestionale di Invictus Camp, perché, chi li vede, per quanto tempo li teniamo e cosa puoi chiederci. È l’informativa prevista dagli articoli 13 e 14 del Regolamento (UE) 2016/679 (GDPR): gli articoli citati qui sotto, se non diciamo altro, sono i suoi.'

export const PRIVACY_SUMMARY: string[] = [
  `Il titolare dei dati è la ${CONTROLLER.name}, che organizza Invictus Camp.`,
  'Raccogliamo quello che serve a organizzare il camp: i dati delle famiglie, dello staff, del v-team e di chi resta in contatto con noi.',
  'Le informazioni sulla salute le conserviamo solo con un consenso esplicito, che si può ritirare in ogni momento: in quel caso le cancelliamo.',
  'Non vendiamo i dati, non li usiamo per pubblicità mirata e non abbiamo cookie di tracciamento.',
  'Puoi chiederci quando vuoi di vedere, correggere o cancellare i tuoi dati.',
]

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    id: 'titolare',
    title: 'Chi è il titolare dei dati',
    blocks: [
      {
        text: `Il titolare del trattamento, cioè chi decide perché e come usare i dati, è la ${CONTROLLER.name}, che organizza Invictus Camp. Per ogni domanda su questa informativa o sui tuoi dati trovi qui come contattarci.`,
      },
      {
        details: [
          { label: 'Sede legale', text: CONTROLLER.address },
          { label: 'Codice fiscale e partita IVA', text: CONTROLLER.fiscalCode },
          ...CONTACTS,
        ],
      },
      {
        text: 'Questa informativa riguarda il gestionale. Il sito invictuscamp.it e i moduli che si aprono da lì hanno la loro.',
      },
    ],
  },
  {
    id: 'persone',
    title: 'Di chi sono i dati',
    blocks: [
      {
        list: [
          'Le famiglie: chi apre l’account, sempre una persona maggiorenne, e tutti i componenti del nucleo, anche i minori.',
          'Lo staff e il v-team (volontari e volontarie), comprese le persone che si candidano.',
          'Chi organizza il camp e usa il gestionale.',
          'Le persone e gli enti con cui restiamo in contatto anche senza un account, per esempio chi abbiamo incontrato a un evento o chi sostiene il camp.',
        ],
      },
      {
        text: 'I dati dei minori li inserisce chi ne ha la responsabilità genitoriale o la tutela. Se scrivi i dati di un’altra persona adulta della tua famiglia, falle leggere questa informativa e indica le sue informazioni sulla salute solo se è d’accordo.',
      },
    ],
  },
  {
    id: 'dati',
    title: 'Quali dati raccogliamo',
    blocks: [
      { heading: 'Di chi ha un account' },
      {
        details: [
          {
            label: 'Accesso',
            text: 'Nome, cognome, email, telefono e password. Della password conserviamo solo un’impronta: non la può leggere nessuno, nemmeno noi.',
          },
          {
            label: 'Account',
            text: 'Ruolo, stato, quando hai confermato l’email, l’ultimo accesso e l’ultimo cambio di password; per le famiglie, quando hai letto questa informativa.',
          },
        ],
      },
      { heading: 'Delle famiglie' },
      {
        details: [
          {
            label: 'Nucleo familiare',
            text: 'Cognome della famiglia, telefono, residenza e numero di persone.',
          },
          {
            label: 'Componenti',
            text: 'Nome, cognome, data di nascita, genere, legame di parentela e chi è la persona di riferimento.',
          },
          {
            label: 'Soggiorno e preferenze',
            text: 'Come la famiglia ha conosciuto il camp, associazione di appartenenza, sessioni preferite, esigenze per l’alloggio, cane al seguito, scelta su foto e video e le altre risposte del modulo «Dati della famiglia».',
          },
          {
            label: 'Salute, solo con il consenso',
            text: 'Patologia o disabilità (tipologia, bisogni di supporto, mobilità e ausili, comunicazione, terapie e attenzioni), selettività alimentare, allergie e intolleranze, preferenze alimentari, altre cose utili da sapere e la data del consenso.',
          },
          {
            label: 'Documenti caricati',
            text: 'Documento d’identità, tessera sanitaria e altri documenti. Certificati medici, diagnosi e relazioni cliniche solo con il consenso ai dati sulla salute.',
          },
          {
            label: 'Partecipazione',
            text: 'Inviti, risposte e motivo di un’eventuale rinuncia, posto o riserva, alloggio, gruppo di attività e note organizzative interne.',
          },
          {
            label: 'Questionario di fine sessione',
            text: 'Voti e commenti, se rispondi. La risposta resta collegata alla famiglia, così non la chiediamo due volte e contiamo i voti del suo gruppo, ma chi organizza il camp la legge senza il nome.',
          },
        ],
      },
      { heading: 'Dello staff e del v-team' },
      {
        details: [
          {
            label: 'Candidatura',
            text: 'Nome, cognome, email, telefono, curriculum e squadra scelta. Nelle candidature inviate con il primo modulo anche data di nascita, città, ruoli, esperienze e motivazioni.',
          },
          {
            label: 'Scheda personale',
            text: 'Data e luogo di nascita, codice fiscale, residenza, taglia per la divisa, formula contrattuale (solo per lo staff) e le altre risposte della scheda.',
          },
          {
            label: 'Salute, solo con il consenso',
            text: 'Allergie e intolleranze, alimentari e non, preferenze alimentari, altre informazioni utili all’accoglienza (per esempio daltonismo o discalculia) e la data del consenso.',
          },
          {
            label: 'Documenti caricati',
            text: 'Curriculum e documento d’identità; attestati, titoli, tessera sanitaria, certificati medici e altri documenti solo se scegli di caricarli.',
          },
          {
            label: 'Collaborazione',
            text: 'Disponibilità, convocazioni e risposte (con il motivo di un’eventuale rinuncia), ruolo, alloggio, gruppo seguito e formazione che interessa.',
          },
          {
            label: 'Valutazione',
            text: 'Esito della candidatura, ruoli, etichette e note interne di chi organizza il camp, e i voti che le famiglie danno alle attività condotte.',
          },
        ],
      },
      { heading: 'Di chi apre o firma un documento' },
      {
        details: [
          {
            label: 'Aperture',
            text: 'Quando apri un documento o una risorsa che ti mettiamo a disposizione registriamo chi sei e quando.',
          },
          {
            label: 'Firma elettronica',
            text: 'Nome e cognome scritti da chi firma, email, data e ora, indirizzo IP, browser e impronta digitale del documento. Servono a dimostrare chi ha firmato, che cosa e quando.',
          },
        ],
      },
      { heading: 'Dei contatti del camp' },
      {
        details: [
          {
            label: 'Anagrafica',
            text: 'Nome, cognome, email, tipo di contatto (per esempio famiglia, staff, sostenitore, ente) e gruppi di cui fa parte.',
          },
        ],
      },
      { heading: 'Dati tecnici' },
      {
        details: [
          {
            label: 'Registro delle azioni',
            text: 'Chi ha fatto le operazioni delicate (letture di dati sulla salute, modifiche, firme, esportazioni, cambi di password), quando e da quale indirizzo IP.',
          },
          {
            label: 'Email',
            text: 'Destinatario, oggetto, testo ed esito delle email che partono dal gestionale. Di quelle con link di accesso o codici non conserviamo il testo.',
          },
        ],
      },
    ],
  },
  {
    id: 'provenienza',
    title: 'Da dove arrivano i dati',
    blocks: [
      { text: 'Quasi sempre da te. Gli altri casi sono questi:' },
      {
        list: [
          'per i componenti di una famiglia, da chi ha aperto l’account;',
          'da chi organizza il camp, quando crea un account con un invito, registra una risposta data al telefono o scrive una nota;',
          'per i voti alle attività, dalle famiglie che rispondono al questionario;',
          'per i contatti, dagli elenchi raccolti agli eventi e negli anni passati.',
        ],
      },
      {
        text: 'I campi con l’asterisco sono necessari: senza, non possiamo creare l’account o organizzare la partecipazione. Gli altri sono facoltativi.',
      },
    ],
  },
  {
    id: 'finalita',
    title: 'Perché li usiamo',
    blocks: [
      {
        text: 'Per ogni scopo indichiamo la base giuridica, cioè il motivo per cui la legge ci permette di usare i dati.',
      },
      {
        details: [
          {
            label: 'Account',
            text: 'Creare l’account, confermare l’email, farti accedere e recuperare la password.',
            basis: 'contratto o misure precontrattuali richieste da te (art. 6, par. 1, lett. b)',
          },
          {
            label: 'Partecipazione delle famiglie',
            text: 'Valutare le richieste di partecipazione alle attività educative, ludico-ricreative e sportive del camp, riconoscere chi partecipa, invitare alle sessioni, assegnare posti, alloggi e gruppi, preparare il programma e dare supporto.',
            basis: 'contratto o misure precontrattuali richieste da te (art. 6, par. 1, lett. b)',
          },
          {
            label: 'Salute e alimentazione',
            text: 'Accogliere ogni persona in sicurezza, organizzare i bisogni di supporto e preparare i pasti.',
            basis: 'consenso esplicito (art. 9, par. 2, lett. a)',
          },
          {
            label: 'Staff e v-team',
            text: 'Valutare le candidature, raccogliere le disponibilità, convocare, preparare contratti e divise, proporre formazione e comporre le squadre.',
            basis:
              'contratto, rapporto di volontariato o misure precontrattuali richieste da te (art. 6, par. 1, lett. b); per le valutazioni interne, interesse legittimo a scegliere le persone adatte (lett. f)',
          },
          {
            label: 'Documenti e firme',
            text: 'Raccogliere liberatorie, contratti e prese visione, e poterli dimostrare.',
            basis: 'contratto (art. 6, par. 1, lett. b) e interesse legittimo a conservarne la prova (lett. f)',
          },
          {
            label: 'Email e avvisi',
            text: 'Mandare inviti, convocazioni, promemoria, codici e comunicazioni sulle sessioni. Non è pubblicità.',
            basis: 'contratto o misure precontrattuali richieste da te (art. 6, par. 1, lett. b)',
          },
          {
            label: 'Foto e video',
            text: 'Usare le foto e i video delle sessioni secondo la scelta della famiglia.',
            basis: 'consenso (art. 6, par. 1, lett. a)',
          },
          {
            label: 'Questionari',
            text: 'Capire com’è andata una sessione e migliorare le successive. Rispondere è facoltativo.',
            basis: 'interesse legittimo a migliorare il camp (art. 6, par. 1, lett. f)',
          },
          {
            label: 'Contatti',
            text: 'Restare in contatto con chi segue il camp. Newsletter e comunicazioni promozionali partono solo con il consenso e ci si può cancellare quando si vuole.',
            basis: 'interesse legittimo (art. 6, par. 1, lett. f); consenso per le promozioni (lett. a)',
          },
          {
            label: 'Obblighi di legge',
            text: 'Rispettare gli obblighi fiscali, contabili, assicurativi e quelli degli enti del Terzo settore, come il registro dei volontari.',
            basis: 'obbligo di legge (art. 6, par. 1, lett. c)',
          },
          {
            label: 'Sicurezza',
            text: 'Proteggere gli account, evitare abusi e ricostruire chi ha letto o cambiato i dati.',
            basis:
              'interesse legittimo alla sicurezza (art. 6, par. 1, lett. f) e obbligo di proteggere i dati (art. 32)',
          },
          {
            label: 'Tutela dei diritti',
            text: 'Far valere o difendere un diritto, se serve.',
            basis: 'interesse legittimo (art. 6, par. 1, lett. f); per i dati sulla salute, art. 9, par. 2, lett. f',
          },
        ],
      },
      {
        text: 'Le decisioni su inviti, candidature e convocazioni le prende sempre una persona: non usiamo decisioni automatizzate né profilazione.',
      },
    ],
  },
  {
    id: 'salute',
    title: 'I dati sulla salute',
    blocks: [
      {
        text: 'Le informazioni su patologie, disabilità, terapie, allergie e intolleranze sono dati particolari (art. 9). Trattiamo allo stesso modo le preferenze alimentari, perché possono dire qualcosa sulla salute o sulle convinzioni religiose o filosofiche. Senza il consenso esplicito il gestionale non le salva.',
      },
      {
        details: [
          {
            label: 'Famiglie',
            text: 'Il consenso si dà in «Dati della famiglia» o in «Componenti» e vale per tutto il nucleo. Il camp è pensato per chi ha un ragazzo o una ragazza con patologia o disabilità: senza il consenso non possiamo completare i dati della famiglia né organizzare la partecipazione.',
          },
          {
            label: 'Staff e v-team',
            text: 'Il consenso si dà nella «Scheda personale» ed è facoltativo: senza, si può collaborare lo stesso, ma non possiamo tenere conto di allergie e altre esigenze. I certificati medici si caricano solo se si vuole e si tolgono da «Documenti».',
          },
          {
            label: 'Ritirare il consenso',
            text: 'Si può fare in ogni momento: le famiglie in «Componenti», staff e v-team nella «Scheda personale». Il gestionale cancella subito queste informazioni e, per le famiglie, anche i certificati medici e le diagnosi caricati. Quello che abbiamo fatto prima del ritiro resta valido.',
          },
          {
            label: 'Chi le legge',
            text: 'Nel gestionale, la persona o la famiglia a cui si riferiscono e chi organizza il camp. Le risposte sulla salute stanno in sezioni riservate: ogni volta che chi organizza il camp le apre, la lettura resta registrata.',
          },
          {
            label: 'Durante la sessione',
            text: 'Chi segue la famiglia o la persona al camp (collaboratori, accompagnatori, personale medico e paramedico incaricati da noi) riceve solo le indicazioni che servono al suo compito.',
          },
          {
            label: 'Chi prepara i pasti',
            text: 'Riceve, con il nome, allergie e intolleranze alimentari, preferenze alimentari, selettività alimentare e le note che le accompagnano. Non riceve le allergie non alimentari e le altre informazioni dello staff.',
          },
          {
            label: 'Dove non compaiono',
            text: 'Nelle email, negli elenchi delle famiglie da scaricare, nella liberatoria e nella scheda personale da firmare.',
          },
          {
            label: 'Emergenze',
            text: 'Per proteggere la vita di una persona che non può dare il consenso possiamo comunicare queste informazioni a medici e soccorritori (art. 9, par. 2, lett. c).',
          },
        ],
      },
    ],
  },
  {
    id: 'foto',
    title: 'Foto e video',
    blocks: [
      {
        text: 'Durante le sessioni realizziamo foto e video. In «Dati della famiglia» si sceglie come possiamo usarli, per tutto il nucleo: autorizzarli è facoltativo e dire di no non cambia nulla nella partecipazione. In breve:',
      },
      {
        details: PHOTO_USE.options!.map(({ id, label }) => ({ label, text: PHOTO_WORDS[id as PhotoUse] })),
      },
      {
        text: 'Il testo completo di ogni scelta è accanto alla domanda e nella liberatoria da firmare, che raccoglie il consenso all’uso dell’immagine (art. 6, par. 1, lett. a, e art. 96 della legge 633/1941).',
      },
      {
        text: 'La scelta si può cambiare quando si vuole in «Dati della famiglia»: vale da quel momento e prepariamo una nuova liberatoria. Una foto pubblicata sul web o sui social esce dal nostro controllo: se cambi idea smettiamo subito di usarla e la togliamo dai nostri canali, ma non possiamo fermare chi l’ha già ripresa.',
      },
      { text: 'Le foto e i video delle sessioni non si caricano in questo gestionale.' },
    ],
  },
  {
    id: 'destinatari',
    title: 'Chi vede i dati',
    blocks: [
      {
        details: [
          {
            label: 'Le persone interessate',
            text: 'Ogni famiglia vede solo i propri dati, e così ogni persona dello staff e del v-team.',
          },
          {
            label: 'Chi organizza il camp',
            text: 'Le persone autorizzate dalla Fondazione, con un account da admin.',
          },
          {
            label: 'Chi partecipa alla stessa sessione',
            text: 'Famiglie, staff e v-team leggono nel programma il nome di chi conduce le attività, e dopo la sessione ogni famiglia ritrova chi ha seguito il suo gruppo.',
          },
          {
            label: 'Chi lavora al camp',
            text: 'Collaboratori, accompagnatori, personale medico e paramedico e consulenti incaricati da noi ricevono solo le informazioni che servono al loro compito.',
          },
          {
            label: 'Chi prepara i pasti',
            text: 'Le esigenze alimentari, come spiegato in «I dati sulla salute».',
          },
          {
            label: 'Fornitori tecnici',
            text: 'Trattano i dati per nostro conto e secondo le nostre istruzioni (art. 28): Hetzner per il server e i file, Supabase per il database, Resend per le email, e chi sviluppa e mantiene il gestionale. L’elenco aggiornato è nel nostro registro dei trattamenti.',
          },
          {
            label: 'WhatsApp',
            text: 'Se c’è un numero di cellulare possiamo scrivere anche su WhatsApp. Quei messaggi passano da WhatsApp (Meta), con le sue regole, e non restano nel gestionale.',
          },
          {
            label: 'Assicurazioni e autorità',
            text: 'Assicurazioni, autorità giudiziarie e altri enti pubblici, solo quando serve alle attività del camp o lo chiede la legge.',
          },
        ],
      },
      { text: 'Non vendiamo i dati e non li diamo a nessuno per fare pubblicità.' },
    ],
  },
  {
    id: 'luoghi',
    title: 'Dove si trovano i dati',
    blocks: [
      {
        details: [
          { label: 'Server e file', text: 'In Germania, su un server di Hetzner.' },
          {
            label: 'Database',
            text: 'Nel Regno Unito (Londra), su Supabase. Il Regno Unito è fuori dall’Unione europea, ma la Commissione europea ha riconosciuto che protegge i dati in modo adeguato (art. 45).',
          },
          {
            label: 'Email',
            text: 'Le invia Resend, che conserva i dati negli Stati Uniti con le clausole contrattuali standard della Commissione europea (art. 46) e con l’adesione al Data Privacy Framework tra Unione europea e Stati Uniti (art. 45).',
          },
        ],
      },
      {
        text: 'Se per l’assistenza tecnica un fornitore tratta i dati in altri Paesi, lo fa con garanzie dello stesso tipo. Puoi chiederci quali sono e averne una copia.',
      },
    ],
  },
  {
    id: 'conservazione',
    title: 'Per quanto tempo li teniamo',
    blocks: [
      {
        text: 'Teniamo i dati finché servono allo scopo per cui li abbiamo raccolti e al massimo per cinque anni da quando finiscono i rapporti con noi, poi li cancelliamo o li rendiamo anonimi. Li teniamo più a lungo solo se lo chiede la legge, per esempio dieci anni per i documenti contabili (art. 2220 del codice civile), o se servono a difendere un diritto.',
      },
      {
        details: [
          {
            label: 'Account e dati della famiglia',
            text: 'Finché l’account è attivo e nei cinque anni successivi, anche per considerare la richiesta nelle sessioni future. Se ci chiedi prima di chiuderlo, cancelliamo quello che la legge non ci obbliga a tenere.',
          },
          {
            label: 'Dati sulla salute',
            text: 'Finché vale il consenso e mai oltre lo stesso termine. Se il consenso viene ritirato li cancelliamo subito.',
          },
          {
            label: 'Candidature',
            text: 'Per la selezione e per le sessioni successive a cui potremmo chiamarti, nello stesso termine. Puoi chiederci prima di cancellare la tua.',
          },
          {
            label: 'Staff e v-team',
            text: 'Per tutta la collaborazione e nei cinque anni successivi, salvo i termini più lunghi degli obblighi fiscali, contabili e assicurativi.',
          },
          {
            label: 'Contratti, liberatorie e firme',
            text: 'Cinque anni dalla fine dei rapporti, salvo i termini più lunghi previsti dalla legge.',
          },
          { label: 'Foto e video', text: 'Finché vale la scelta della famiglia.' },
          {
            label: 'Questionari',
            text: 'Finché esiste l’account della famiglia: con l’account si cancellano anche le risposte.',
          },
          { label: 'Contatti', text: 'Finché ha senso restare in contatto. Li togliamo quando ce lo chiedi.' },
          {
            label: 'Registro delle azioni ed email',
            text: 'Per lo stesso termine: servono alla sicurezza e a dimostrare cosa è successo.',
          },
        ],
      },
    ],
  },
  {
    id: 'sicurezza',
    title: 'Come li proteggiamo',
    blocks: [
      {
        list: [
          'Trattiamo i dati con strumenti informatici e, quando serve alle sessioni, su carta.',
          'La connessione è cifrata e le password non sono leggibili.',
          'Ognuno apre solo le pagine del suo ruolo, e il server lo controlla a ogni richiesta.',
          'I file non hanno un indirizzo pubblico: si aprono solo dopo l’accesso e con il permesso di vederli.',
          'I link di accesso e i codici di firma scadono, valgono una volta sola e ne conserviamo solo l’impronta.',
          'Le operazioni delicate restano registrate e i tentativi ripetuti di accesso vengono bloccati.',
        ],
      },
    ],
  },
  {
    id: 'cookie',
    title: 'Cookie',
    blocks: [
      {
        text: 'Usiamo solo cookie tecnici, necessari al funzionamento: per questo non trovi un banner da accettare.',
      },
      {
        details: [
          { label: 'invictus-session', text: 'Ti tiene dentro dopo l’accesso. Dura 14 giorni, o finché esci.' },
          {
            label: 'invictus-dashboard-…',
            text: 'Ricorda se il menu è aperto o chiuso e quanto è largo. Si cancella quando chiudi il browser.',
          },
        ],
      },
      {
        text: 'Non usiamo cookie di statistica, pubblicità o tracciamento. Caratteri, icone e immagini arrivano dal nostro server: le pagine non caricano nulla da altri siti.',
      },
    ],
  },
  {
    id: 'diritti',
    title: 'I tuoi diritti',
    blocks: [
      { text: 'In ogni momento puoi chiederci di (articoli da 15 a 22):' },
      {
        list: [
          'sapere quali tuoi dati abbiamo e averne una copia, comprese le valutazioni e le note interne che ti riguardano;',
          'correggerli o completarli;',
          'cancellarli, quando la legge non ci obbliga a tenerli;',
          'limitarne l’uso, o opporti a quello basato sul nostro interesse legittimo;',
          'riceverli in un formato che puoi portare altrove;',
          'ritirare un consenso, senza effetti su quello che abbiamo fatto prima.',
        ],
      },
      { text: 'Per i minori li esercita chi ne ha la responsabilità genitoriale o la tutela.' },
      {
        details: [
          {
            label: 'Nel gestionale',
            text: 'Le famiglie correggono i dati in «Dati della famiglia», «Componenti» e «Il mio account», e tolgono da «Documenti» quelli che hanno caricato. Staff e v-team usano «Scheda personale», «Documenti» e «Il mio account».',
          },
          {
            label: 'Scrivendoci',
            text: 'Ai recapiti qui sotto. Ti rispondiamo entro un mese (art. 12). Se serve, ti chiediamo di confermare chi sei.',
          },
          ...CONTACTS,
          {
            label: 'Reclamo',
            text: 'Se pensi che usiamo male i tuoi dati puoi rivolgerti al Garante per la protezione dei dati personali.',
          },
          { label: 'Sito del Garante', text: 'www.garanteprivacy.it', href: 'https://www.garanteprivacy.it' },
        ],
      },
    ],
  },
  {
    id: 'modifiche',
    title: 'Quando cambia questa pagina',
    blocks: [
      {
        text: 'Aggiorniamo questa informativa quando cambiano i dati che raccogliamo o il modo in cui li usiamo, e con lei la data in alto. Se la modifica è importante ti avvisiamo.',
      },
    ],
  },
]
