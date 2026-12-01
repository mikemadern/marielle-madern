// The texts of the contact form (design/teksten-contactformulier.md, Tekstschrijver). All fixed text is
// here, so that a change can be made in one place. The introduction above the form is in content/pages/contact.md.
import { MAIL } from '~/sheet-music-texts'

export { MAIL }

// The six optional fields of a booking. `key` is the name in the request to /api/contact (worker/texts.mjs,
// BOOKING_FIELDS); `max` is the maximum of the Worker (worker/contact.mjs: 200 for playTimes, otherwise 100).
export const BOOKING_FIELDS = [
  {
    key: 'dateTime',
    label: 'Datum en tijd',
    help: 'Weet je de datum nog niet? Laat het leeg.',
    max: 100,
  },
  { key: 'place', label: 'Plaats', help: 'Stad of locatie is genoeg.', max: 100 },
  {
    key: 'occasion',
    label: 'Soort gelegenheid',
    help: 'Bijvoorbeeld een kerkdienst, concert of huwelijk.',
    max: 100,
  },
  {
    key: 'audience',
    label: 'Verwacht aantal bezoekers',
    help: 'Een ruwe schatting is prima.',
    max: 100,
  },
  {
    key: 'playTimes',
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
  subject: 'Waar gaat het over?',
  question: 'Algemene vraag',
  booking: 'Boeking',
  // PLACEHOLDERS of the Designer (design/contactformulier.md), still to be confirmed by the Tekstschrijver
  bookingHeading: 'Over de boeking',
  bookingLine: 'Vul in wat je al weet. Alles is optioneel.',
  name: 'Naam',
  email: 'E-mailadres',
  message: 'Bericht',
  // Visible without JavaScript or when the script does not load
  withoutScript: `Het formulier heeft JavaScript nodig. Zonder JavaScript kun je mailen naar ${MAIL}.`,
  // The box for the newsletter (design/teksten-contact-nieuwsbrief.md): not ticked in advance, no error state (optional)
  newsletter: 'Ik wil ook de nieuwsbrief ontvangen.',
  newsletterExplanation: 'Je kunt je altijd weer afmelden.',
  button: 'Verstuur mijn bericht',
  buttonBusy: 'Bezig met versturen',
  explanationFor:
    'Ik vraag je naam en e-mailadres zodat ik je kan antwoorden. Wat je invult, gebruik ik voor je vraag of boekingsverzoek. Vink je het vakje voor de nieuwsbrief aan, dan gebruik ik je naam en je e-mailadres ook daarvoor. Lees hoe ik met je gegevens omga in de ',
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
  // Answer 200 with delayed:true: the message is in, the mail comes later (instead of the normal confirmation)
  confirmationLater:
    'Je bericht is binnen. De mail komt iets later aan. Je hoeft niets opnieuw te doen.',
  // Under the confirmation when Brevo has accepted the sign-up of the box (the same line as on the thank-you page, THANKS.contact.newsletterLine)
  confirmationNewsletter:
    'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.',
} as const
