// The texts of the sheet music form (design/teksten-bladmuziek.md, Tekstschrijver; 'Bezig met versturen' from
// the Designer). All fixed text is here, so that a change can be made in one place.
export const MAIL = 'hallo@mariellemadern.nl'

export const TEXTS = {
  heading: 'Bladmuziek van dit nummer',
  link: 'Bladmuziek van dit nummer',
  line: 'Vul je naam en e-mailadres in, dan stuur ik de bladmuziek van dit nummer naar je toe. Dat is gratis.',
  name: 'Naam',
  email: 'E-mailadres',
  newsletter: 'Ik wil de nieuwsbrief ontvangen.',
  newsletterAria: 'Ik wil de nieuwsbrief ontvangen (optioneel)',
  // TO BE CONFIRMED by Mariëlle (how often the newsletter appears and what is in it): only the first sentence of
  // the Tekstschrijver is here, the rest of the explanation is missing until the decision is made.
  newsletterExplanation:
    'Met de nieuwsbrief hou ik je op de hoogte van nieuwe muziek en activiteiten.',
  // Visible without JavaScript or when the script does not load. Proposal of the Developer, not of the Tekstschrijver: that person still has to
  // approve the text before the feature goes on.
  withoutScript: 'Het formulier heeft JavaScript nodig. Zonder JavaScript kun je mailen naar ',
  withoutScriptAfter: ' en het nummer noemen waar je de bladmuziek voor wilt.',
  button: 'Stuur mij de bladmuziek',
  buttonBusy: 'Bezig met versturen',
  explanationFor:
    'Ik vraag je e-mailadres alleen om de bladmuziek naar je te sturen. Je adres gebruik ik voor niets anders. Lees hoe ik met je gegevens omga in de ',
  explanationLink: 'privacyverklaring',
  explanationAfter: '.',
  errors: {
    nameEmpty: 'Vul je naam in.',
    emailEmpty: 'Vul je e-mailadres in.',
    emailInvalid:
      'Dit e-mailadres lijkt niet te kloppen. Controleer het, dan probeer je het nog eens.',
    tooOften: 'Even geduld: probeer het over een minuutje nog eens.',
    busy: 'Het versturen lukt nu even niet. Probeer het later nog eens, of mail me op ',
    busyAfter: '.',
    error: 'Er ging iets mis bij het versturen. Probeer het nog eens, of mail ',
    errorAfter: ' en vermeld het nummer waar je de bladmuziek voor wilt.',
  },
  confirmationHeading: 'Dank je wel.',
  bevestiging:
    'De bladmuziek is naar je e-mailadres verstuurd. Kijk ook in je spam of ongewenste mail als hij niet in je postvak staat.',
} as const
