// The two releases of the Fondazione Vanni Longo as it wrote them (02/12/2026, «Liberatoria
// genitori-tutori-maggiorenni.pdf» and «Liberatoria ragazzi.pdf»): what the families sign until the administration
// saves its own text. One builder for both, the words of the form for minors where they differ. Formatted text
// (shared/utils/rich-text.ts) with the fields of shared/content/release.ts.
import { RELEASE_KINDS, type ReleaseKind } from '../utils/constants'
import { cleanRichText } from '../utils/rich-text'

const h2 = (text: string) => `<h2>${text}</h2>`
const h3 = (text: string) => `<h3>${text}</h3>`
const p = (text: string) => `<p>${text}</p>`
const ul = (...items: string[]) => `<ul>${items.map(item => `<li><p>${item}</p></li>`).join('')}</ul>`

const IMAGE_LAW =
  'Ai sensi degli artt. 10 Codice Civile e 96-97 Legge 22 aprile 1941 n. 633 sul diritto d’autore, autorizzo Fondazione Vanni Longo ETS all’utilizzo gratuito della mia immagine, ripresa durante le attività,'

/** The texts the families sign until the camp saves its own, as the editor keeps them. */
export const DEFAULT_RELEASE_TEXTS = Object.fromEntries(
  RELEASE_KINDS.map(kind => [kind, cleanRichText(foundationRelease(kind))]),
) as Record<ReleaseKind, string>

