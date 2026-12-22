import type { PhotoUse } from '#shared/content/family-form'
import { FOUNDATION as CONTROLLER } from './foundation'

// The privacy notice (/privacy, docs/spec.md 3.17): the information of articles 13 and 14 of the GDPR, in plain words.
// It tells what the gestionale really keeps (server/db/schema.ts), who reads it, where it goes: when one of these
// changes, change its text here and PRIVACY_UPDATED. Pages are named in «» as the menu shows them.

/** A point of a section: what it is, then its words. */
interface PrivacyDetail {
  label: string
  text: string
  /** The legal basis of a purpose, under its text. */
  basis?: string
  /** Where the text leads (an address to write to, a site). */
  href?: string
}

type PrivacyBlock = { heading: string } | { text: string } | { list: string[] } | { details: PrivacyDetail[] }

interface PrivacySection {
  /** The anchor of the section: /privacy#foto is linked by the question on photos (shared/content/family-form.ts). */
  id: string
  title: string
  blocks: PrivacyBlock[]
}

export const PRIVACY_UPDATED = '2026-12-22'

const CONTACTS: PrivacyDetail[] = [
  { label: 'Email', text: CONTROLLER.email, href: `mailto:${CONTROLLER.email}` },
  { label: 'PEC', text: CONTROLLER.certifiedEmail, href: `mailto:${CONTROLLER.certifiedEmail}` },
  { label: 'Telefono', text: CONTROLLER.phone, href: `tel:${CONTROLLER.phone.replaceAll(' ', '')}` },
]

/** Each choice on photos and what it means, in short: the full words are the form's. */
const PHOTO_CHOICES: Record<PhotoUse, PrivacyDetail> = {
  none: {
    label: 'Nessuna foto',
    text: 'Eliminiamo le foto in cui compare una persona della famiglia, tranne quelle di gruppo. Chi non vuole comparire nemmeno in quelle ce lo può scrivere.',
  },
  private: {
    label: 'Uso privato',
    text: 'Mandiamo le foto alla famiglia e alle altre famiglie della stessa sessione. Non le usiamo per promuovere il camp.',
  },
  promotional: {
    label: 'Uso promozionale',
    text: 'Oltre a mandare le foto alla famiglia, possiamo pubblicarle sui canali del camp.',
  },
}

export const PRIVACY_INTRO =
  'Quali dati raccogliamo con il gestionale di Invictus Camp, perché, chi li vede, per quanto tempo li teniamo e cosa puoi chiederci. È l’informativa prevista dagli articoli 13 e 14 del Regolamento (UE) 2016/679 (GDPR): gli articoli citati qui sotto, se non diciamo altro, sono i suoi.'

