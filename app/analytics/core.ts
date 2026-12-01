// The core of measuring with Google Analytics 4 (GA4): pure functions only, without Nuxt, Vue or a browser, so that they can be
// tested with `node --test` (tests/analytics-core.test.mjs). The plugin that uses this is app/plugins/analytics.client.ts,
// the loading of GA4 itself is in app/analytics/ga.ts (a separate chunk that is only fetched after 'Accepteren').
// Deliberately not in app/utils: that is for functions that Nuxt makes available everywhere automatically.
// Design and sources: analytics-techniek.md in the shared folder. In short: GA4 only loads after 'Accepteren' (variant A).

// The measurement id of the property (public, not a secret; the same property as the old site)
export const ANALYTICS_ID = 'G-BGT61CLPN3'

// The choice of the visitor is in local storage: no cookie, no id, no personal data (only yes or no and a date)
export const CONSENT_KEY = 'mm-consent'
// Version 2: a choice from the preparatory version (v1, when there was no banner yet) does not count. Nobody has 'ja' without
// the banner having been shown; whoever still has a v1 value gets the banner again.
const CONSENT_VERSION = 2
// A choice is valid for 12 months, after that the banner asks again
export const CONSENT_VALID_MS = 365 * 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export type GaConsent = 'ja' | 'nee'
export interface Consent {
  ga: GaConsent
  t: number
}

// Reads the stored text. Anything that is wrong (not JSON, another version, unknown value, expired, from the
// future) gives null: then there is no choice and the banner asks again. 'ja' is never assumed.
export function readConsent(text: string | null | undefined, now: number): Consent | null {
  if (!text) return null
  let o: unknown
  try {
    o = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null) return null
  const { v, ga, t } = o as Record<string, unknown>
  if (v !== CONSENT_VERSION) return null
  if (ga !== 'ja' && ga !== 'nee') return null
  if (typeof t !== 'number' || !Number.isFinite(t)) return null
  if (t > now + DAY_MS) return null
  if (now - t > CONSENT_VALID_MS) return null
  return { ga, t }
}

export function consentText(ga: GaConsent, now: number): string {
  return JSON.stringify({ v: CONSENT_VERSION, ga, t: now })
}

// The host names where GA4 may load: exact, lower case, comma-separated (so never for the test address and previews)
export function hostAllowed(host: string, list: string): boolean {
  const h = host.trim().toLowerCase()
  if (!h) return false
  return list
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .includes(h)
}

// Only these parameters of the query string go along (for campaigns, for example links in the newsletter); never the rest
const ALLOWED_PARAMETERS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']

// The location that we send to GA4: origin and path, without hash, and of the query string only the utm parameters.
// That way no personal data or loose id from a URL ever goes along, even if that changes someday.
export function pageLocation(href: string): string {
  const u = new URL(href)
  const off = new URL(u.origin + u.pathname)
  for (const naam of ALLOWED_PARAMETERS) {
    const value = u.searchParams.get(naam)
    if (value) off.searchParams.set(naam, value.slice(0, 100))
  }
  return off.toString()
}

// The referrer: only origin and path (no query string or hash of another site). Empty or invalid gives ''.
export function cleanReferrer(referrer: string): string {
  try {
    const u = new URL(referrer)
    return u.origin + u.pathname
  } catch {
    return ''
  }
}

// The page that a page view belongs to: the path. Only another path is a new page view
// (a hash such as #sheet-music or another utm is not).
export function pathOf(pageUrl: string): string {
  return new URL(pageUrl).pathname
}

// GA4 cookies: `_ga` and `_ga_<id>`. The exact name of the second cookie is not confirmed, so it is matched by prefix.
export function gaCookieNames(cookies: string): string[] {
  return cookies
    .split(';')
    .map((c) => c.split('=')[0]?.trim() ?? '')
    .filter((naam) => naam === '_ga' || naam.startsWith('_ga_'))
}

// The domains where a cookie can be set: the host name itself and every parent domain with at least two parts
// (GA4 sets the cookie on the domain plus one subdomain up by default, 'auto'). An IP address or 'localhost': only the host.
export function domainCandidates(hostname: string): string[] {
  const h = hostname.toLowerCase()
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':')) return []
  const parts = h.split('.')
  const list: string[] = []
  for (let i = 0; i <= parts.length - 2; i++) list.push(parts.slice(i).join('.'))
  return list
}

// The text to delete one cookie (for `document.cookie = ...`); without a domain for the cookie on the host itself
export function deleteText(naam: string, domain?: string): string {
  return `${naam}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/${domain ? `; domain=${domain}` : ''}`
}
