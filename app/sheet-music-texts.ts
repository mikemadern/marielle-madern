// De teksten van het bladmuziekformulier (design/teksten-bladmuziek.md, Tekstschrijver; 'Bezig met versturen' van
// de Designer). Alle vaste tekst staat hier, zodat een wijziging op één plek kan.
export const MAIL = 'hallo@mariellemadern.nl'

export const TEXTS = {
  heading: 'Bladmuziek van dit nummer',
  link: 'Bladmuziek van dit nummer',
  line: 'Vul je naam en e-mailadres in, dan stuur ik de bladmuziek van dit nummer naar je toe. Dat is gratis.',
  naam: 'Naam',
  email: 'E-mailadres',
  nieuwsbrief: 'Ik wil de nieuwsbrief ontvangen.',
  newsletterAria: 'Ik wil de nieuwsbrief ontvangen (optioneel)',
  // TE BEVESTIGEN door Mariëlle (hoe vaak de nieuwsbrief verschijnt en wat erin staat): alleen de eerste zin van
  // de Tekstschrijver staat hier, de rest van de uitleg ontbreekt tot het besluit er is.
  newsletterExplanation:
    'Met de nieuwsbrief hou ik je op de hoogte van nieuwe muziek en activiteiten.',
  // Zichtbaar zonder JavaScript of als het script niet laadt. Voorstel van de Developer, niet van de Tekstschrijver: die moet de tekst nog
  // goedkeuren voordat de feature aan gaat.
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