export const PRIVACY_SUMMARY: string[] = [
  `Il titolare del trattamento, cioè chi decide come usare i dati, è la ${CONTROLLER.name}, che organizza Invictus Camp.`,
  'Raccogliamo quello che serve a organizzare il camp: i dati delle famiglie, dello staff, del v-team e di chi resta in contatto con noi.',
  'I dati sulla salute li conserviamo solo con il consenso, che si può ritirare in ogni momento: in quel caso si cancellano. Staff e v-team tolgono i certificati che hanno caricato da «Documenti».',
  'Non vendiamo i dati, non li usiamo per pubblicità mirata e non abbiamo cookie di tracciamento.',
  'Puoi chiederci quando vuoi di vedere, correggere o cancellare i tuoi dati.',
]

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    id: 'titolare',
    title: 'Chi è il titolare del trattamento',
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
        text: 'Questa informativa riguarda solo il gestionale, non il sito invictuscamp.it né i moduli che si aprono da lì.',
      },
    ],
  },
  {
    id: 'persone',
    title: 'Di chi sono i dati',
    blocks: [
      {
        list: [
          'Le famiglie: chi apre l’account, che dev’essere maggiorenne, e tutti i componenti del nucleo, anche i minori.',
          'Lo staff e il v-team (volontari e volontarie), comprese le persone che si candidano.',
          'Chi organizza il camp e usa il gestionale.',
          'Le persone e gli enti con cui restiamo in contatto anche senza un account, per esempio chi abbiamo incontrato a un evento o chi sostiene il camp.',
        ],
      },
      {
        text: 'I dati dei minori di una famiglia li deve inserire chi ne ha la responsabilità genitoriale o la tutela. Se scrivi i dati di un’altra persona adulta della tua famiglia, falle leggere questa informativa: indica le sue informazioni sulla salute e autorizza foto e video solo se è d’accordo o, se non può decidere da sola, se è d’accordo chi la rappresenta per legge.',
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
            text: 'Ruolo, stato, quando hai confermato l’email, l’ultimo accesso e l’ultimo cambio di password; per le famiglie, quando hai confermato di aver letto l’informativa privacy.',
          },
        ],
      },
      { heading: 'Delle famiglie' },
      {
        details: [
          {
            label: 'Nucleo familiare',
            text: 'Cognome della famiglia, telefono, residenza e numero di persone. Dal comune di residenza il gestionale ricava se la famiglia abita entro 40 km dal camp, per organizzare chi viene in giornata e chi dorme al camp: il calcolo si fa qui dentro, senza mandare l’indirizzo a nessuno.',
          },
          {
            label: 'Componenti',
            text: 'Nome, cognome, data di nascita, genere, legame di parentela e chi è la persona di riferimento.',
          },
          {
            label: 'Soggiorno e preferenze',
            text: 'Come la famiglia ha conosciuto il camp, associazione di appartenenza o con cui ha concordato l’iscrizione, sessioni preferite, esigenze per l’alloggio, animali che viaggiano con la famiglia, scelta su foto e video e le altre risposte del modulo «Dati della famiglia». Un’esigenza per l’alloggio, come il bagno senza barriere architettoniche, può dire qualcosa sulla salute: la indica solo chi vuole, si toglie quando si vuole dallo stesso modulo e la legge chi organizza il camp, anche nell’elenco degli alloggi.',
          },
          {
            label: 'Salute, solo con il consenso',
            text: 'Patologia o disabilità: tipologia e caratteristiche, bisogni di supporto, mobilità, ausili e dispositivi, comunicazione, terapie, farmaci e crisi, comportamento. Interessi, cose da evitare e contesti frequentati. Selettività alimentare, allergie e intolleranze, preferenze alimentari. Altre note, le altre risposte delle schede dei componenti e la data del consenso.',
          },
          {
            label: 'Documenti caricati',
            text: 'Il documento d’identità di ogni persona (carta d’identità o patente). Restano conservati i documenti caricati prima: tessera sanitaria e altri documenti, certificati medici, diagnosi e relazioni cliniche (questi solo con il consenso ai dati sulla salute).',
          },
          {
            label: 'Partecipazione',
            text: 'Inviti, risposte e motivo di un’eventuale rinuncia, posto o riserva, alloggio, gruppo di attività, note organizzative interne ed etichette di chi organizza il camp (per esempio se la famiglia è già venuta: per le famiglie delle edizioni passate le teniamo pronte, con la sola email, finché non crei l’account).',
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
            text: 'Nome, cognome, email, telefono, curriculum e squadra scelta. Nelle candidature inviate con il primo modulo anche data di nascita, città, ruoli, titoli, esperienze e motivazioni.',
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
            label: 'Conferma di lettura',
            text: 'Quando confermi di aver letto un documento registriamo il tuo nome, data e ora, indirizzo IP, browser e un codice calcolato dal documento, o il suo indirizzo se è un link.',
          },
          {
            label: 'Firma elettronica',
            text: 'Nome e cognome scritti da chi firma, email, data e ora, indirizzo IP, browser e un codice calcolato dal documento, che cambia se il documento viene modificato. Servono a dimostrare chi ha firmato, che cosa e quando.',
          },
        ],
      },
      { heading: 'Dei contatti del camp' },
      {
        details: [
          {
            label: 'Anagrafica',
            text: 'Nome, cognome, email, tipo di contatto (per esempio famiglia, staff, sostenitore, ente), gruppi di cui fa parte e, se non vuoi ricevere messaggi, il tuo indirizzo e da quando.',
          },
        ],
      },
      { heading: 'Dati tecnici' },
      {
        details: [
          {
            label: 'Registro delle azioni',
            text: 'Chi ha fatto le operazioni delicate (letture di dati sulla salute, modifiche, firme, esportazioni, cambi di password), su chi o che cosa, quando e da quale indirizzo IP.',
          },
          {
            label: 'Email',
            text: 'Destinatario, oggetto, testo ed esito delle email che partono dal gestionale. Di quelle con link di accesso o codici il gestionale non conserva il testo.',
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
          'da chi organizza il camp, per esempio quando crea un account con un invito, corregge un dato, registra una risposta data al telefono, assegna un ruolo, un alloggio o un gruppo, o scrive una nota;',
          'per i voti alle attività, dalle famiglie che rispondono al questionario;',
          'per i contatti, dagli elenchi raccolti agli eventi e negli anni passati, e dagli account delle famiglie, dello staff e del v-team.',
        ],
      },
      {
        text: 'I campi con l’asterisco e i documenti che indichiamo come obbligatori sono necessari: senza, non possiamo creare l’account, valutare la candidatura o organizzare la partecipazione e la collaborazione. Alla domanda su foto e video bisogna rispondere, ma si può dire di no. Per il consenso sulla salute vale quello che spieghiamo in «I dati sulla salute». Il resto è facoltativo.',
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
            basis:
              'contratto o misure precontrattuali richieste da te (art. 6, par. 1, lett. b); per gli altri adulti della famiglia, interesse legittimo a organizzare il soggiorno chiesto anche per loro (lett. f)',
          },
          {
            label: 'Salute e alimentazione',
            text: 'Accogliere ogni persona in sicurezza, organizzare i bisogni di supporto e preparare i pasti.',
            basis: 'consenso esplicito (art. 6, par. 1, lett. a, e art. 9, par. 2, lett. a)',
          },
          {
            label: 'Staff e v-team',
            text: 'Valutare le candidature, raccogliere le disponibilità, convocare, preparare contratti e divise, proporre formazione e comporre le squadre.',
            basis:
              'contratto, rapporto di volontariato o misure precontrattuali richieste da te (art. 6, par. 1, lett. b); per le valutazioni interne, interesse legittimo a scegliere le persone adatte (lett. f)',
          },
          {
            label: 'Documenti e firme',
            text: 'Raccogliere liberatorie, contratti e conferme di lettura, poterne dare prova e sapere chi ha aperto un documento o una risorsa.',
            basis:
              'contratto (art. 6, par. 1, lett. b) e interesse legittimo a conservarne la prova e a sapere chi ha ricevuto le informazioni (lett. f)',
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
            text: 'Tenere un elenco di chi segue il camp e scrivergli per restare in contatto. In fondo a ogni messaggio c’è il link per non riceverne più. Le comunicazioni promozionali si mandano solo con il consenso, che si può ritirare quando si vuole.',
            basis:
              'interesse legittimo a restare in contatto con chi segue il camp (art. 6, par. 1, lett. f); consenso per le promozioni (lett. a)',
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
        text: 'Le decisioni su inviti, candidature e convocazioni le prende sempre una persona: non usiamo decisioni automatizzate.',
      },
    ],
  },
  {
    id: 'salute',
    title: 'I dati sulla salute',
    blocks: [
      {
        text: 'Le informazioni su patologie, disabilità, terapie, allergie e intolleranze sono dati particolari (art. 9). Trattiamo allo stesso modo le preferenze alimentari, perché possono dire qualcosa sulla salute o sulle convinzioni religiose o filosofiche. Senza il consenso esplicito il gestionale non salva queste risposte né, per le famiglie, i certificati medici e le diagnosi.',
      },
      {
        details: [
          {
            label: 'Famiglie',
            text: 'Il consenso si dà in «Dati della famiglia» o in «Componenti» e vale per tutto il nucleo. Il camp è pensato per chi ha un ragazzo o una ragazza con patologia o disabilità: senza il consenso i dati della famiglia non si possono confermare e non possiamo organizzare la partecipazione.',
          },
          {
            label: 'Staff e v-team',
            text: 'Il consenso si dà nella «Scheda personale». Chi non ha niente da segnalare può non darlo; chi ha allergie, intolleranze o altre esigenze di salute deve darlo, perché senza non possiamo tenerne conto e non possiamo inserirlo in una sessione. I certificati medici sono facoltativi: chi ne carica uno acconsente a farcelo conservare, e ritira il consenso eliminandolo da «Documenti».',
          },
          {
            label: 'Ritirare il consenso',
            text: 'Si può fare in ogni momento: le famiglie in «Componenti», staff e v-team nella «Scheda personale». Il gestionale cancella subito queste risposte e, per le famiglie, anche i file caricati come certificato medico o diagnosi; gli altri documenti si tolgono da «Documenti» e le esigenze per l’alloggio da «Dati della famiglia». Nel registro resta che il consenso è stato dato e ritirato e quali voci sono cambiate, non che cosa dicevano. Quello che abbiamo fatto prima del ritiro resta valido.',
          },
          {
            label: 'Chi le legge',
            text: 'Nel gestionale, la persona o la famiglia a cui si riferiscono e chi organizza il camp. I dettagli stanno in sezioni riservate: ogni volta che chi organizza il camp le apre, la lettura resta registrata. Fuori da lì chi organizza il camp vede l’età dei ragazzi e delle ragazze con patologia o disabilità, nell’elenco delle famiglie, e i certificati e le diagnosi, tra i documenti caricati: anche aprirli resta registrato. Può anche cercare le famiglie per tipo di patologia o disabilità, o per una risposta della scheda dei ragazzi e delle ragazze con patologia o disabilità (per esempio il livello di supporto), e scaricare l’elenco di quelle trovate: la ricerca e lo scaricamento restano registrati.',
          },
          {
            label: 'Durante la sessione',
            text: 'Chi segue la famiglia al camp (collaboratori, accompagnatori, personale medico e paramedico incaricati da noi) riceve solo le indicazioni che servono al suo compito. Le allergie non alimentari e le altre informazioni di staff e v-team le legge solo chi organizza il camp.',
          },
          {
            label: 'Chi prepara i pasti',
            text: 'Riceve, con il nome, le risposte alla domanda sulle allergie e intolleranze alimentari e a quella sulle preferenze alimentari. Delle famiglie riceve anche la selettività alimentare e tutto quello che è scritto nelle altre note da segnalare, ma non le altre risposte delle schede (per esempio a domande su altre allergie); dello staff e del v-team non riceve le allergie non alimentari e le altre informazioni.',
          },
          {
            label: 'Dove non compaiono',
            text: 'Nelle email, nella liberatoria e nella scheda personale da firmare. Gli elenchi delle famiglie da scaricare non le riportano, anche quando sono il risultato di una ricerca per tipo di patologia o disabilità o per una risposta della scheda.',
          },
          {
            label: 'Emergenze',
            text: 'Per proteggere la vita di una persona che non può dare il consenso possiamo comunicare queste informazioni a medici e soccorritori (art. 6, par. 1, lett. d, e art. 9, par. 2, lett. c).',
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
        details: Object.values(PHOTO_CHOICES),
      },
      {
        text: 'Il testo completo di ogni scelta è accanto alla domanda, e vale quello. La scelta fatta compare nella liberatoria da firmare, che raccoglie il consenso all’uso dell’immagine (art. 6, par. 1, lett. a, e art. 96 della legge 633/1941).',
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
            text: 'Ogni famiglia vede solo i propri dati, e così ogni persona dello staff e del v-team, salvo i nomi di cui parliamo qui sotto.',
          },
          {
            label: 'Chi organizza il camp',
            text: 'Le persone autorizzate dalla Fondazione, con un account da admin.',
          },
          {
            label: 'Chi è della stessa sessione',
            text: 'Le famiglie invitate o confermate e lo staff e il v-team che hanno accettato la convocazione leggono nel programma il nome di chi conduce le attività. Dopo la sessione ogni famiglia che ha partecipato ritrova chi ha seguito il suo gruppo.',
          },
          {
            label: 'Chi vede foto e video',
            text: 'Le altre famiglie della stessa sessione e chi segue i canali del camp, solo se la scelta della famiglia lo permette, come spiegato in «Foto e video».',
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
            text: 'Trattano i dati per nostro conto e secondo le nostre istruzioni (art. 28): Hetzner per il server e i file, Supabase per il database, Resend per le email, e chi sviluppa e mantiene il gestionale. Puoi chiederci l’elenco aggiornato.',
          },
          {
            label: 'WhatsApp',
            text: 'Se c’è un numero di cellulare possiamo scrivere anche su WhatsApp. Quei messaggi passano da WhatsApp (Meta), con le sue regole, e non restano nel gestionale.',
          },
          {
            label: 'Assicurazioni e autorità',
            text: 'Le assicurazioni, quando serve alle attività del camp; le autorità giudiziarie e gli altri enti pubblici, quando lo chiede la legge o serve a difendere un diritto.',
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
            text: 'Finché durano i rapporti con noi e nei cinque anni successivi, anche per considerare la richiesta nelle sessioni future. Se ci chiedi di chiudere l’account prima, cancelliamo quello che la legge non ci obbliga a tenere.',
          },
          {
            label: 'Dati sulla salute',
            text: 'Finché vale il consenso e mai oltre cinque anni dalla fine dei rapporti. Se il consenso viene ritirato li cancelliamo subito. I certificati medici di staff e v-team restano finché non vengono tolti da «Documenti», mai oltre lo stesso termine.',
          },
          {
            label: 'Candidature',
            text: 'Per la selezione e per le sessioni successive a cui potremmo chiamarti, al massimo per cinque anni dalla fine dei rapporti. Puoi chiederci di cancellare la tua anche prima.',
          },
          {
            label: 'Staff e v-team',
            text: 'Per tutta la collaborazione e nei cinque anni successivi, salvo i termini più lunghi degli obblighi fiscali, contabili e assicurativi.',
          },
          {
            label: 'Contratti, liberatorie e firme',
            text: 'Cinque anni dalla fine dei rapporti, salvo i termini più lunghi previsti dalla legge.',
          },
          {
            label: 'Foto e video',
            text: 'Finché la scelta della famiglia lo permette e mai oltre cinque anni dalla fine dei rapporti.',
          },
          {
            label: 'Questionari',
            text: 'Finché esiste l’account della famiglia: con l’account si cancellano anche le risposte.',
          },
          {
            label: 'Contatti',
            text: 'Finché restiamo in contatto e al massimo nei cinque anni successivi. Li togliamo prima se ce lo chiedi: nel registro delle azioni resta l’email, per dimostrare la cancellazione. Se hai chiesto di non ricevere messaggi, l’indirizzo resta in un elenco a parte, per non scriverti più.',
          },
          {
            label: 'Registro delle azioni ed email',
            text: 'Al massimo cinque anni dalla fine dei rapporti: servono alla sicurezza e a dimostrare cosa è successo.',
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
          'La connessione tra il tuo dispositivo e il gestionale è cifrata e le password non sono leggibili.',
          'Ognuno apre solo le pagine del suo ruolo, e il server lo controlla a ogni richiesta.',
          'I file non hanno un indirizzo pubblico: si aprono solo dopo l’accesso e con il permesso di vederli.',
          'I link di accesso e i codici di firma scadono e valgono una volta sola: nel gestionale ne resta solo un’impronta.',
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
      { text: 'In ogni momento puoi (articoli 7 e da 15 a 22):' },
      {
        list: [
          'sapere quali tuoi dati abbiamo e averne una copia, comprese le valutazioni e le note interne che ti riguardano;',
          'farli correggere o completare;',
          'farli cancellare, quando la legge non ci obbliga a tenerli;',
          'chiedere di limitarne l’uso;',
          'riceverli in un formato che puoi portare altrove;',
          'ritirare un consenso, senza effetti su quello che abbiamo fatto prima.',
        ],
      },
      {
        details: [
          {
            label: 'Diritto di opporti',
            text: 'Puoi opporti in ogni momento, per motivi legati alla tua situazione, all’uso dei dati che in «Perché li usiamo» si basa sull’interesse legittimo (art. 21). Alle comunicazioni promozionali, e ai messaggi che mandiamo ai contatti del camp, puoi opporti sempre, senza spiegare perché: basta il link in fondo all’email.',
          },
        ],
      },
      {
        text: 'Per i minori, questi diritti li esercita chi ne ha la responsabilità genitoriale o la tutela; per una persona adulta che non può farlo da sola, chi la rappresenta per legge.',
      },
      {
        details: [
          {
            label: 'Nel gestionale',
            text: 'Le famiglie correggono i dati in «Dati della famiglia», «Componenti» e «Il mio account», e tolgono da «Documenti» quelli che hanno caricato. Staff e v-team usano «Scheda personale», «Documenti» e «Il mio account»; finché la candidatura non è approvata c’è solo «Il mio account». Per l’email dell’account, il curriculum della candidatura e tutto il resto, scrivici.',
          },
          {
            label: 'Scrivendoci',
            text: 'Ai recapiti qui sotto, anche se non hai un account. Ti rispondiamo entro un mese (art. 12). Se serve, ti chiediamo di confermare chi sei.',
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
