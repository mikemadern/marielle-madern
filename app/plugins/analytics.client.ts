// Measuring with Google Analytics 4 (GA4), only after consent (variant A in analytics-techniek.md).
//
// - Without a choice or after 'Weigeren' nothing loads from Google and the site sets no cookie. In the prebuilt HTML there is no
//   Google request and no Google host: the script is only added in the browser, after 'Accepteren' (app/analytics/ga.ts, a
//   separate chunk that is only fetched then). No preconnect or preload beforehand. (The measurement id is a public id and is in
//   the code.)
// - The switch `runtimeConfig.public.analyticsEnabled` is on together with the banner (CookieCard), the button 'Cookie-instellingen' in
//   the footer and the privacy text. If it is off, this plugin does nothing: no script, no reading of storage, no reading
//   or deleting of cookies.
// - GA4 only loads on the host names in `analyticsHosts` (the real domain), never on previews and the test address. On a preview
//   the banner does work (the choice is stored), so that it can be reviewed; nothing is measured then.
// - The banner and 'Cookie-instellingen' use `useNuxtApp().$analytics`: `enabled`, `choiceRead` (the stored choice has been read), `keuze`
//   (`{ ga, t }` or null) and `choose('ja' | 'nee')`.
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
  // Only after reading the stored choice does the banner know whether there is a choice (otherwise it would flash briefly for those who already chose)
  const choiceRead = ref(false)
  let ga: Ga | null = null
  let gaPromise: Promise<Ga> | null = null
  // If local storage is not usable (private mode, blocked), we remember the choice for this session in memory
  let memory: string | null = null

  function read(): Consent | null {
    let text: string | null = memory
    try {
      text = localStorage.getItem(CONSENT_KEY) ?? memory
    } catch {
      // not available: memory
    }
    return readConsent(text, Date.now())
  }

  function save(value: GaConsent) {
    const text = consentText(value, Date.now())
    memory = text
    try {
      localStorage.setItem(CONSENT_KEY, text)
    } catch {
      // not available: memory only
    }
  }

  // Deletes the cookies of GA4 (`_ga`, `_ga_*`) on the host and on the parent domains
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

  // Fetches the chunk with GA4 (once). Only call after 'Accepteren'.
  function getGa(): Promise<Ga> {
    gaPromise ??= import('~/analytics/ga').then((m) => (ga = m.makeGa()))
    return gaPromise
  }

  async function begin() {
    const g = await getGa()
    // If the choice has changed in the meantime (for example 'Weigeren' while loading), start nothing
    if (keuze.value?.ga === 'ja') g.start()
  }

  // The visitor chooses (banner or 'Cookie-instellingen'). Without this call or an earlier choice nothing is loaded.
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
        // No choice, refused or expired: clean up leftovers of the old site or of an earlier choice
        cleanUpCookies()
      }
    })
    nuxtApp.hook('page:finish', () => void ga?.sendPageView())
    // An unknown address shows the error page without `page:finish` coming: that is a page view too
    watch(useError(), () => void ga?.sendPageView())
  }

  return {
    provide: {
      analytics: { enabled, choiceRead: readonly(choiceRead), keuze: readonly(keuze), choose },
    },
  }
})
