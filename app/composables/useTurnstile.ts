// Cloudflare Turnstile for a form: the script and the check box only load when the form is used
// (focus in the form or a click on the link to it), just as the YouTube player only loads after a click. The
// `action` (data-action) belongs to the check in the Worker: every form has its own action.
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

// The script is loaded once, even when there is more than one form
let scriptPromise: Promise<TurnstileApi> | null = null

function loadScript(): Promise<TurnstileApi> {
  scriptPromise ??= new Promise((ok, error) => {
    if (window.turnstile) return ok(window.turnstile)
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? ok(window.turnstile) : error(new Error('geen turnstile')))
    s.onerror = () => {
      scriptPromise = null // a next attempt may try again
      error(new Error('script'))
    }
    document.head.append(s)
  })
  return scriptPromise
}

export function useTurnstile({ action, spot }: { action: string; spot: Ref<HTMLElement | null> }) {
  const sitekey = useRuntimeConfig().public.turnstileSitekey
  // True as long as Cloudflare shows a visible check box (then its space counts)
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

  // Puts the widget in place (once). `interaction-only`: it is only visible when Cloudflare asks for a check.
  async function load() {
    if (!sitekey || widgetId !== undefined || !spot.value) return
    widgetId = '' // taken at once, so that a second call does not make another widget
    try {
      const turnstile = await loadScript()
      widgetId = turnstile.render(spot.value!, {
        sitekey,
        action: action,
        appearance: 'interaction-only',
        // The visible check box is 300 px wide; if that does not fit in the card (narrow phone), then the compact
        // size (150 px) instead of distorting it or letting it stick out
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

  // Gives the token, or waits for it (at most 20 seconds)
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

  // A token works once: ask for a new one after every request
  function newToken() {
    token = ''
    if (widgetId && window.turnstile) window.turnstile.reset(widgetId)
  }

  // The form disappears (success): also clean up the check box of Cloudflare
  function cleanUp() {
    if (widgetId && window.turnstile) window.turnstile.remove(widgetId)
    widgetId = undefined
  }

  return { checkOpen, load, getToken, newToken, cleanUp }
}