function foundationRelease(kind: ReleaseKind): string {
  const minor = kind === 'guardian'
  /** The words of the form for adults, or those of the form for minors. */
  const m = (adult: string, guardian: string) => (minor ? guardian : adult)
  const who = m('del richiedente', 'del minore')
  return [
    h2(
      `Autorizzazione alla partecipazione, dichiarazione di consapevolezza, manleva, privacy e utilizzo dell’immagine${m('', ' del minore')}`,
    ),
    p(
      m(
        '<strong>Modulo per maggiorenni</strong>, compilazione a cura del diretto interessato.',
        '<strong>Modulo per minori</strong>, compilazione a cura di un genitore/tutore/esercente la responsabilità genitoriale.',
      ),
    ),
    h3(m('Dati del soggetto', 'Dati del genitore/tutore')),
    p('{firmatario}'),
    ...(minor
      ? [p('in qualità di genitore/tutore/esercente la responsabilità genitoriale del minore:'), p('{partecipante}')]
      : []),
    p(
      m(
        'dichiara, sotto la propria responsabilità, di avere titolo a sottoscrivere la presente autorizzazione e liberatoria, e di richiedere e autorizzare la partecipazione del sottoscritto alle attività organizzate nell’ambito di Invictus Camp, promosso e organizzato da Fondazione Vanni Longo ETS.',
        'dichiara, sotto la propria responsabilità, di avere titolo a sottoscrivere la presente autorizzazione e liberatoria, anche nell’interesse del minore, e di richiedere e autorizzare la partecipazione del minore alle attività organizzate nell’ambito di Invictus Camp, promosso e organizzato da Fondazione Vanni Longo ETS.',
      ),
    ),
    p(
      'Il sottoscritto dichiara che la partecipazione avverrà secondo il programma, le modalità, gli orari, le indicazioni operative e il Regolamento di Invictus Camp già precedentemente visionato, accettato e sottoscritto, che costituisce parte integrante e sostanziale della presente liberatoria.',
    ),
    ...(minor
      ? [
          p(
            'Il sottoscritto dichiara inoltre che l’eventuale altro genitore/titolare della responsabilità genitoriale è informato e non si oppone alla partecipazione del minore, assumendosi ogni responsabilità in merito alla presente dichiarazione.',
          ),
        ]
      : []),

    h2('1. Ente organizzatore'),
    p('L’ente organizzatore di Invictus Camp è:'),
    p('{ente}'),
    p(
      'Ai fini della presente liberatoria, per “Invictus Camp”, “organizzazione” o “ente organizzatore” si intende Fondazione Vanni Longo, nonché i suoi responsabili, collaboratori, educatori, istruttori, volontari, operatori, incaricati, partner, strutture ospitanti e soggetti coinvolti, a qualunque titolo, nell’organizzazione e nello svolgimento delle attività.',
    ),

    h2('2. Natura delle attività e limiti dell’organizzazione'),
    p(
      'Il sottoscritto dichiara di essere consapevole che Invictus Camp propone attività di carattere educativo, ricreativo, sportivo, motorio, sociale, laboratoriale, formativo e/o esperienziale, finalizzate alla partecipazione, alla socializzazione, allo sviluppo personale e al benessere generale dei partecipanti.',
    ),
    p(
      '<strong>Invictus Camp non è un centro medico, sanitario, terapeutico, riabilitativo, psicologico, psicoterapeutico o assistenziale</strong>, né svolge attività di diagnosi, cura, terapia, riabilitazione, presa in carico sanitaria o trattamento medico-specialistico.',
    ),
    p(
      'La partecipazione alle attività di Invictus Camp non deve pertanto essere intesa come prestazione sanitaria, intervento terapeutico, percorso psicologico, psicoterapeutico, fisioterapico, riabilitativo, educativo-specialistico individualizzato o sostitutivo di trattamenti prescritti da medici, psicologi, terapeuti, specialisti o strutture sanitarie.',
    ),
    p(
      'Il sottoscritto dichiara di essere consapevole che il personale, i collaboratori, gli educatori, gli istruttori, i volontari, gli operatori e i soggetti incaricati coinvolti nelle attività operano esclusivamente nell’ambito delle rispettive competenze organizzative, educative, sportive, ricreative e di supporto generale, salvo diversa specifica indicazione scritta.',
    ),

    h2('3. Regolamento di Invictus Camp'),
    p(
      `Il sottoscritto dichiara di aver già ricevuto, visionato, compreso e accettato il Regolamento di Invictus Camp, impegnandosi a rispettarlo${m('', ' e a farlo rispettare al minore')}.`,
    ),
    p(
      'Il Regolamento disciplina, a titolo esemplificativo, le modalità di partecipazione, gli orari, le regole di comportamento, le indicazioni di sicurezza, le modalità di ingresso e uscita, la gestione delle attività, l’utilizzo degli spazi e dei materiali, nonché ogni altra regola organizzativa comunicata da Fondazione Vanni Longo o dai soggetti incaricati.',
    ),
    p(
      `Il sottoscritto dichiara di essere consapevole che il mancato rispetto del Regolamento o delle indicazioni fornite dall’organizzazione potrà comportare la sospensione o l’interruzione della partecipazione${m('', ' del minore')} alle attività, qualora ciò sia ritenuto necessario per ragioni di sicurezza, tutela ${m('del soggetto scrivente', 'del minore')}, tutela degli altri partecipanti, tutela degli operatori o regolare svolgimento del camp.`,
    ),

    h2('4. Condizioni personali, stato di salute e idoneità alla partecipazione'),
    p(
      m(
        'Il sottoscritto dichiara di essere in condizioni fisiche, psicologiche e personali compatibili con la partecipazione alle attività proposte da Invictus Camp.',
        'Il sottoscritto dichiara che il minore è in condizioni fisiche, psicologiche e personali compatibili con la partecipazione alle attività proposte da Invictus Camp.',
      ),
    ),
    p(
      `Il sottoscritto si impegna a comunicare preventivamente, per iscritto e in modo completo ogni informazione ${m('personale rilevante', 'rilevante relativa al minore,')} inclusi, a titolo esemplificativo e non esaustivo:`,
    ),
    ul(
      'patologie, allergie, intolleranze o condizioni mediche note;',
      'terapie farmacologiche in corso;',
      'limitazioni motorie, cognitive, relazionali, emotive o comportamentali;',
      'necessità specifiche di assistenza, supervisione o accompagnamento;',
      'precedenti episodi di malessere, crisi, comportamenti oppositivi, autolesivi o eterolesivi, ove rilevanti per la sicurezza;',
      m(
        'qualunque altra circostanza che possa incidere sulla partecipazione sicura alle attività del richiedente, degli altri partecipanti e degli operatori.',
        'qualunque altra circostanza che possa incidere sulla partecipazione sicura alle attività o sulla tutela del minore, degli altri partecipanti e degli operatori.',
      ),
    ),
    p(
      `Il sottoscritto dichiara di essere consapevole che l’omessa, incompleta, inesatta o tardiva comunicazione di tali informazioni può impedire all’organizzazione di adottare misure adeguate e può compromettere la sicurezza ${who}, degli altri partecipanti e del personale.`,
    ),
    p(
      'In tali casi, il sottoscritto solleva e manleva Fondazione Vanni Longo, Invictus Camp e l’organizzazione da responsabilità per conseguenze, danni, eventi o pregiudizi derivanti, direttamente o indirettamente, da informazioni non comunicate, comunicate in modo incompleto, inesatto o tardivo.',
    ),
    p(
      `Invictus Camp si riserva la facoltà di non ammettere, sospendere o interrompere la partecipazione ${who}, anche durante lo svolgimento del camp, qualora emergano condizioni non compatibili con la sicurezza ${who}, degli altri partecipanti, degli operatori o con il regolare svolgimento delle attività.`,
    ),

    h2('5. Consapevolezza dei rischi ordinari'),
    p(
      'Il sottoscritto dichiara di essere consapevole che le attività proposte possono comportare rischi ordinari e connaturati alla loro natura, anche quando svolte con adeguata organizzazione e vigilanza.',
    ),
    p(
      'Tali rischi includono, a titolo esemplificativo e non esaustivo: cadute, urti, scivolamenti, contatti accidentali con altri partecipanti, piccoli infortuni, escoriazioni, contusioni, affaticamento, malesseri, reazioni emotive, smarrimento o danneggiamento di oggetti personali, danni causati da altri partecipanti o da terzi, nonché eventi imprevedibili o non evitabili con l’ordinaria diligenza.',
    ),
    p(
      'Il sottoscritto dichiara di accettare tali rischi, purché connessi al normale svolgimento delle attività, e riconosce che Invictus Camp adotterà misure organizzative ragionevoli e adeguate alla natura delle attività proposte.',
    ),

    h2('6. Autorizzazione alla partecipazione'),
    p('Il sottoscritto:'),
    p(
      m(
        '{casella} <strong>DICHIARA</strong> il proprio interesse nel partecipare alle attività organizzate da Invictus Camp.',
        '{casella} <strong>AUTORIZZA</strong> il minore a partecipare alle attività organizzate da Invictus Camp.',
      ),
    ),
    p(
      '{casella} <strong>DICHIARA</strong> di aver ricevuto informazioni generali sulle attività proposte e di accettarne modalità, finalità, limiti, regolamento e indicazioni operative.',
    ),
    p(
      '{casella} <strong>DICHIARA</strong> di aver già visionato, accettato e sottoscritto il Regolamento di Invictus Camp.',
    ),
    p(
      '{casella} <strong>DICHIARA</strong> di essere consapevole che Invictus Camp non svolge attività medico-terapeutica, sanitaria, riabilitativa, psicologica, psicoterapeutica o assistenziale.',
    ),
    p(
      `{casella} <strong>DICHIARA</strong> di aver comunicato all’organizzazione tutte le informazioni rilevanti relative allo stato di salute, alle esigenze specifiche, alle eventuali limitazioni e alle condizioni personali${m('', ' del minore')}.`,
    ),
    p(
      m(
        '{casella} <strong>DICHIARA</strong> di essere idoneo, per quanto a propria conoscenza, alla partecipazione alle attività proposte.',
        '{casella} <strong>DICHIARA</strong> che il minore è idoneo, per quanto a propria conoscenza, alla partecipazione alle attività proposte.',
      ),
    ),

    h2('7. Scarico di responsabilità e manleva'),
    p(
      `Nei limiti consentiti dalla legge, <strong>il sottoscritto solleva e manleva Fondazione Vanni Longo, Invictus Camp, i suoi organizzatori, responsabili, collaboratori, educatori, istruttori, volontari, operatori, partner, strutture ospitanti e soggetti incaricati</strong> da ogni responsabilità, richiesta, pretesa risarcitoria, azione o contestazione derivante da danni, infortuni, malesseri, perdite, furti, danneggiamenti o altri eventi pregiudizievoli che dovessero verificarsi durante o in occasione della partecipazione ${who} alle attività, qualora tali eventi derivino da:`,
    ),
    ul(
      'rischi ordinari e connaturati alle attività ricreative, sportive, motorie, sociali, laboratoriali o esperienziali proposte;',
      `comportamenti imprudenti, negligenti, non collaborativi o non conformi alle indicazioni fornite dall’organizzazione da parte ${who};`,
      'violazione del Regolamento di Invictus Camp o delle indicazioni operative fornite dagli operatori;',
      'comportamenti, fatti, omissioni o responsabilità di altri partecipanti, accompagnatori, genitori, soggetti terzi o strutture esterne;',
      'informazioni sanitarie, personali, familiari, comportamentali o relazionali non comunicate, comunicate tardivamente, in modo incompleto o inesatto;',
      `condizioni personali, fisiche, psicologiche, emotive o comportamentali${m('', ' del minore')} non note all’organizzazione;`,
      'eventi accidentali, imprevedibili, inevitabili, fortuiti o di forza maggiore;',
      `smarrimento, furto o danneggiamento di beni, oggetti personali, dispositivi elettronici, indumenti, ausili o materiali portati ${m('dal richiedente', 'dal minore')}.`,
    ),
    p(
      'La presente manleva opera esclusivamente nei limiti consentiti dalla legge e non esclude né limita la responsabilità dell’organizzazione nei casi di dolo, colpa grave o responsabilità inderogabile prevista dalla normativa vigente.',
    ),

    ...(minor
      ? [
          h2('8. Obblighi del genitore/tutore'),
          p('Il sottoscritto si impegna a:'),
          ul(
            'fornire informazioni veritiere, complete e aggiornate;',
            'comunicare tempestivamente ogni variazione relativa allo stato di salute, alle terapie, alle esigenze specifiche o alle condizioni personali del minore;',
            'rendersi reperibile durante lo svolgimento delle attività ai recapiti indicati;',
            'ritirare tempestivamente il minore qualora richiesto dall’organizzazione per motivi di salute, sicurezza, comportamento o incompatibilità con le attività;',
            'informare il minore sull’importanza di rispettare il Regolamento di Invictus Camp, gli operatori, gli altri partecipanti, gli spazi, i materiali e le indicazioni ricevute.',
          ),
          p(
            'Il mancato rispetto di tali obblighi potrà comportare la sospensione o l’interruzione della partecipazione del minore, senza che ciò comporti responsabilità in capo a Fondazione Vanni Longo, Invictus Camp o all’organizzazione.',
          ),
          h2('9. Comportamento del minore'),
          p(
            'Il sottoscritto dichiara di essere consapevole che il minore dovrà mantenere un comportamento rispettoso, collaborativo e compatibile con il regolare svolgimento delle attività.',
          ),
        ]
      : [
          h2('8. Comportamento'),
          p(
            'Il sottoscritto dichiara di essere consapevole di dover mantenere un comportamento rispettoso, collaborativo e compatibile con il regolare svolgimento delle attività.',
          ),
        ]),
    p(
      `Invictus Camp si riserva la facoltà di sospendere o interrompere la partecipazione ${who} qualora il comportamento dello stesso risulti pericoloso per sé o per gli altri, gravemente irrispettoso, aggressivo, oppositivo, non gestibile con gli ordinari strumenti educativi, incompatibile con la sicurezza del gruppo, contrario al Regolamento o tale da compromettere lo svolgimento delle attività.`,
    ),
    ...(minor
      ? [
          p(
            'In tali casi, il sottoscritto si impegna a ritirare tempestivamente il minore o a concordare con l’organizzazione le modalità più opportune di gestione della situazione.',
          ),
        ]
      : []),

    h2(`${m('9', '10')}. Emergenze, primo intervento e farmaci`),
    p(
      'In caso di malessere, infortunio, incidente o situazione di necessità, il sottoscritto autorizza Invictus Camp ad attivare i contatti di emergenza indicati e, ove necessario, a richiedere l’intervento del servizio sanitario di emergenza, dello staff medico, del 112/118 o l’accompagnamento presso strutture sanitarie di competenza.',
    ),
    p(
      'Resta inteso che <strong>Invictus Camp non effettua diagnosi, trattamenti sanitari, somministrazioni farmacologiche, interventi terapeutici o prestazioni mediche</strong>.',
    ),
    p(
      'L’eventuale somministrazione di farmaci potrà avvenire solo previa specifica richiesta scritta del genitore/tutore, corredata da istruzioni chiare, complete e, ove necessario, da prescrizione medica, e comunque nei limiti organizzativi e normativi applicabili.',
    ),
    p('{contatti}'),

    h2(`${m('10', '11')}. Oggetti personali`),
    p(
      `Il sottoscritto dichiara di essere consapevole che Invictus Camp non assume obblighi di custodia su denaro, telefoni cellulari, dispositivi elettronici, indumenti, ausili, giochi, materiali personali o altri beni${m('', ' portati dal minore')}, salvo diverso accordo scritto.`,
    ),
    p(
      'Invictus Camp non risponde di furto, smarrimento, deterioramento o danneggiamento di beni personali, salvo il caso di responsabilità direttamente imputabile all’organizzazione nei limiti previsti dalla legge.',
    ),

    ...privacy(m),

    h2(`${m('12', '13')}. Autorizzazione all’utilizzo dell’immagine${m('', ' del minore')}`),
    p(
      `Il sottoscritto dichiara di essere consapevole che l’immagine${m('', ' del minore')} costituisce dato personale e che l’autorizzazione al suo utilizzo è facoltativa, specifica e distinta dall’autorizzazione alla partecipazione alle attività.`,
    ),
    p(
      `Il sottoscritto autorizza Fondazione Vanni Longo e Invictus Camp all’utilizzo di immagini, fotografie e riprese audio/video raffiguranti ${m('sé stesso', 'il minore')}, realizzate durante le attività, esclusivamente per finalità documentative, informative, illustrative, istituzionali e promozionali relative a Invictus Camp, Fondazione Vanni Longo e ai relativi progetti.`,
    ),
    p(
      'L’utilizzo potrà avvenire mediante pubblicazione o diffusione su materiali cartacei, presentazioni, brochure, sito web, social media, newsletter, comunicazioni istituzionali, archivi fotografici e canali digitali ufficiali di Fondazione Vanni Longo e/o Invictus Camp.',
    ),
    p(
      'Il sottoscritto dichiara di essere consapevole che la pubblicazione online di immagini può comportare la diffusione delle stesse al di fuori della sfera di controllo del Titolare.',
    ),
    p(
      `In nessun caso le immagini o le riprese saranno utilizzate in contesti lesivi della dignità, del decoro, della reputazione o della riservatezza ${m('del soggetto ritratto', 'del minore')}.`,
    ),
    p(
      'Il consenso potrà essere revocato in qualsiasi momento mediante comunicazione scritta. La revoca non pregiudica la liceità degli utilizzi effettuati prima della revoca.',
    ),
    p('Selezionare una sola casella tra le seguenti:'),
    p(
      `{uso_esterno} <strong>AUTORIZZO UTILIZZO ESTERNO ED INTERNO DELL’IMMAGINE${m('', ' DEL MINORE')}.</strong> ${IMAGE_LAW} per finalità istituzionali, promozionali e di comunicazione esterna al camp (sia su supporto cartaceo che digitale, inclusi social media e sito web).`,
    ),
    p(
      `{uso_interno} <strong>AUTORIZZO UTILIZZO INTERNO DELL’IMMAGINE${m('', ' DEL MINORE')}.</strong> ${IMAGE_LAW} per finalità interne, senza pubblicazione esterna (slide o video finale, fotografie di fine attività).`,
    ),
    p(
      '{nessun_uso} <strong>NON AUTORIZZO</strong> l’utilizzo dell’immagine per finalità documentative, informative, illustrative, istituzionali e promozionali, salvo immagini di gruppo, di spalle, non riconoscibili o di contesto nelle quali il richiedente non sia identificabile in modo diretto e prevalente.',
    ),
    p(`{firma} Firma per autorizzazione/non autorizzazione all’utilizzo dell’immagine${m('', ' del minore')}`),

    h2(`${m('13', '14')}. Dichiarazione finale`),
    p(
      'Il sottoscritto dichiara di aver letto attentamente il presente modulo, di averne compreso integralmente il contenuto e di accettarne tutte le condizioni.',
    ),
    p(
      'Il sottoscritto dichiara inoltre di aver già visionato, accettato e sottoscritto il Regolamento di Invictus Camp, che costituisce parte integrante della presente liberatoria.',
    ),
    p(
      'Il sottoscritto dichiara che tutte le informazioni fornite sono veritiere, complete e aggiornate, assumendosi ogni responsabilità per dichiarazioni omesse, inesatte, incomplete o non aggiornate.',
    ),
    p('{firma} Luogo e data'),
    p(`{firma} ${m('Firma', 'Firma del genitore/tutore/esercente la responsabilità genitoriale')}`),

    h2(`${m('14', '15')}. Approvazione specifica delle clausole`),
    p(
      'Ai sensi e per gli effetti degli artt. 1341 e 1342 c.c., il sottoscritto dichiara di approvare specificamente le seguenti clausole:',
    ),
    p(
      m(
        'art. 1, Ente organizzatore; art. 2, Natura delle attività e limiti dell’organizzazione; art. 3, Regolamento di Invictus Camp; art. 4, Condizioni personali, stato di salute e idoneità alla partecipazione; art. 5, Consapevolezza dei rischi ordinari; art. 7, Scarico di responsabilità e manleva; art. 8, Comportamento; art. 9, Emergenze, primo intervento e farmaci; art. 10, Oggetti personali; art. 12, Autorizzazione all’utilizzo dell’immagine.',
        'art. 1, Ente organizzatore; art. 2, Natura delle attività e limiti dell’organizzazione; art. 3, Regolamento di Invictus Camp; art. 4, Condizioni personali, stato di salute e idoneità alla partecipazione; art. 5, Consapevolezza dei rischi ordinari; art. 7, Scarico di responsabilità e manleva; art. 8, Obblighi del genitore/tutore; art. 9, Comportamento del minore; art. 10, Emergenze, primo intervento e farmaci; art. 11, Oggetti personali; art. 13, Autorizzazione all’utilizzo dell’immagine del minore.',
      ),
    ),
    p('{firma} Luogo e data'),
    p(`{firma} ${m('Firma', 'Seconda firma del genitore/tutore/esercente la responsabilità genitoriale')}`),
  ].join('')
}

