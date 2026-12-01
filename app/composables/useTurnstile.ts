// Cloudflare Turnstile voor een formulier: het script en het controlevak laden pas als het formulier wordt gebruikt
// (focus in het formulier of een klik op de koppeling erheen), zoals de YouTube-speler pas na een klik laadt. De
// `actie` (data-action) hoort bij de controle in de Worker: elk formulier heeft zijn eigen actie.
import type { Ref } from 'vue'

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  reset: (id?: string) => void
  remove: (id?: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

// Het script wordt één keer geladen, ook als er meer dan één formulier is
let scriptPromise: Promise<TurnstileApi> | null = null

function loadScript(): Promise<TurnstileApi> {
  scriptPromise ??= new Promise((ok, error) => {
    if (window.turnstile) return ok(window.turnstile)
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? ok(window.turnstile) : error(new Error('geen turnstile')))
    s.onerror = () => {
      scriptPromise = null // een volgende poging mag het opnieuw proberen
      error(new Error('script'))
    }
    document.head.append(s)
  })
  return scriptPromise
}

export function useTurnstile({ action, spot }: { action: string; spot: Ref<HTMLElement | null> }) {
  const sitekey = useRuntimeConfig().public.turnstileSitekey
  // True zolang Cloudflare een zichtbaar controlevak toont (dan telt de ruimte ervan mee)
  const checkOpen = ref(false)
  let widgetId: string | undefined
  let token = ''
  let waiting: { ok: (t: string) => void; error: () => void }[] = []

  function tokenReceived(t: string) {
    token = t
    const list = waiting
    waiting = []
    list.forEach((w) => w.ok(t))
  }

  function tokenFailed() {
    token = ''
    const list = waiting
    waiting = []
    list.forEach((w) => w.error())
  }

  // Zet het widget neer (één keer). `interaction-only`: het is alleen zichtbaar als Cloudflare een controle vraagt.
  async function load() {
    if (!sitekey || widgetId !== undefined || !spot.value) return
    widgetId = '' // meteen bezet, zodat een tweede aanroep niet nog een widget maakt
    try {
      const turnstile = await loadScript()
      widgetId = turnstile.render(spot.value!, {
        sitekey,
        action: action,
        appearance: 'interaction-only',
        // Het zichtbare controlevak is 300 px breed; past dat niet in de kaart (smalle telefoon), dan het compacte
        // formaat (150 px) in plaats van het te vervormen of te laten uitsteken
        size: spot.value.clientWidth < 300 ? 'compact' : 'normal',
        language: 'nl',
        'before-interactive-callback': () => (checkOpen.value = true),
        'after-interactive-callback': () => (checkOpen.value = false),
        callback: (t: string) => {
          checkOpen.value = false
          tokenReceived(t)
        },
        'expired-callback': () => (token = ''),
        'error-callback': tokenFailed,
        'timeout-callback': () => (token = ''),
      })
    } catch {
      widgetId = undefined
      tokenFailed()
    }
  }

  // Geeft het token, of wacht erop (maximaal 20 seconden)
  function getToken(): Promise<string> {
    if (token) return Promise.resolve(token)
    void load()
    return new Promise((ok, error) => {
      const pending = { ok, error }
      waiting.push(pending)
      setTimeout(() => {
        if (waiting.includes(pending)) {
          waiting = waiting.filter((w) => w !== pending)
          error(new Error('time-out'))
        }
      }, 20000)
    })
  }

  // Een token werkt één keer: na elk verzoek een nieuwe vragen
  function newToken() {
    token = ''
    if (widgetId && window.turnstile) window.turnstile.reset(widgetId)
  }

  // Het formulier verdwijnt (gelukt): ook het controlevak van Cloudflare opruimen
  function cleanUp() {
    if (widgetId && window.turnstile) window.turnstile.remove(widgetId)
    widgetId = undefined
  }

  return { checkOpen, load, getToken, newToken, cleanUp }
}
