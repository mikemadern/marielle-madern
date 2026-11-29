// Het laden van Google Analytics 4 (GA4) en het sturen van paginaweergaven. Dit bestand wordt pas opgehaald (een aparte
// chunk) als de bezoeker 'Accepteren' heeft gekozen, via app/plugins/meten.client.ts; de bouw controleert dat de naam van
// de Google-host alleen hier voorkomt en niet in de HTML of het hoofdbestand (scripts/controle-uitvoer.mjs).
import { nextTick } from 'vue'
import { METEN_ID, padVan, paginaLocatie, schoneVerwijzer } from './kern'

type GtagVenster = Window & {
  dataLayer?: unknown[]
  gtag?: (...args: unknown[]) => void
} & Record<string, unknown>

export function maakGa() {
  const w = window as unknown as GtagVenster
  let geladen = false
  let uit = false
  let laatstePad: string | null = null
  let vorigeLocatie = ''
  let vorigeTitel: string | null = null

  // GA4 verwacht het Arguments-object in de dataLayer, geen gewone lijst
  function gtag(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer?.push(arguments)
  }

  function laad() {
    if (geladen) return
    geladen = true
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
    gtag('config', METEN_ID, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_flags: 'SameSite=Lax;Secure',
      // De cookie leeft niet langer dan de keuze (12 maanden)
      cookie_expires: 31536000,
    })
    const voegToe = () => {
      const s = document.createElement('script')
      s.async = true
      s.setAttribute('fetchpriority', 'low')
      s.src = `https://www.googletagmanager.com/gtag/js?id=${METEN_ID}`
      document.head.append(s)
    }
    if ('requestIdleCallback' in window) window.requestIdleCallback(voegToe, { timeout: 3000 })
    else setTimeout(voegToe, 1)
  }

  // Eén paginaweergave per pad. Een gelijk pad (ook een hash of een andere utm) telt niet opnieuw: zo is het niet dubbel,
  // ook als de eerste weergave en de hook `page:finish` dezelfde pagina melden.
  async function stuurPaginaweergave() {
    if (!geladen || uit) return
    const locatie = paginaLocatie(location.href)
    const pad = padVan(locatie)
    if (pad === laatstePad) return
    laatstePad = pad
    const verwijzer = vorigeLocatie || schoneVerwijzer(document.referrer)
    vorigeLocatie = locatie
    // De kop van de pagina wordt pas na de navigatie aangepast (Nuxt werkt de titel iets later bij): wacht tot de titel
    // veranderd is (hoogstens ongeveer 0,6 s), anders krijgt de nieuwe pagina de titel van de vorige. Bij de eerste
    // weergave is er geen vorige titel en wacht er niets.
    await nextTick()
    for (let i = 0; vorigeTitel !== null && document.title === vorigeTitel && i < 24; i++)
      await new Promise((r) => setTimeout(r, 25))
    if (uit) return
    vorigeTitel = document.title
    gtag('event', 'page_view', {
      page_location: locatie,
      page_title: document.title,
      ...(verwijzer ? { page_referrer: verwijzer } : {}),
    })
  }

  // Start of hervat het meten (de bezoeker koos 'Accepteren', nu of eerder) en stuurt de huidige pagina
  function start() {
    uit = false
    w[`ga-disable-${METEN_ID}`] = false
    if (geladen) gtag('consent', 'update', { analytics_storage: 'granted' })
    else laad()
    laatstePad = null
    vorigeTitel = null
    void stuurPaginaweergave()
  }

  // Intrekken of weigeren na een eerdere toestemming: niets meer sturen (het script blijft in het geheugen tot de pagina sluit)
  function stop() {
    uit = true
    w[`ga-disable-${METEN_ID}`] = true
    if (geladen) gtag('consent', 'update', { analytics_storage: 'denied' })
  }

  return { start, stop, stuurPaginaweergave }
}
