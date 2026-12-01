// De stand van de cookiekaart, gedeeld tussen de voet (de knop 'Cookie-instellingen') en de kaart zelf:
// 'geen' = niets te zien, 'eerste' = de banner bij het eerste bezoek, 'instellingen' = de kaart met de schakelaar,
// 'melding' = de korte melding na het sluiten van de instellingen zonder keuze. (De bevestiging na een keuze is een
// toestand binnen de kaart zelf.) Staat op de server altijd op 'geen': de kaart bestaat
// alleen in de browser, dus niet in de voorgebouwde HTML.
export type CardState = 'geen' | 'eerste' | 'instellingen' | 'melding'

export function useCookieCard() {
  const state = useState<CardState>('cookie-kaart', () => 'geen')
  const open = () => {
    state.value = 'instellingen'
  }
  const close = () => {
    state.value = 'geen'
  }
  return { state, open, close }
}
