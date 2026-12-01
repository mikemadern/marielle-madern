// De teksten van het aanmeldformulier voor de nieuwsbrief in de voet (design/teksten-nieuwsbrief.md, sectie 1 en 1b,
// Tekstschrijver; ontwerp in design/nieuwsbrief-aanmelden.md). Alle vaste tekst staat hier, zodat een wijziging op één plek kan.
import { MAIL } from '~/sheet-music-texts'

export { MAIL }

// (De kop en de regel van de strook staan in SiteVoet.vue: de voet staat op elke pagina en mag deze code niet meetrekken.)
export const TEXTS = {
  voornaam: 'Voornaam',
  achternaam: 'Achternaam',
  optional: 'optioneel',
  email: 'E-mailadres',
  button: 'Meld me aan',
  buttonBusy: 'Bezig met aanmelden',
  explanationFor:
    'Zo kan ik je persoonlijk aanspreken. Afmelden kan altijd. Lees hoe ik met je gegevens omga in de ',
  explanationLink: 'privacyverklaring',
  explanationAfter: '.',
  // Zichtbaar zonder JavaScript of als het script niet laadt
  withoutScript: `Aanmelden heeft JavaScript nodig. Zonder JavaScript kun je mailen naar ${MAIL}.`,
  errors: {
    emailEmpty: 'Vul je e-mailadres in.',
    emailInvalid:
      'Dit e-mailadres lijkt niet te kloppen. Controleer het, dan probeer je het nog eens.',
    tooOften: 'Even geduld: probeer het over een minuutje nog eens.',
    // Drukte of uitgeschakeld (503, site-breed): sectie 1, rij 'Drukte' (aangepast naar aanmelden)
    busy: 'Het aanmelden lukt nu even niet. Probeer het later nog eens, of mail me op ',
    busyAfter: '.',
    error: 'Er ging iets mis bij het aanmelden. Probeer het nog eens, of mail ',
    errorAfter: '.',
  },
  confirmationHeading: 'Dank je wel.',
  bevestiging:
    'Je bent aangemeld voor de nieuwsbrief. Je kunt je altijd weer afmelden via de link onderaan elke nieuwsbrief.',
  // Alleen bij een antwoord met later:true (Brevo is even niet bereikbaar, de aanmelding wordt tot 24 uur herhaald):
  // sectie 1c van design/teksten-nieuwsbrief.md. De gewone aanmelding houdt de Gelukt-tekst hierboven.
  confirmationLater:
    'Je aanmelding is binnen. In elke nieuwsbrief staat een link om je af te melden.',
} as const
