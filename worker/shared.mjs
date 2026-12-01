// Gedeelde stappen van de eindpunten van de Worker (bladmuziek en contact): antwoorden, hostcontrole, het verzoek
// lezen en controleren, Turnstile, limieten en Resend. Geen logging van gegevens van bezoekers (de opslag staat in opslag.mjs).

export const RESEND = 'https://api.resend.com/emails'
export const TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/

// Alleen op deze adressen doet de Worker iets. Een preview-adres en het gewone workers.dev-adres krijgen 403,
// ook als de Turnstile-widget ze toestaat (dat hangt dus niet af van een instelling van de eigenaar). Een
// code-constante: het echte domein en www kunnen niet per ongeluk uit een instelling verdwijnen. Bewust uitbreiden
// kan met de optionele, niet-geheime variabele TOEGESTANE_HOSTS (komma-gescheiden hostnamen, exact, geen wildcard):
// die staat in wrangler.jsonc ("vars"), want de Worker wordt vanuit dat bestand beheerd en Cloudflare staat
// variabelen in het dashboard dan niet toe; zie de README.
export const TOEGESTANE_HOSTS = ['mariellemadern.nl', 'www.mariellemadern.nl']

export const hostAllowed = (env, hostname) =>
  [
    ...TOEGESTANE_HOSTS,
    ...String(env.TOEGESTANE_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  ].includes(hostname.toLowerCase())

export const response = (status, body = {}, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  })

// Sleutel voor een limiet: een HMAC (met het Turnstile-geheim als sleutel) van het adres of het IP-adres, in hex.
// Zo staat het adres zelf nergens en is de sleutel niet terug te rekenen door iemand zonder het geheim.
// De limiet-binding houdt alleen een teller in het geheugen bij; er wordt niets bewaard of gelogd.
export async function rateLimitKey(env, tekst) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.TURNSTILE_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const hash = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(tekst))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Leest de body gestreamd en stopt zodra hij groter is dan het maximum (geeft dan null)
export async function readLimited(request, max) {
  if (!request.body) return ''
  const reader = request.body.getReader()
  const pieces = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel()
      return null
    }
    pieces.push(value)
  }
  return new TextDecoder().decode(await new Blob(pieces).arrayBuffer())
}

// Controleert herkomst, inhoudstype en grootte en leest de JSON. Geeft { antwoord } bij een fout, anders { invoer }.
export async function readJson(request, url, max) {
  // Eenvoudig filter tegen gebruik vanaf andere pagina's in een browser (geen verificatie, zie boven)
  if (request.headers.get('origin') !== url.origin)
    return { response: response(403, { fout: 'verboden' }) }
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json'))
    return { response: response(415, { fout: 'inhoudstype' }) }
  if (Number(request.headers.get('content-length') ?? 0) > max)
    return { response: response(413, { fout: 'te_groot' }) }
  let input
  try {
    // Gestreamd en met een maximum, ook als er geen content-length is
    const tekst = await readLimited(request, max)
    if (tekst === null) return { response: response(413, { fout: 'te_groot' }) }
    input = JSON.parse(tekst)
  } catch {
    return { response: response(400, { fout: 'ongeldig' }) }
  }
  if (input === null || typeof input !== 'object')
    return { response: response(400, { fout: 'ongeldig' }) }
  return { input }
}

// Turnstile (zonder het adres van de bezoeker door te geven). Geeft null als het klopt, anders een antwoord.
// Het token moet voor onze eigen hostname en voor deze actie zijn uitgegeven (anders kan een token van een
// andere site, met een eigen widget, of van het andere formulier hier worden gebruikt). Ontbreekt een van de
// twee in het antwoord van Turnstile: weigeren.
export async function checkTurnstile(env, deps, token, url, action) {
  let check
  try {
    const res = await deps.fetch(TURNSTILE, {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
    })
    check = await res.json()
  } catch {
    return response(503, { fout: 'tijdelijk_niet_beschikbaar' })
  }
  if (!check?.success || check.hostname !== url.hostname || check.action !== action)
    return response(400, { fout: 'controle_mislukt' })
  return null
}

// Limieten per minuut, in de gegeven volgorde en met een vroege stop (een geblokkeerd verzoek telt niet mee voor de
// volgende limiet). Elke regel is [limiet-binding, tekst]; tekst null is de limiet voor de hele site. Geeft true als
// een limiet is bereikt.
export async function tooOften(env, lines) {
  for (const [rateLimit, tekst] of lines) {
    const key = tekst === null ? 'algemeen' : await rateLimitKey(env, tekst)
    if (!(await rateLimit.limit({ key: key })).success) return true
  }
  return false
}

// Stuurt een mail via Resend. Uitkomst: 'ok'; 'limiet' (de daglimiet of maandlimiet van Resend: 429); 'later' (een
// tijdelijke fout: 5xx of geen verbinding, een nieuwe poging kan slagen); 'permanent' (een andere 4xx, bijvoorbeeld
// een ongeldig adres: opnieuw proberen helpt niet). Met een `sleutel` krijgt het verzoek een Idempotency-Key: Resend
// verstuurt dezelfde sleutel binnen 24 uur maar één keer, dus een herhaling kan geen dubbele mail geven.
export async function sendMail(env, deps, mail, sender, key) {
  let res
  try {
    res = await deps.fetch(RESEND, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
        ...(key ? { 'idempotency-key': key } : {}),
      },
      body: JSON.stringify({ from: sender, ...mail }),
    })
  } catch {
    return 'later'
  }
  if (res.ok) return 'ok'
  if (res.status === 429) return 'limiet'
  return res.status >= 500 ? 'later' : 'permanent'
}
