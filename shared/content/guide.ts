import {
  DAY_FAMILY_KM,
  EMAIL_ACCESS_RESERVE,
  EMAIL_DAILY_LIMIT,
  EMAIL_ORDINARY_LIMIT,
  MAX_UPLOAD_BYTES,
  type UserRole,
} from '#shared/utils/constants'
import { formatBytes, linkValidity } from '#shared/utils/format'
import { ACCOUNT_ITEM, PRIVACY_ITEM } from '#shared/utils/nav'

// The guide of each role (/guida): what each section of the menu is for, the common tasks step by step and
// the frequent questions. Plain words for people who are not at ease with a computer: one action per step,
// button names in «» exactly as the pages show them. When a flow changes (docs/spec.md), change its text here.

interface GuideHowTo {
  title: string
  steps: string[]
}

interface GuideFaq {
  question: string
  answer: string
}

interface Guide {
  intro: string
  /** What each page of the menu (`navFor`) and the account page are for, by path; the page shows them in the menu's order. */
  areas: Record<string, string>
  howTos: GuideHowTo[]
  faqs: GuideFaq[]
}

const INTRO =
  'Qui trovi a cosa serve ogni parte del gestionale, come fare le cose più comuni e le risposte alle domande che ci fate più spesso.'

/** The pages every role has. */
const COMMON_AREAS = {
  [PRIVACY_ITEM.to]: 'Quali dati raccogliamo, a cosa servono, chi li vede e come farli correggere o cancellare.',
  [ACCOUNT_ITEM.to]: 'Il tuo nome, il telefono e la password. Lo apri premendo il tuo nome, in fondo al menu.',
}

const SIGN_DOCUMENT: GuideHowTo = {
  title: 'Firmare un documento',
  steps: [
    'Apri «Documenti»: sotto «Da firmare» trovi i documenti che ti chiediamo di firmare. Ti avvisiamo anche via email.',
    'Apri il documento e leggilo fino in fondo.',
    'Spunta «Ho letto il documento e lo accetto» e scrivi il tuo nome e cognome.',
    'Premi «Invia il codice»: ti arriva un’email con un codice di 6 cifre, valido 10 minuti.',
    'Scrivi il codice e premi «Firma il documento».',
    'Fatto. La copia firmata la ritrovi quando vuoi in «Documenti», sotto «Già firmati», con «Copia firmata».',
  ],
}

const READ_RESOURCE: GuideHowTo = {
  title: 'Leggere una risorsa',
  steps: [
    'Apri «Risorse»: sotto «Da consultare» trovi i documenti e i link sempre a disposizione, e li apri quando vuoi.',
    'Sotto «Da leggere e accettare» ci sono quelli che ti chiediamo di leggere: apri il documento o il link con il suo pulsante.',
    'Quando hai finito spunta la casella e premi «Conferma la lettura». Se è da firmare, firmi con il codice che ricevi via email.',
  ],
}

const PASSWORD: GuideFaq = {
  question: 'Non ricordo la password',
  answer: `Nella pagina di accesso premi «Password dimenticata?» e scrivi la tua email: ti mandiamo un link per sceglierne una nuova. Il link vale ${linkValidity('reset_password')}.`,
}

const NO_EMAIL: GuideFaq = {
  question: 'Non mi è arrivata l’email',
  answer:
    'Aspetta qualche minuto e guarda anche nella cartella della posta indesiderata (spam). Se non c’è, scrivici: controlliamo l’indirizzo e te la mandiamo di nuovo.',
}

const CHANGE_ACCOUNT: GuideFaq = {
  question: 'Come cambio il telefono o la password?',
  answer:
    'Premi il tuo nome in fondo al menu e apri «Il mio account». L’email non si cambia da lì: scrivici e la cambiamo noi.',
}

const CODE: GuideFaq = {
  question: 'Il codice per la firma non funziona',
  answer:
    'Il codice vale 10 minuti e puoi sbagliarlo al massimo 5 volte. Se è scaduto premi «Invia un nuovo codice», che si può usare un minuto dopo l’ultimo: vale solo il codice più recente.',
}

