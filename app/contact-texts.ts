// De teksten van het contactformulier (design/teksten-contactformulier.md, Tekstschrijver). Alle vaste tekst staat
// hier, zodat een wijziging op één plek kan. De inleiding boven het formulier staat in content/paginas/contact.md.
import { MAIL } from '~/sheet-music-texts'

export { MAIL }

// De zes optionele velden bij een boeking. `sleutel` is de naam in het verzoek aan /api/contact (worker/texts.mjs,
// BOEKINGSVELDEN); `max` is het maximum van de Worker (worker/contact.mjs: 200 voor speeltijden, anders 100).
export const BOOKING_FIELDS = [
  {
    key: 'datumtijd',
    label: 'Datum en tijd',
    help: 'Weet je de datum nog niet? Laat het leeg.',
    max: 100,
  },
  { key: 'plaats', label: 'Plaats', help: 'Stad of locatie is genoeg.', max: 100 },
  {
    key: 'gelegenheid',
    label: 'Soort gelegenheid',
    help: 'Bijvoorbeeld een kerkdienst, concert of huwelijk.',
    max: 100,
  },
  {
    key: 'aantal',
    label: 'Verwacht aantal bezoekers',
    help: 'Een ruwe schatting is prima.',
    max: 100,
  },
  {
    key: 'speeltijden',
    label: 'Speeltijden en duur',
    help: 'Hoe laat begint het, en hoe lang duurt het? Ook dit mag je schatten.',
    max: 200,
  },
  {
    key: 'budget',
    label: 'Budget',
    help: 'Een ruwe indicatie is genoeg. Laat het leeg als je het nog niet weet.',
    max: 100,
  },
] as const

export const TEXTS = {
  onderwerp: 'Waar gaat het over?',
  vraag: 'Algemene vraag',
  boeking: 'Boeking',
  // PLAATSVERVANGERS van de Designer (design/contactformulier.md), nog door de Tekstschrijver te bevestigen
  bookingHeading: 'Over de boeking',
  bookingLine: 'Vul in wat je al weet. Alles is optioneel.',
  naam: 'Naam',
  email: 'E-mailadres',
  bericht: 'Bericht',
  // Zichtbaar zonder JavaScript of als het script niet laadt
  withoutScript: `Het formulier heeft JavaScript nodig. Zonder JavaScript kun je mailen naar ${MAIL}.`,
  button: 'Verstuur mijn bericht',
  buttonBusy: 'Bezig met versturen',
  explanationFor:
    'Ik vraag je naam en e-mailadres zodat ik je kan antwoorden. Wat je invult, gebruik ik alleen voor je vraag of boekingsverzoek. Lees hoe ik met je gegevens omga in de ',
  explanationLink: 'privacyverklaring',
  explanationAfter: '.',
  errors: {
    nameEmpty: 'Vul je naam in.',
    emailEmpty: 'Vul je e-mailadres in.',
    emailInvalid:
      'Dit e-mailadres lijkt niet te kloppen. Controleer het, dan probeer je het nog eens.',
    messageEmpty: 'Vul je bericht in.',
    tooOften: 'Even geduld: probeer het over een minuutje nog eens.',
    busy: 'Het versturen lukt nu even niet. Probeer het later nog eens, of mail me op ',
    busyAfter: '.',
    error: 'Er ging iets mis bij het versturen. Probeer het nog eens, of mail ',
    errorAfter: '.',
  },
  confirmationHeading: 'Dank je wel.',
  bevestiging:
    'Je bericht is aangekomen. Ik reageer zo snel ik kan. Kijk ook in je spam of ongewenste mail als je de bevestiging niet ziet.',
  // Antwoord 200 met later:true: het bericht is binnen, de mail komt later (in plaats van de gewone bevestiging)
  confirmationLater:
    'Je bericht is binnen. De mail komt iets later aan. Je hoeft niets opnieuw te doen.',
} as const
