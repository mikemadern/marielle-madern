// Het laden van Google Analytics 4 (GA4) en het sturen van paginaweergaven. Dit bestand wordt pas opgehaald (een aparte
// chunk) als de bezoeker 'Accepteren' heeft gekozen, via app/plugins/analytics.client.ts; de bouw controleert dat de naam van
// de Google-host alleen hier voorkomt en niet in de HTML of het hoofdbestand (scripts/check-output.mjs).
import { nextTick } from 'vue'
import { ANALYTICS_ID, pathOf, pageLocation, cleanReferrer } from './core'

type GtagWindow = Window & {
  dataLayer?: unknown[]
  gtag?: (...args: unknown[]) => void
} & Record<string, unknown>

export function makeGa() {
  const w = window as unknown as GtagWindow
  let loaded = false
  let off = false
  let lastPath: string | null = null
  let previousLocation = ''
  let previousTitle: string | null = null

  // GA4 verwacht het Arguments-object in de dataLayer, geen gewone lijst
  function gtag(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer?.push(arguments)
  }

  function load() {
    if (loaded) return
    loaded = true
    w.dataLayer = w.dataLayer ?? []
    w.gtag = gtag
    // 'Basic consent mode': het script wordt pas hier toegevoegd, dus er is vooraf geen verkeer naar Google. Advertentieopslag
    // en -gegevens blijven altijd uit; alleen analytics is toegestaan (de bezoeker koos 'Accepteren').
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    })
    gtag('js', new Date())
    gtag('config', ANALYTICS_ID, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_flags: 'SameSite=Lax;Secure',
      // De cookie leeft niet langer dan de keuze (12 maanden)
      cookie_expires: 31536000,
    })
    const addTo = () => {
      const s = document.createElement('script')
      s.async = true
      s.setAttribute('fetchpriority', 'low')
      s.src = `https://www.googletagmanager.com/gtag/js?id=${ANALYTICS_ID}`
      document.head.append(s)
    }
    if ('requestIdleCallback' in window) window.requestIdleCallback(addTo, { timeout: 3000 })
    else setTimeout(addTo, 1)
  }

  // Eén paginaweergave per pad. Een gelijk pad (ook een hash of een andere utm) telt niet opnieuw: zo is het niet dubbel,
  // ook als de eerste weergave en de hook `page:finish` dezelfde pagina melden.
  async function sendPageView() {
    if (!loaded || off) return
    const pageUrl = pageLocation(location.href)
    const path = pathOf(pageUrl)
    if (path === lastPath) return
    lastPath = path
    const referrer = previousLocation || cleanReferrer(document.referrer)
    previousLocation = pageUrl
    // De kop van de pagina wordt pas na de navigatie aangepast (Nuxt werkt de titel iets later bij): wacht tot de titel
    // veranderd is (hoogstens ongeveer 0,6 s), anders krijgt de nieuwe pagina de titel van de vorige. Bij de eerste
    // weergave is er geen vorige titel en wacht er niets.
    await nextTick()
    for (let i = 0; previousTitle !== null && document.title === previousTitle && i < 24; i++)
      await new Promise((r) => setTimeout(r, 25))
    if (off) return
    previousTitle = document.title
    gtag('event', 'page_view', {
      page_location: pageUrl,
      page_title: document.title,
      ...(referrer ? { page_referrer: referrer } : {}),
    })
  }

  // Start of hervat het meten (de bezoeker koos 'Accepteren', nu of eerder) en stuurt de huidige pagina
  function start() {
    off = false
    w[`ga-disable-${ANALYTICS_ID}`] = false
    if (loaded) gtag('consent', 'update', { analytics_storage: 'granted' })
    else load()
    lastPath = null
    previousTitle = null
    void sendPageView()
  }

  // Intrekken of weigeren na een eerdere toestemming: niets meer sturen (het script blijft in het geheugen tot de pagina sluit)
  function stop() {
    off = true
    w[`ga-disable-${ANALYTICS_ID}`] = true
    if (loaded) gtag('consent', 'update', { analytics_storage: 'denied' })
  }

  return { start, stop, sendPageView }
}
