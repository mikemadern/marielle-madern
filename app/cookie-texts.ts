// The texts of the cookie banner and 'Cookie-instellingen', literally from design/teksten-cookiebanner.md (Tekstschrijver,
// 2026-11-29, variant A). They are here and not in the component itself: the text belongs to the design, not to the code.
export const COOKIE_TEXTS = {
  heading: 'Mag ik meten hoe de site wordt bekeken?',
  explanation:
    "Met Google Analytics zie ik welke pagina's worden bekeken. Zeg je nee, dan wordt er niets gemeten.",
  linkFor: 'Lees hoe ik met je gegevens omga in de',
  linkText: 'privacyverklaring',
  accept: 'Accepteren',
  refuse: 'Weigeren',
  close: 'Sluiten',
  confirmationYes:
    'Dank je wel. Google Analytics staat nu aan. Je kunt je keuze altijd wijzigen onderaan de pagina.',
  confirmationNo:
    'Duidelijk. Er wordt niets gemeten. Je kunt je keuze altijd wijzigen onderaan de pagina.',
  confirmationClose:
    'Je hebt nog geen keuze gemaakt. Er wordt dan niets gemeten. Je kunt je keuze altijd wijzigen onderaan de pagina.',
  footerButton: 'Cookie-instellingen',
  settingsTitle: 'Cookie-instellingen',
  consentNowEnabled: 'Je keuze nu: Google Analytics aan.',
  consentNowOff: 'Je keuze nu: Google Analytics uit.',
  switchLabel: 'Google Analytics',
  switchExplanation:
    "Google Analytics meet met cookies welke pagina's worden bekeken. Dat gebeurt alleen als je het aanzet.",
  nowEnabled: 'Google Analytics staat nu aan.',
  nowOff: 'Google Analytics staat nu uit. Er wordt niets meer gemeten.',
} as const