/** Article 11 (12 for minors): the information on personal data, with its consents and their signature. */
function privacy(m: (adult: string, guardian: string) => string): string[] {
  const n = m('11', '12')
  const minor = m('', ' del minore')
  return [
    h2(`${n}. Informativa sul trattamento dei dati personali ai sensi del Regolamento UE 2016/679 – GDPR`),
    p(
      `Ai sensi degli artt. 6, 7, 9, 13 e 15 e seguenti del Regolamento UE 2016/679, di seguito “GDPR”, nonché del D.Lgs. 196/2003, come modificato dal D.Lgs. 101/2018, il sottoscritto dichiara di aver ricevuto e compreso la presente informativa relativa al trattamento dei dati personali${m('', ' propri e del minore')}.`,
    ),
    h3(`${n}.1 Titolare del trattamento`),
    p('Il Titolare del trattamento è:'),
    p('{ente}'),
    p(
      'Il Titolare del trattamento è il soggetto che determina le finalità e i mezzi del trattamento dei dati personali connessi all’iscrizione, all’organizzazione, alla gestione e allo svolgimento delle attività di Invictus Camp.',
    ),
    h3(`${n}.2 Tipologie di dati trattati`),
    p('Per le finalità indicate nella presente informativa potranno essere trattati:'),
    ul(
      m(
        'dati identificativi e anagrafici, quali nome, cognome, data e luogo di nascita, codice fiscale, residenza e recapiti;',
        'dati identificativi e anagrafici del genitore/tutore e del minore, quali nome, cognome, data e luogo di nascita, codice fiscale, residenza e recapiti;',
      ),
      m(
        'dati di contatto dei soggetti indicati come contatti di emergenza;',
        'dati di contatto del genitore/tutore e dei soggetti indicati come contatti di emergenza;',
      ),
      'dati relativi all’iscrizione, alla partecipazione, alla frequenza, all’organizzazione e alla gestione delle attività;',
      `eventuali dati particolari relativi alla salute${m('', ' del minore, comunicati dal genitore/tutore')}, quali allergie, intolleranze, patologie, terapie farmacologiche in corso, limitazioni motorie, esigenze specifiche, certificazioni, prescrizioni, indicazioni mediche o altre informazioni necessarie alla sicurezza e alla corretta gestione della partecipazione;`,
      m(
        'eventuali informazioni relative a esigenze comportamentali, emotive, relazionali, cognitive o organizzative necessarie per valutare la compatibilità e la sicurezza della partecipazione;',
        'eventuali informazioni relative a esigenze comportamentali, emotive, relazionali, cognitive o organizzative del minore, se comunicate dal genitore/tutore e se necessarie per valutare la compatibilità e la sicurezza della partecipazione;',
      ),
      `immagini, fotografie e riprese audio/video${minor}, solo in caso di specifico consenso separato all’utilizzo dell’immagine.`,
    ),
    h3(`${n}.3 Finalità del trattamento`),
    p('I dati personali saranno trattati per le seguenti finalità:'),
    ul(
      'gestione della richiesta di iscrizione e partecipazione a Invictus Camp;',
      'organizzazione, amministrazione e svolgimento delle attività;',
      m(
        'comunicazioni con i contatti di emergenza;',
        'comunicazioni con il genitore/tutore e con i contatti di emergenza;',
      ),
      `tutela della sicurezza, dell’incolumità e del benessere generale ${m('del richiedente', 'del minore')} e degli altri partecipanti;`,
      'gestione di eventuali emergenze, malesseri, infortuni, necessità di primo intervento o contatto con servizi sanitari;',
      'adempimento di obblighi di legge, assicurativi, amministrativi, contabili o fiscali;',
      'eventuale tutela dei diritti del Titolare in sede stragiudiziale o giudiziale;',
      `utilizzo dell’immagine${minor} per finalità documentative, informative, illustrative, istituzionali e promozionali, solo previo specifico consenso separato.`,
    ),
    h3(`${n}.4 Base giuridica del trattamento`),
    p(
      'Il trattamento dei dati personali comuni è effettuato sulla base dell’esecuzione di misure precontrattuali e contrattuali connesse all’iscrizione e alla partecipazione a Invictus Camp, dell’adempimento di obblighi di legge e del legittimo interesse del Titolare alla corretta organizzazione delle attività e alla tutela dei propri diritti.',
    ),
    p(
      `Il trattamento di eventuali dati particolari relativi alla salute o a esigenze specifiche${minor} avviene solo nei limiti di quanto necessario per la sicurezza, la gestione organizzativa e l’eventuale gestione di emergenze, previo consenso esplicito${m('', ' del genitore/tutore')}, salvo i casi in cui il trattamento sia necessario per la tutela di un interesse vitale ${m('del richiedente', 'del minore')} o di altra persona fisica, o per altre basi giuridiche previste dalla normativa applicabile.`,
    ),
    p(
      `Il trattamento dell’immagine${minor} per finalità documentative, informative, illustrative, istituzionali o promozionali avviene solo previo consenso specifico, libero, facoltativo e revocabile.`,
    ),
    h3(`${n}.5 Modalità del trattamento`),
    p(
      'I dati saranno trattati con modalità cartacee e/o elettroniche, nel rispetto dei principi di liceità, correttezza, trasparenza, minimizzazione, esattezza, limitazione della conservazione, integrità, riservatezza e sicurezza previsti dal GDPR.',
    ),
    p(
      'Il Titolare adotterà misure tecniche e organizzative adeguate a proteggere i dati personali da accessi non autorizzati, perdita, distruzione, diffusione indebita o utilizzo non consentito.',
    ),
    p(
      `I dati relativi alla salute e alle esigenze specifiche${minor} saranno trattati solo da soggetti autorizzati e nei limiti strettamente necessari alla gestione della partecipazione, della sicurezza e di eventuali emergenze.`,
    ),
    h3(`${n}.6 Destinatari dei dati`),
    p(
      'I dati potranno essere conosciuti, nei limiti delle rispettive funzioni e competenze, da personale autorizzato, organizzatori, responsabili, educatori, istruttori, volontari, collaboratori, consulenti, soggetti incaricati della gestione amministrativa, assicurativa, organizzativa o tecnica, strutture ospitanti, compagnie assicurative, autorità competenti e servizi sanitari o di emergenza, quando necessario.',
    ),
    p(
      `I dati non saranno diffusi, salvo il caso di utilizzo dell’immagine ${m('del richiedente', 'del minore')} nei limiti del consenso specificamente prestato.`,
    ),
    h3(`${n}.7 Conservazione dei dati`),
    p(
      'I dati personali saranno conservati per il tempo necessario al perseguimento delle finalità per cui sono stati raccolti e, successivamente, per il periodo richiesto da obblighi di legge, esigenze amministrative, contabili, assicurative o di tutela dei diritti del Titolare.',
    ),
    p(
      `I dati relativi alla salute e alle esigenze specifiche${minor} saranno conservati solo per il tempo strettamente necessario alla gestione della partecipazione e di eventuali obblighi o responsabilità connesse, salvo necessità di ulteriore conservazione per obblighi di legge o tutela dei diritti.`,
    ),
    p(
      'Le immagini e i materiali audio/video, ove autorizzati, saranno conservati per il tempo necessario alle finalità documentative, informative, illustrative, istituzionali e promozionali indicate, salvo revoca del consenso nei limiti tecnicamente e giuridicamente possibili.',
    ),
    h3(`${n}.8 Diritti dell’interessato`),
    p(
      `Il sottoscritto${m('', ', in proprio e quale genitore/tutore del minore,')} potrà esercitare, ove applicabili, i diritti previsti dagli artt. 15 e seguenti del GDPR, tra cui il diritto di accesso, rettifica, cancellazione, limitazione del trattamento, opposizione, portabilità dei dati e revoca del consenso.`,
    ),
    p('La revoca del consenso non pregiudica la liceità del trattamento effettuato prima della revoca.'),
    p(
      'Le richieste potranno essere inviate al Titolare del trattamento ai recapiti indicati nella presente informativa.',
    ),
    h3(`${n}.9 Consensi privacy`),
    p(
      `{casella} <strong>ACCONSENTO</strong> al trattamento dei dati personali comuni${m('', ' propri e del minore')} per le finalità organizzative, amministrative, gestionali, assicurative e di sicurezza connesse all’iscrizione e alla partecipazione a Invictus Camp.`,
    ),
    p(
      `{consenso_salute} <strong>ACCONSENTO ESPLICITAMENTE</strong> al trattamento di eventuali dati particolari relativi alla salute, alle allergie, alle intolleranze, alle terapie farmacologiche, alle limitazioni, alle esigenze specifiche o ad altre condizioni personali${minor}, ove da me comunicati, per finalità strettamente connesse alla sicurezza, all’organizzazione, alla gestione della partecipazione e all’eventuale gestione di emergenze.`,
    ),
    p(
      '{casella} <strong>ACCONSENTO</strong> alla comunicazione dei dati strettamente necessari a soggetti coinvolti nell’organizzazione, nella sicurezza, nell’assicurazione, nella gestione amministrativa o nell’eventuale gestione di emergenze, nei limiti indicati nella presente informativa.',
    ),
    p('{firma} Firma per presa visione dell’informativa privacy e prestazione dei consensi sopra indicati'),
  ]
}
