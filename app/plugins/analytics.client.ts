// Meten met Google Analytics 4 (GA4), alleen na toestemming (variant A in analytics-techniek.md).
//
// - Zonder keuze of na 'Weigeren' laadt er niets van Google en zet de site geen cookie. In de voorgebouwde HTML staat geen
//   Google-verzoek en geen Google-host: het script wordt pas in de browser toegevoegd, na 'Accepteren' (app/analytics/ga.ts, een
//   aparte chunk die dan pas wordt opgehaald). Geen preconnect of preload vooraf. (Het meetid is een publiek id en staat wel
//   in de code.)
// - De schakelaar `runtimeConfig.public.metenAan` staat aan samen met de banner (CookieKaart), de knop 'Cookie-instellingen' in
//   de voet en de privacytekst. Staat hij uit, dan doet deze plugin niets: geen script, geen opslag lezen, geen cookie
//   lezen of wissen.
// - GA4 laadt alleen op de hostnamen in `metenHosts` (het echte domein), nooit op previews en workers.dev. Op een preview
//   werkt de banner wel (de keuze wordt bewaard), zodat hij te beoordelen is; er wordt dan niets gemeten.
// - De banner en 'Cookie-instellingen' gebruiken `useNuxtApp().$meten`: `gelezen` (de opgeslagen keuze is gelezen), `keuze`
//   (`{ ga, t }` of null) en `kies('ja' | 'nee')`.
import {
  CONSENT_KEY,
  domainCandidates,
  gaCookieNames,
  hostAllowed,
  consentText,
  readConsent,
  deleteText,
  type GaConsent,
  type Consent,
} from '~/analytics/core'

type Ga = ReturnType<typeof import('~/analytics/ga').makeGa>

export default defineNuxtPlugin((nuxtApp) => {
  const config = useRuntimeConfig().public
  const enabled = config.analyticsEnabled === true
  const keuze = shallowRef<Consent | null>(null)
  // Pas na het lezen van de opgeslagen keuze weet de banner of er een keuze is (anders zou hij even flitsen voor wie al koos)
  const choiceRead = ref(false)
  let ga: Ga | null = null
  let gaPromise: Promise<Ga> | null = null
  // Als local storage niet bruikbaar is (privémodus, geblokkeerd), onthouden we de keuze voor deze sessie in het geheugen
  let memory: string | null = null

  function read(): Consent | null {
    let tekst: string | null = memory
    try {
      tekst = localStorage.getItem(CONSENT_KEY) ?? memory
    } catch {
      // niet beschikbaar: geheugen
    }
    return readConsent(tekst, Date.now())
  }

  function save(value: GaConsent) {
    const tekst = consentText(value, Date.now())
    memory = tekst
    try {
      localStorage.setItem(CONSENT_KEY, tekst)
    } catch {
      // niet beschikbaar: alleen het geheugen
    }
  }

  // Wist de cookies van GA4 (`_ga`, `_ga_*`) op de host en op de bovenliggende domeinen
  function cleanUpCookies() {
    for (const naam of gaCookieNames(document.cookie)) {
      document.cookie = deleteText(naam)
      for (const domain of domainCandidates(location.hostname))
        document.cookie = deleteText(naam, domain)
    }
  }

  function isAllowed(): boolean {
    return hostAllowed(location.hostname, String(config.analyticsHosts ?? ''))
  }

  // Haalt de chunk met GA4 op (één keer). Alleen aanroepen na 'Accepteren'.
  function getGa(): Promise<Ga> {
    gaPromise ??= import('~/analytics/ga').then((m) => (ga = m.makeGa()))
    return gaPromise
  }

  async function begin() {
    const g = await getGa()
    // Is de keuze intussen veranderd (bijvoorbeeld 'Weigeren' tijdens het laden), dan niets starten
    if (keuze.value?.ga === 'ja') g.start()
  }

  // De bezoeker kiest (banner of 'Cookie-instellingen'). Zonder deze aanroep of een eerdere keuze wordt er niets geladen.
  function choose(value: GaConsent) {
    if (!enabled) return
    save(value)
    keuze.value = read()
    if (value === 'ja') {
      if (isAllowed()) void begin()
    } else {
      ga?.stop()
      cleanUpCookies()
    }
  }

  if (enabled) {
    nuxtApp.hook('app:mounted', () => {
      keuze.value = read()
      choiceRead.value = true
      if (keuze.value?.ga === 'ja') {
        if (isAllowed()) void begin()
      } else {
        // Geen keuze, geweigerd of verlopen: restanten van de oude site of van een eerdere keuze opruimen
        cleanUpCookies()
      }
    })
    nuxtApp.hook('page:finish', () => void ga?.sendPageView())
    // Een onbekend adres toont de foutpagina zonder dat `page:finish` komt: ook dat is een paginaweergave
    watch(useError(), () => void ga?.sendPageView())
  }

  return {
    provide: {
      analytics: { enabled, choiceRead: readonly(choiceRead), keuze: readonly(keuze), choose },
    },
  }
})
