// Loading Google Analytics 4 (GA4) and sending page views. This file is only fetched (a separate
// chunk) when the visitor has chosen 'Accepteren', via app/plugins/analytics.client.ts; the build checks that the name of
// the Google host appears only here and not in the HTML or the main file (scripts/check-output.mjs).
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

  // GA4 expects the Arguments object in the dataLayer, not a normal list
  function gtag(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer?.push(arguments)
  }

  function load() {
    if (loaded) return
    loaded = true
    w.dataLayer = w.dataLayer ?? []
    w.gtag = gtag
    // 'Basic consent mode': the script is only added here, so there is no traffic to Google beforehand. Advertising storage
    // and data stay off at all times; only analytics is allowed (the visitor chose 'Accepteren').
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
      // The cookie does not live longer than the choice (12 months)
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

  // One page view per path. The same path (also with a hash or another utm) does not count again: that way it is not double,
  // even if the first view and the hook `page:finish` report the same page.
  async function sendPageView() {
    if (!loaded || off) return
    const pageUrl = pageLocation(location.href)
    const path = pathOf(pageUrl)
    if (path === lastPath) return
    lastPath = path
    const referrer = previousLocation || cleanReferrer(document.referrer)
    previousLocation = pageUrl
    // The head of the page is only changed after the navigation (Nuxt updates the title a little later): wait until the title
    // has changed (at most about 0.6 s), otherwise the new page gets the title of the previous one. At the first
    // view there is no previous title and nothing waits.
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

  // Starts or resumes measuring (the visitor chose 'Accepteren', now or earlier) and sends the current page
  function start() {
    off = false
    w[`ga-disable-${ANALYTICS_ID}`] = false
    if (loaded) gtag('consent', 'update', { analytics_storage: 'granted' })
    else load()
    lastPath = null
    previousTitle = null
    void sendPageView()
  }

  // Withdrawing or refusing after an earlier consent: send nothing any more (the script stays in memory until the page closes)
  function stop() {
    off = true
    w[`ga-disable-${ANALYTICS_ID}`] = true
    if (loaded) gtag('consent', 'update', { analytics_storage: 'denied' })
  }

  return { start, stop, sendPageView }
}
