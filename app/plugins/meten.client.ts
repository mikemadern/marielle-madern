// Meten met Google Analytics 4 (GA4), alleen na toestemming (variant A in analytics-techniek.md).
//
// - Zonder keuze of na 'Weigeren' laadt er niets van Google en zet de site geen cookie. In de voorgebouwde HTML staat geen
//   Google-verzoek en geen Google-host: het script wordt pas in de browser toegevoegd, na 'Accepteren' (app/meten/ga.ts, een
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
  KEUZE_SLEUTEL,
  domeinKandidaten,
  gaCookieNamen,
  hostToegestaan,
  keuzeTekst,
  leesKeuze,
  wisTekst,
  type GaKeuze,
  type Keuze,
} from '~/meten/kern'

type Ga = ReturnType<typeof import('~/meten/ga').maakGa>

export default defineNuxtPlugin((nuxtApp) => {
  const config = useRuntimeConfig().public
  const aan = config.metenAan === true
  const keuze = shallowRef<Keuze | null>(null)
  // Pas na het lezen van de opgeslagen keuze weet de banner of er een keuze is (anders zou hij even flitsen voor wie al koos)
  const gelezen = ref(false)
  let ga: Ga | null = null
  let gaBelofte: Promise<Ga> | null = null
  // Als local storage niet bruikbaar is (privémodus, geblokkeerd), onthouden we de keuze voor deze sessie in het geheugen
  let geheugen: string | null = null

  function lees(): Keuze | null {
    let tekst: string | null = geheugen
    try {
      tekst = localStorage.getItem(KEUZE_SLEUTEL) ?? geheugen
    } catch {
      // niet beschikbaar: geheugen
    }
    return leesKeuze(tekst, Date.now())
  }

  function bewaar(waarde: GaKeuze) {
    const tekst = keuzeTekst(waarde, Date.now())
    geheugen = tekst
    try {
      localStorage.setItem(KEUZE_SLEUTEL, tekst)
    } catch {
      // niet beschikbaar: alleen het geheugen
    }
  }

  // Wist de cookies van GA4 (`_ga`, `_ga_*`) op de host en op de bovenliggende domeinen
  function ruimCookiesOp() {
    for (const naam of gaCookieNamen(document.cookie)) {
      document.cookie = wisTekst(naam)
      for (const domein of domeinKandidaten(location.hostname))
        document.cookie = wisTekst(naam, domein)
    }
  }

  function mag(): boolean {
    return hostToegestaan(location.hostname, String(config.metenHosts ?? ''))
  }

  // Haalt de chunk met GA4 op (één keer). Alleen aanroepen na 'Accepteren'.
  function haalGa(): Promise<Ga> {
    gaBelofte ??= import('~/meten/ga').then((m) => (ga = m.maakGa()))
    return gaBelofte
  }

  async function begin() {
    const g = await haalGa()
    // Is de keuze intussen veranderd (bijvoorbeeld 'Weigeren' tijdens het laden), dan niets starten
    if (keuze.value?.ga === 'ja') g.start()
  }

  // De bezoeker kiest (banner of 'Cookie-instellingen'). Zonder deze aanroep of een eerdere keuze wordt er niets geladen.
  function kies(waarde: GaKeuze) {
    if (!aan) return
    bewaar(waarde)
    keuze.value = lees()
    if (waarde === 'ja') {
      if (mag()) void begin()
    } else {
      ga?.stop()
      ruimCookiesOp()
    }
  }

  if (aan) {
    nuxtApp.hook('app:mounted', () => {
      keuze.value = lees()
      gelezen.value = true
      if (keuze.value?.ga === 'ja') {
        if (mag()) void begin()
      } else {
        // Geen keuze, geweigerd of verlopen: restanten van de oude site of van een eerdere keuze opruimen
        ruimCookiesOp()
      }
    })
    nuxtApp.hook('page:finish', () => void ga?.stuurPaginaweergave())
    // Een onbekend adres toont de foutpagina zonder dat `page:finish` komt: ook dat is een paginaweergave
    watch(useError(), () => void ga?.stuurPaginaweergave())
  }

  return {
    provide: {
      meten: { aan, gelezen: readonly(gelezen), keuze: readonly(keuze), kies },
    },
  }
})