export const GUIDES: Record<UserRole, Guide> = {
  family: {
    intro: INTRO,
    areas: {
      '/famiglia': 'La tua pagina iniziale: ti dice cosa resta da fare e ti porta dove serve.',
      '/famiglia/sessioni':
        'Le sessioni a cui la tua famiglia è invitata: qui confermi la partecipazione o rinunci, apri il programma della settimana e, dopo il camp, rispondi al questionario. In fondo trovi le sessioni passate.',
      '/famiglia/profilo':
        'I dati della famiglia: cognome, telefono, residenza, quante persone siete e le domande del camp. È la prima cosa da compilare.',
      '/famiglia/membri':
        'Una scheda per ogni persona della famiglia: nome, data di nascita, parentela, informazioni utili come allergie e alimentazione, e il documento di identità.',
      '/famiglia/documenti':
        'I documenti da firmare, come la liberatoria, e il documento d’identità di ogni persona della famiglia, che carichi tu.',
      '/famiglia/risorse':
        'I documenti e i link che ti chiediamo di leggere e accettare, come il regolamento, e quelli da consultare.',
      ...COMMON_AREAS,
    },
    howTos: [
      {
        title: 'I primi passi dopo la registrazione',
        steps: [
          'Apri «Dati della famiglia» e compila tutto: cognome, telefono, residenza, quante persone siete e le domande del camp.',
          'Per i ragazzi e le ragazze con patologie o disabilità scrivi il nome e spunta «Acconsento al trattamento dei dati sulla salute dei componenti della mia famiglia»: senza il consenso i dati non si possono confermare.',
          'Premi «Conferma i dati». Il gestionale prepara una scheda per ogni persona che hai indicato.',
          'Apri «Componenti» e completa ogni scheda con «Compila»: nome, cognome, data di nascita, genere, parentela, luogo di nascita e codice fiscale. «Compila» resta finché una scheda ha domande a cui rispondere, anche la tua.',
          'In ogni scheda carica il documento di identità con «Carica il documento di identità».',
          'Quando le schede sono complete, in «Documenti» trovi le liberatorie: firma la tua e quelle di chi firmi tu (vedi «Firmare un documento»). Gli altri adulti firmano la loro con il link che arriva all’email della loro scheda.',
        ],
      },
      {
        title: 'Rispondere all’invito a una sessione',
        steps: [
          'Quando ti invitiamo a una sessione ricevi un’email, e la sessione compare nella Home e in «Sessioni».',
          'Se ci sarete premi «Conferma la partecipazione». Se non potete premi «Rinuncia al posto»: se vuoi, scrivi il motivo.',
          'Rispondi entro la data scritta nell’invito.',
          'Quando la sessione è confermata ricevi un’altra email. Il programma lo trovi nella sessione, con «Il programma della settimana».',
        ],
      },
      SIGN_DOCUMENT,
      READ_RESOURCE,
      {
        title: 'Rispondere al questionario di fine sessione',
        steps: [
          'Finito il camp ricevi un’email, e in «Sessioni» trovi «Rispondi al questionario».',
          'Dai un voto da 1 a 5 alle attività e ai servizi, poi scrivi cosa ti è piaciuto e cosa cambieresti. Puoi saltare le domande che vuoi, ma serve almeno un voto o una risposta.',
          'Premi «Invia le risposte». Ci arrivano senza il nome della famiglia e non si possono più cambiare.',
        ],
      },
    ],
    faqs: [
      PASSWORD,
      NO_EMAIL,
      {
        question: 'Perché non vedo nessuna sessione?',
        answer:
          'Una sessione compare solo quando ti invitiamo. Quando succede ricevi un’email e la trovi nella Home e in «Sessioni».',
      },
      {
        question: 'Cosa vuol dire essere in lista di riserva?',
        answer:
          'Che i posti della sessione sono tutti presi. Se se ne libera uno ti chiamiamo noi: ricevi un’email con l’invito e rispondi come sempre da «Sessioni».',
      },
      {
        question: 'Posso cambiare i dati della famiglia dopo averli confermati?',
        answer:
          'Sì, quando vuoi: apri «Dati della famiglia», correggi e premi «Salva le modifiche». Se cambia un dato scritto nelle liberatorie (una persona, un nome, l’indirizzo, un telefono, i contatti per le emergenze, la scelta sulle foto), anche dalla pagina del tuo account, le liberatorie interessate si rifanno e vanno firmate. Se sono già firmate e la modifica la fai tu, ti chiediamo prima cosa preferisci: mantenere le firme, e restano valide con i dati di quando le hai firmate, oppure firmarle di nuovo con i dati nuovi.',
      },
      {
        question: 'Chi firma la liberatoria degli altri adulti della famiglia?',
        answer:
          'La firmano loro, senza account: nella loro scheda scrivi email e telefono e, quando la scheda è completa, ricevono un’email con il link per leggerla e firmarla. In «Documenti», sotto «Chi firma da sé», vedi a che punto sono e puoi mandare di nuovo il link. Tu firmi la liberatoria dei minori e di chi segui come tutore o amministratore di sostegno.',
      },
      {
        question: 'Come cambio la persona di riferimento o il tipo di una scheda?',
        answer:
          'La persona di riferimento la indichiamo noi, di solito è chi ha creato l’account: per cambiarla scrivici. Il tipo di scheda (adulto, ragazzo o ragazza con patologie o senza) si sceglie quando aggiungi una persona e poi non cambia: se è sbagliato, rimuovi la scheda in «Componenti» e aggiungi di nuovo la persona.',
      },
      {
        question: 'Chi vede le informazioni sulla salute?',
        answer:
          'Tu e chi organizza il camp. Per i pasti, allergie, intolleranze, alimentazione, selettività alimentare e le note delle informazioni utili arrivano con il nome anche a chi cucina, e chi vi segue durante la sessione riceve solo le indicazioni che servono al suo compito. Serve il tuo consenso: lo dai in «Dati della famiglia» e puoi ritirarlo in «Componenti», e in quel caso le cancelliamo.',
      },
      {
        question: 'Quali documenti posso caricare?',
        answer: `Il documento d’identità di ogni persona della famiglia, carta d’identità o patente, in PDF, JPG o PNG fino a ${formatBytes(MAX_UPLOAD_BYTES)}. Certificati e diagnosi non li chiediamo.`,
      },
      {
        question: 'Dove vedo l’alloggio e il gruppo della mia famiglia?',
        answer:
          'Li organizziamo noi. Quando lo schema degli alloggi è pronto, in «Sessioni» trovi il tuo alloggio nella scheda della sessione, con le foto. Il gruppo non compare prima della sessione: finita la sessione ritrovi gruppo e alloggio nelle sessioni passate, in fondo a «Sessioni».',
      },
      CHANGE_ACCOUNT,
      CODE,
    ],
  },

  staff: {
    intro: `${INTRO} Vale per lo staff e per il v-team.`,
    areas: {
      '/staff': 'La tua pagina iniziale: ti dice a che punto è la candidatura e cosa resta da fare.',
      '/staff/scheda':
        'I tuoi dati per il camp: nascita, codice fiscale, residenza, taglia della maglietta, formula contrattuale (per lo staff), allergie e alimentazione. Quando è completa la firmi.',
      '/staff/disponibilita':
        'Le sessioni in programma: per ognuna attivi «Sono disponibile» se puoi esserci per tutta la sessione, poi confermi le tue preferenze.',
      '/staff/convocazioni': 'Le convocazioni a cui devi ancora rispondere: le accetti o le rifiuti.',
      '/staff/sessioni': 'Le sessioni che hai accettato, con il programma della settimana, e quelle già fatte.',
      '/staff/documenti':
        'I documenti obbligatori (CV e documento d’identità), quelli da firmare, come la tua scheda o il contratto di una sessione, e quelli che carichi tu, tutti in PDF.',
      '/staff/formazione':
        'Le formazioni che proponiamo, con la data indicativa quando c’è: spunta quelle che ti interessano, ogni spunta si salva da sola.',
      '/staff/risorse':
        'I documenti e i link che ti chiediamo di leggere e accettare, come il regolamento, e quelli da consultare.',
      ...COMMON_AREAS,
    },
    howTos: [
      {
        title: 'Dalla candidatura all’approvazione',
        steps: [
          'Ti candidi dalla pagina «Candidati» con i tuoi dati e il CV in PDF.',
          'Apri l’email che ti mandiamo e premi il link per confermare l’indirizzo: da quel momento la candidatura è inviata.',
          'Se la Home ti chiede il CV, caricalo da lì con «Invia il CV»: senza CV la candidatura non parte.',
          'Finché la candidatura non è approvata vedi solo la Home. Ti scriviamo noi quando abbiamo deciso.',
        ],
      },
      {
        title: 'Completare e firmare la scheda personale',
        steps: [
          'Apri «Scheda personale», compila i dati anagrafici e rispondi alle domande: quelle con l’asterisco sono obbligatorie. Staff e v-team hanno ognuno le sue.',
          'Se hai allergie, intolleranze, preferenze alimentari o altre esigenze di salute, indicale e spunta il consenso: restano riservate, ma senza non possiamo inserirti in una sessione.',
          'Premi «Salva la scheda».',
          'Il gestionale prepara la scheda in PDF: premi «Leggi e firma» e firmala con il codice che ti arriva via email. Se vedi «Prepara il PDF da firmare», premilo prima.',
          'Se poi cambi la scheda, il nome o il telefono, la scheda si rifà e va firmata di nuovo.',
        ],
      },
      {
        title: 'Caricare il CV e il documento d’identità',
        steps: [
          'Apri «Documenti»: in alto, sotto «Documenti obbligatori», trovi il CV e il documento d’identità.',
          'Il CV mandato con la candidatura vale già. Se ne hai uno più recente premi «Carica una versione aggiornata».',
          `Per il documento d’identità premi «Carica il file» e scegli un PDF con fronte e retro, fino a ${formatBytes(MAX_UPLOAD_BYTES)}. Una foto non vale.`,
          'Finché manca qualcosa, la Home te lo ricorda.',
        ],
      },
      {
        title: 'Dare la disponibilità',
        steps: [
          'Apri «Disponibilità»: trovi le sessioni che non sono ancora iniziate.',
          'Attiva «Sono disponibile» per ogni sessione in cui puoi esserci. Vale per tutta la sessione, non per una parte.',
          'Ogni risposta si salva da sola. Quando hai finito premi «Conferma le preferenze»: da quel momento non si possono più cambiare.',
          'Se devi cambiarle premi «Chiedi il reset». Quando riapriamo la disponibilità ricevi un’email.',
        ],
      },
      {
        title: 'Rispondere a una convocazione',
        steps: [
          'Quando ti convochiamo ricevi un’email e la convocazione compare in «Convocazioni».',
          'Se ci sarai premi «Accetta la convocazione» e conferma. Se non puoi premi «Rifiuta»: se vuoi, scrivi il motivo.',
          'Se la sessione ha un contratto, dopo aver accettato lo trovi in «Documenti» da firmare. La convocazione è confermata quando l’hai firmato.',
          'Le sessioni accettate le ritrovi in «Sessioni», con il programma della settimana.',
        ],
      },
      SIGN_DOCUMENT,
      READ_RESOURCE,
    ],
    faqs: [
      PASSWORD,
      NO_EMAIL,
      {
        question: 'Perché vedo solo la Home?',
        answer:
          'Le altre sezioni si aprono quando la candidatura è approvata. Fino ad allora la Home ti dice a che punto è.',
      },
      {
        question: 'Se dico «Sono disponibile» vuol dire che mi avete convocato?',
        answer:
          'No. È una preferenza: non è una convocazione e non ti impegna. La convocazione arriva a parte, con un’email.',
      },
      {
        question: 'Ho confermato le preferenze e voglio cambiarle',
        answer:
          'In «Disponibilità» premi «Chiedi il reset». Quando riapriamo la disponibilità ricevi un’email: cambi le risposte e le confermi di nuovo.',
      },
      {
        question: 'Posso esserci solo per una parte della sessione?',
        answer: 'No, «Sono disponibile» vale per tutta la sessione. Per un caso particolare scrivici.',
      },
      {
        question: 'Dove trovo il programma della settimana?',
        answer: 'In «Sessioni», nella sessione che hai accettato.',
      },
      {
        question: 'Si vede quando apro una risorsa?',
        answer: 'Sì. Chi organizza il camp vede chi ha aperto ogni risorsa e quando.',
      },
      {
        question: 'Chi vede le mie allergie e le mie note?',
        answer:
          'Allergie, intolleranze e preferenze alimentari arrivano con il tuo nome a chi prepara i pasti. Le allergie non alimentari e le altre informazioni le leggono solo gli organizzatori del camp. Le indichi solo con il consenso; per ritirarlo premi «Cancella queste informazioni e ritira il consenso».',
      },
      CHANGE_ACCOUNT,
      CODE,
    ],
  },

  admin: {
    intro:
      'A cosa serve ogni sezione, come si fanno le cose più comuni e le risposte alle domande che tornano più spesso.',
    areas: {
      '/admin':
        'La prossima sessione, i numeri che chiedono un’azione e la lista «Da fare», con un link a dove si fa ogni cosa.',
      '/admin/sessioni':
        'Le sessioni dell’anno. Dentro ognuna, una scheda per famiglie, alloggi, gruppi, mensa, staff, v-team, programma, risorse e comunicazioni.',
      '/admin/programma':
        'La settimana tipo dell’anno, blocco per blocco. Ogni sessione usa quella del suo anno, a meno che non abbia una copia sua.',
      '/admin/alloggi': 'I posti letto del camp: li inserisci una volta e li assegni in ogni sessione.',
      '/admin/famiglie':
        'Tutte le famiglie con i loro dati, le schede e i documenti. Da qui modifichi anche il testo della liberatoria.',
      '/admin/staff': 'Le persone dello staff: candidature da valutare, schede, ruoli, valutazione e disponibilità.',
      '/admin/v-team': 'Come lo staff, per i volontari del v-team.',
      '/admin/moduli':
        'Le domande che compilano famiglie, staff e v-team, un modulo per ognuno: da qui le aggiungi, le togli e le cambi.',
      '/admin/formazione':
        'Le formazioni che proponi a staff e v-team, con una data indicativa se vuoi, e chi è interessato a ognuna.',
      '/admin/risorse':
        'PDF e link per staff, v-team e famiglie: scegli chi li vede, li assegni da firmare o da leggere e guardi chi li ha aperti.',
      '/admin/comunicazioni':
        'Le email a famiglie e staff, i modelli da cui partire e il registro di tutte le email partite.',
      '/admin/anagrafica':
        'Tutti i contatti del camp, con o senza account: li importi da un elenco, li dividi in gruppi ed esporti il CSV.',
      '/admin/feedback': 'Cosa hanno detto le famiglie a fine sessione: voti, commenti e staff.',
      '/admin/utenti':
        'Gli account: inviti una persona, mandi di nuovo un invito o il link per la password, scegli le aree di chi è nell’amministrazione, elimini un account e, se serve, lo ripristini.',
      ...COMMON_AREAS,
    },
    howTos: [
      {
        title: 'Portare una sessione dalla bozza alla fine',
        steps: [
          'In «Sessioni» apri la sessione, o creala con «Nuova sessione». Parte in bozza: nessuno riceve nulla.',
          'Nella scheda «Famiglie» aggiungi le titolari, fino ai posti della sessione, e le riserve.',
          'Premi «Apri gli inviti»: le titolari ricevono l’invito, le riserve l’avviso di essere in lista. Prima di inviare ti dice quante email partono.',
          'Segui le risposte. Una risposta arrivata al telefono la segni con «Registra la risposta». Se si libera un posto, premi «Chiama la riserva».',
          'Premi «Conferma la sessione»: le famiglie confermate ricevono la conferma definitiva.',
          'Finito il camp premi «Segna come conclusa»: le famiglie ricevono il questionario. Non si torna indietro.',
        ],
      },
      {
        title: 'Valutare una candidatura',
        steps: [
          'La Panoramica ti dice quante candidature aspettano, per lo staff e per il v-team.',
          'Apri la persona da «Staff» o «V-team»: il CV è in «Documenti personali».',
          'In «Stato» premi «Approva la candidatura» o «Non selezionare»: approvata, la persona entra nell’area staff. Le note interne la persona non le vede mai.',
          'L’email con l’esito parte da sola appena approvi o non selezioni la candidatura, anche con «Approva le selezionate». Il testo lo cambi in Comunicazioni › Automatiche.',
        ],
      },
      {
        title: 'Convocare staff e v-team',
        steps: [
          'Nella sessione apri la scheda «Staff» o «V-team» e premi «Aggiungi persone»: ti propone chi ha indicato la disponibilità per quella sessione.',
          'Dai a ognuno il ruolo nella sessione: il coordinatore è dello staff, il v-team ha i suoi ruoli e può non averne.',
          'Seleziona le persone e premi «Invia la convocazione»: ricevono un’email e rispondono dal loro account.',
          'Se la sessione ha un contratto, chi accetta lo riceve da firmare. La convocazione è confermata quando l’ha firmato.',
        ],
      },
      {
        title: 'Far firmare un documento',
        steps: [
          'In «Risorse» premi «Aggiungi una risorsa», carica il PDF e scegli chi lo vede e «Da firmare».',
          'Premi «Assegna»: a persone scelte, a tutte le famiglie, a staff e v-team o a uno solo dei due, o alle famiglie o allo staff di una sessione.',
          'Ognuno riceve un’email e firma dal suo account con un codice.',
          'Nella pagina della risorsa vedi chi ha firmato, mandi i promemoria e scarichi le copie firmate.',
        ],
      },
      {
        title: 'Condividere un PDF o un link con staff, v-team o famiglie',
        steps: [
          'In «Risorse» premi «Aggiungi una risorsa» e scegli se è un PDF o un link.',
          'Sotto «Chi la vede» scegli «Staff e v-team», «Solo staff», «Solo v-team (volontari)» o «Solo famiglie»: la trovano subito nelle loro «Risorse», da consultare.',
          'Per chiedere a tutti di leggerla, nella sua pagina premi «Cambia» accanto a «Chi la vede» e scegli «Da leggere e accettare»: prima di inviare ti dice quante email partono.',
          'Nella stessa pagina, sotto «Visualizzazioni», vedi chi l’ha aperta, quando e quante volte, e chi ancora non l’ha fatto. Per una risorsa da firmare o da leggere premi prima «Mostra chi l’ha aperta».',
          'Le liberatorie e le schede personali le trovi in «Risorse», nel link «Liberatorie e schede personali», e nella pagina di ogni famiglia o persona.',
        ],
      },
      {
        title: 'Alloggi, gruppi e mensa di una sessione',
        steps: [
          `Alloggi: inserisci una volta i posti letto in «Alloggi», con le foto di ogni alloggio. Nella scheda «Alloggi» della sessione dai un alloggio a ogni famiglia e alle persone dello staff: per ogni famiglia trovi quello consigliato, fra i liberi, in base alle persone e alle esigenze che ha indicato, e chi abita entro ${DAY_FAMILY_KM} km è segnata come diurna; «Genera PDF dello schema» lo prepara da stampare. Quando lo schema è definitivo accendi «Mostra l’alloggio alle famiglie»: ognuna vede il suo, con le foto, senza email.`,
          'Gruppi: nella scheda «Gruppi», «Dividi le famiglie senza gruppo» le distribuisce fra Giallo, Rosso e Blu. Poi le sposti trascinandole e scegli chi guida ogni gruppo.',
          'Mensa: la scheda «Mensa» conta i pasti e raccoglie allergie e alimentazione. «Genera PDF per il fornitore» prepara il foglio per chi cucina.',
        ],
      },
      {
        title: 'Scrivere a famiglie o staff',
        steps: [
          'In «Comunicazioni» premi «Scrivi un messaggio».',
          'Scegli a chi: i contatti dell’anagrafica (gruppi, tipi o singole persone), le famiglie o lo staff di una sessione. Per scrivere a un gruppo puoi partire anche da «Anagrafica»: «Gruppi», poi la matita accanto al nome.',
          'Scrivi oggetto e testo, oppure «Parti da un modello». La barra sopra il testo mette grassetto, corsivo, sottolineato, titoli, elenchi e link. {nome} diventa il nome di chi riceve; con una sessione anche {sessione} e {date}.',
          'Guarda l’anteprima e invia: prima ti dice quante persone ricevono l’email. I messaggi ai contatti hanno in fondo il link per non riceverne più: chi lo usa compare in «Anagrafica» con «Non vuole messaggi» e non riceve i successivi.',
        ],
      },
      {
        title: 'Importare un elenco di contatti',
        steps: [
          'In Excel o Google Fogli seleziona le colonne con nome, cognome, email ed eventualmente il tipo, titoli compresi, e copiale.',
          'In «Anagrafica» premi «Importa un elenco» e incolla, oppure premi «Scegli un file CSV».',
          'Controlla le prime righe e quelle lasciate fuori, con il motivo. Scegli il tipo per chi non ce l’ha e, se vuoi, i gruppi.',
          'Premi «Importa»: un’email già in anagrafica non entra due volte. Non parte nessuna email.',
        ],
      },
      {
        title: 'Mandare un elenco di famiglie, staff o v-team',
        steps: [
          'In «Famiglie», «Staff» o «V-team» scegli i filtri: per esempio la regione Toscana.',
          'Premi «Esporta» e scegli «Excel», per lavorarci in un foglio di calcolo, o «PDF», da stampare o inviare.',
          'Il file ha le persone dell’elenco con i contatti, mai i dati sanitari, la valutazione o le note interne. Ogni esportazione resta registrata.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Perché una famiglia non vede la sessione?',
        answer:
          'Una famiglia vede una sessione solo dopo l’invito. In bozza non parte nulla: gli inviti partono con «Apri gli inviti», o subito se aggiungi la famiglia a una sessione con gli inviti già aperti.',
      },
      {
        question: 'Una persona dello staff vuole cambiare la disponibilità',
        answer:
          'Dalla sua pagina premi «Riapri la disponibilità». Le sue risposte restano, le può cambiare e confermare di nuovo, e riceve un’email.',
      },
      {
        question: 'Perché un’email non è ancora partita?',
        answer: `Al giorno partono al massimo ${EMAIL_DAILY_LIMIT} email. Di giorno le email normali partono subito fino a ${EMAIL_ORDINARY_LIMIT}: le altre ${EMAIL_ACCESS_RESERVE} sono tenute per i link di accesso e i codici, che servono a famiglie e staff per entrare e firmare. Quelle in più, e i messaggi ai contatti dell’anagrafica, restano in coda e partono da sole alle 23:59 con le email avanzate dalla giornata. Un link di accesso che non trova posto parte appena riparte il conteggio, di notte, con un link nuovo. Il registro in «Comunicazioni» dice lo stato di ogni email.`,
      },
      {
        question: 'Chi vede i dati sulla salute?',
        answer:
          'Nel gestionale solo l’amministrazione, oltre alla famiglia o alla persona interessata: quelli delle famiglie chi ha l’area Generale o Famiglie, quelli di staff e v-team solo chi ha l’area Generale. Le risposte sulla salute si leggono nella pagina della famiglia, in quella di ogni persona dello staff e nella scheda «Mensa» della sessione, che Famiglie vede intera, con le allergie alimentari e le diete di staff e v-team; ogni volta la lettura resta registrata, come quando apri un certificato o una diagnosi. L’elenco delle famiglie mostra solo le età dei ragazzi con patologia o disabilità, l’Excel e il PDF dell’elenco nemmeno quelle. Il PDF e il CSV della mensa riportano le esigenze alimentari con i nomi: mandali solo a chi deve averli, e così i certificati caricati dalle famiglie.',
      },
      {
        question: 'Perché non vedo alcune pagine o alcuni pulsanti?',
        answer:
          'Ognuno lavora nelle sue aree: Generale, Famiglie, V-team, Formazione. Il menu e le pagine mostrano solo quello che le tue aree vedono e fanno; le trovi in «Il mio account». Una persona, una risorsa o un messaggio di un’altra area risulta «non trovato». Le aree le cambia chi ha l’area Generale, da «Utenti» con «Cambia le aree».',
      },
      {
        question: 'Come vedo chi ha aperto una risorsa?',
        answer:
          'Nella sua pagina, sotto «Visualizzazioni»: persona per persona, con la prima e l’ultima volta, oppure tutte le aperture in ordine di tempo. Sotto «Chi manca» trovi chi non l’ha ancora aperta. Per una risorsa da firmare o da leggere premi prima «Mostra chi l’ha aperta». Le aperture dell’amministrazione non contano.',
      },
      {
        question: 'Se cambio chi vede una risorsa, cosa succede?',
        answer:
          'Chi non la vede più non la trova nelle sue «Risorse» e non la può aprire nemmeno con il link. Se era «Da leggere e accettare», le sue richieste ancora aperte vengono annullate senza email; chi l’aveva già firmata o letta la conserva tra i suoi documenti.',
      },
      {
        question: 'Come trovo chi ha un attestato, o chi ha dato una certa risposta nella scheda?',
        answer:
          'In «Staff» o in «V-team», sotto «Risposta della scheda», scegli la domanda (per esempio «Hai l’attestato HACCP?») e poi la risposta: «Sì» o «No»; per una scelta, un’opzione oppure «Senza» quell’opzione, cioè chi ha risposto senza sceglierla; per ogni domanda, «Ha risposto» o «Non ha risposto». «Non ha risposto» conta solo chi la domanda la vede: chi è approvato e, se la domanda ha una condizione, chi la soddisfa. Così, se «Carica qui l’attestato» compare solo a chi risponde «Sì», con «Non ha risposto» trovi chi ha l’attestato e non l’ha ancora caricato. Si combina con gli altri filtri, l’elenco dice quante persone corrispondono e «Esporta» scarica le stesse. Le domande sulla salute non sono tra quelle da scegliere.',
      },
      {
        question: 'Come cambio la scheda personale di staff e v-team?',
        answer:
          'Staff e v-team hanno due moduli diversi: li trovi in «Moduli» con quelli delle famiglie, oppure da «Staff» o da «V-team» con «Modulo della scheda». Aggiungi e riordini le domande, anche con condizioni, e sotto «Campi fissi» decidi per nascita, codice fiscale e residenza se sono obbligatori, facoltativi o da non chiedere. Le domande sulla salute stanno nell’ultima sezione, sempre facoltative e dietro il consenso; le altre risposte finiscono nel PDF della scheda da firmare.',
      },
      {
        question: 'Come cambio le domande che le famiglie compilano?',
        answer:
          'Apri «Moduli» e scegli: dati della famiglia, una delle tre schede dei componenti (persona adulta, ragazzi/e con esigenze specifiche, fratelli/sorelle) o questionario di fine sessione. Ogni scheda ha le sue domande: cambiarne una non cambia le altre, e la famiglia sceglie quale compilare all’inizio. Aggiungi, togli e riordini domande e sezioni, cambi testi, opzioni e tipo di risposta, e nell’anteprima provi a rispondere come una famiglia. I dati sulla salute vanno solo nelle schede dei componenti, che chiedono il consenso.',
      },
      {
        question: 'Come spiego meglio le opzioni di una domanda?',
        answer:
          'Nel menu di ogni opzione premi «Aggiungi una spiegazione»: la famiglia la legge sotto l’opzione. Con «Link sotto la domanda» metti anche un rimando, per esempio «Per maggiori info, clicca qui» all’informativa (/privacy) o a una pagina del sito.',
      },
      {
        question: 'Come chiedo qualcosa solo a chi ha dato una certa risposta?',
        answer:
          'Nel modulo apri il menu della domanda e premi «Aggiungi una domanda collegata», oppure, nelle opzioni, «Se la scelgono, chiedi altro». Puoi mostrare solo in certi casi anche una sezione intera o una singola opzione: la condizione legge le domande che vengono prima.',
      },
      {
        question: 'In un menu a tendina si possono scegliere più risposte?',
        answer:
          'Sì: nella domanda scegli «Menu a tendina» come tipo di risposta e, sotto «Quante risposte», «Più risposte». Con «Minimo» e «Massimo» decidi quante se ne possono scegliere.',
      },
      {
        question: 'Salvando il modulo leggo che una domanda riparte da capo: che vuol dire?',
        answer:
          'Che le hai cambiato tipo di risposta e le risposte già date non si leggono nel nuovo, per esempio da testo a menu a tendina. Chi aveva risposto risponde di nuovo; le risposte di prima restano nella scheda della famiglia, o nella pagina della persona dello staff, sotto «Domande non più nel modulo». Se rimetti il tipo di prima, prima di salvare, la domanda torna com’era.',
      },
      {
        question: 'Posso rendere obbligatoria una domanda collegata?',
        answer:
          'Sì: spunta «Risposta obbligatoria quando compare» nella domanda, oppure apri il suo menu e premi «Rendi obbligatoria». Vale solo per chi la vede: se la risposta da cui dipende è un’altra, non si chiede. Nell’anteprima, «Prova a salvare» ti mostra cosa manca.',
      },
      {
        question: 'Come chiedo un documento, per esempio un attestato?',
        answer:
          'Nelle schede dei componenti, dello staff o del v-team aggiungi una domanda con il tipo di risposta «Caricamento di un file» e scegli il tipo di documento: attestato o titolo, documento d’identità, altro. Per chiederlo solo a chi ce l’ha, crea prima «Hai l’attestato HACCP?» (Sì o no) e dal suo menu premi «Aggiungi una domanda collegata». Il file finisce tra i Documenti della persona con la domanda come titolo, e lo apri dalla sua scheda; nel PDF della scheda di staff e v-team c’è il nome del file. Nelle schede dei componenti serve il consenso ai dati sulla salute, come per le altre risposte, e ogni apertura resta registrata. Non si chiede nei dati della famiglia, nel questionario né tra i dati sulla salute dello staff.',
      },
      {
        question: 'Come cambio il testo della liberatoria?',
        answer:
          'Da «Famiglie» apri «Liberatoria». Il nuovo testo vale per le liberatorie che si rifanno da lì in poi; per farle firmare tutte di nuovo usa «Chiedi la firma sul nuovo testo».',
      },
      {
        question: 'Una persona non riesce a entrare',
        answer:
          'In «Utenti» cercala e, dal menu della riga, mandale di nuovo l’invito o il link per la password. Se l’account è stato eliminato, lo trovi con «Mostra gli eliminati» e lo ripristini da lì.',
      },
      {
        question: 'Come elimino un account?',
        answer:
          'Con «Elimina l’account», dal menu della sua riga in «Utenti» o dalla pagina della famiglia o della persona. Prima ti dice cosa succede: se a suo nome non ci sono sessioni, firme o documenti, l’account si cancella del tutto; altrimenti sparisce da elenchi, scelte e destinatari e i dati restano per i cinque anni dell’informativa. Gli account eliminati li trovi in «Utenti» con «Mostra gli eliminati», dove puoi ripristinarli.',
      },
      {
        question: 'Posso tornare indietro dopo aver concluso o annullato una sessione?',
        answer: 'No. «Segna come conclusa» e «Annulla la sessione» sono definitivi, e prima di farlo te lo chiede.',
      },
    ],
  },
}
