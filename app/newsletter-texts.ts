// The texts of the sign-up form for the newsletter in the footer (design/teksten-nieuwsbrief.md, section 1 and 1b,
// Tekstschrijver; design in design/nieuwsbrief-aanmelden.md). All fixed text is here, so that a change can be made in one place.
import { MAIL } from '~/sheet-music-texts'

export { MAIL }

// (The heading and the line of the strip are in SiteFooter.vue: the footer is on every page and must not pull in this code.)
export const TEXTS = {
  firstName: 'Voornaam',
  lastName: 'Achternaam',
  optional: 'optioneel',
  email: 'E-mailadres',
  button: 'Meld me aan',
  buttonBusy: 'Bezig met aanmelden',
  explanationFor:
    'Zo kan ik je persoonlijk aanspreken. Afmelden kan altijd. Lees hoe ik met je gegevens omga in de ',
  explanationLink: 'privacyverklaring',
  explanationAfter: '.',
  // Visible without JavaScript or when the script does not load
  withoutScript: `Aanmelden heeft JavaScript nodig. Zonder JavaScript kun je mailen naar ${MAIL}.`,
  errors: {
    emailEmpty: 'Vul je e-mailadres in.',
    emailInvalid:
      'Dit e-mailadres lijkt niet te kloppen. Controleer het, dan probeer je het nog eens.',
    tooOften: 'Even geduld: probeer het over een minuutje nog eens.',
    // Busy or switched off (503, site-wide): section 1, row 'Drukte' (changed to sign-up)
    busy: 'Het aanmelden lukt nu even niet. Probeer het later nog eens, of mail me op ',
    busyAfter: '.',
    error: 'Er ging iets mis bij het aanmelden. Probeer het nog eens, of mail ',
    errorAfter: '.',
  },
  confirmationHeading: 'Dank je wel.',
  bevestiging:
    'Je bent aangemeld voor de nieuwsbrief. Je kunt je altijd weer afmelden via de link onderaan elke nieuwsbrief.',
  // Only with an answer with delayed:true (Brevo is briefly unreachable, the sign-up is repeated for up to 24 hours):
  // section 1c of design/teksten-nieuwsbrief.md. The normal sign-up keeps the Gelukt text above.
  confirmationLater:
    'Je aanmelding is binnen. In elke nieuwsbrief staat een link om je af te melden.',
} as const
