// The state of the cookie card, shared between the footer (the button 'Cookie-instellingen') and the card itself:
// 'geen' = nothing to see, 'eerste' = the banner at the first visit, 'instellingen' = the card with the switch,
// 'melding' = the short message after closing the settings without a choice. (The confirmation after a choice is a
// state inside the card itself.) On the server it is always 'geen': the card exists
// only in the browser, so not in the prebuilt HTML.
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
