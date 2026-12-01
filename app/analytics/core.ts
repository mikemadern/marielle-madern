// Kern van het meten met Google Analytics 4 (GA4): alleen pure functies, zonder Nuxt, Vue of browser, zodat ze met
// `node --test` te testen zijn (tests/analytics-core.test.mjs). De plugin die dit gebruikt staat in app/plugins/analytics.client.ts,
// het laden van GA4 zelf in app/analytics/ga.ts (een aparte chunk die alleen na 'Accepteren' wordt opgehaald).
// Bewust niet in app/utils: dat is voor functies die Nuxt overal automatisch beschikbaar maakt.
// Ontwerp en bronnen: analytics-techniek.md in de gedeelde map. Kort: GA4 laadt alleen na 'Accepteren' (variant A).

// Het meetid van de property (publiek, geen geheim; dezelfde property als de oude site)
export const ANALYTICS_ID = 'G-BGT61CLPN3'

// De keuze van de bezoeker staat in local storage: geen cookie, geen id, geen persoonsgegeven (alleen ja of nee en een datum)
export const CONSENT_KEY = 'mm-keuze'
// Versie 2: een keuze uit de voorbereidende versie (v1, toen er nog geen banner was) geldt niet. Niemand heeft 'ja' zonder dat
// de banner is getoond; wie nog een v1-waarde heeft, krijgt de banner opnieuw.
const CONSENT_VERSION = 2
// Een keuze geldt 12 maanden, daarna vraagt de banner opnieuw
export const CONSENT_VALID_MS = 365 * 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export type GaConsent = 'ja' | 'nee'
export interface Consent {
  ga: GaConsent
  t: number
}

// Leest de opgeslagen tekst. Alles wat niet klopt (geen JSON, andere versie, onbekende waarde, verlopen, uit de
// toekomst) geeft null: dan is er geen keuze en vraagt de banner opnieuw. Er wordt nooit 'ja' aangenomen.
export function readConsent(tekst: string | null | undefined, now: number): Consent | null {
  if (!tekst) return null
  let o: unknown
  try {
    o = JSON.parse(tekst)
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

// De hostnamen waarop GA4 mag laden: exact, kleine letters, komma-gescheiden (voor het testadres en previews dus nooit)
export function hostAllowed(host: string, list: string): boolean {
  const h = host.trim().toLowerCase()
  if (!h) return false
  return list
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .includes(h)
}

// Alleen deze parameters van de querystring gaan mee (voor campagnes, bijvoorbeeld links in de nieuwsbrief); de rest nooit
const ALLOWED_PARAMETERS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']

// De locatie die we naar GA4 sturen: oorsprong en pad, zonder hash, en van de querystring alleen de utm-parameters.
// Zo komt er nooit een persoonsgegeven of een los id uit een URL mee, ook niet als dat ooit verandert.
export function pageLocation(href: string): string {
  const u = new URL(href)
  const off = new URL(u.origin + u.pathname)
  for (const naam of ALLOWED_PARAMETERS) {
    const value = u.searchParams.get(naam)
    if (value) off.searchParams.set(naam, value.slice(0, 100))
  }
  return off.toString()
}

// De verwijzer: alleen oorsprong en pad (geen querystring of hash van een andere site). Leeg of ongeldig geeft ''.
export function cleanReferrer(referrer: string): string {
  try {
    const u = new URL(referrer)
    return u.origin + u.pathname
  } catch {
    return ''
  }
}

// De pagina waar een paginaweergave bij hoort: het pad. Alleen een ander pad is een nieuwe paginaweergave
// (een hash zoals #bladmuziek of een andere utm is dat niet).
export function pathOf(pageUrl: string): string {
  return new URL(pageUrl).pathname
}

// Cookies van GA4: `_ga` en `_ga_<id>`. De exacte naam van het tweede cookie is niet bevestigd, dus op voorvoegsel.
export function gaCookieNames(cookies: string): string[] {
  return cookies
    .split(';')
    .map((c) => c.split('=')[0]?.trim() ?? '')
    .filter((naam) => naam === '_ga' || naam.startsWith('_ga_'))
}

// De domeinen waarop een cookie gezet kan zijn: de hostnaam zelf en elk bovenliggend domein met minstens twee delen
// (GA4 zet het cookie standaard op het domein plus een subdomein hoger, 'auto'). Een IP-adres of 'localhost': alleen de host.
export function domainCandidates(hostname: string): string[] {
  const h = hostname.toLowerCase()
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':')) return []
  const parts = h.split('.')
  const list: string[] = []
  for (let i = 0; i <= parts.length - 2; i++) list.push(parts.slice(i).join('.'))
  return list
}

// De tekst om één cookie te wissen (geldt voor `document.cookie = ...`); zonder domein voor het cookie op de host zelf
export function deleteText(naam: string, domain?: string): string {
  return `${naam}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/${domain ? `; domain=${domain}` : ''}`
}
