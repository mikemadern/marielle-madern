// POST /api/newsletter: het losse aanmeldformulier voor de nieuwsbrief. Zet het e-mailadres (en als de bezoeker ze
// invulde, de voornaam en achternaam) op de lijst van Brevo (worker/brevo.mjs). Er is geen bevestigingsmail van
// Brevo (besluit van de eigenaar) en er komt geen mail aan Mariëlle. De bezoeker krijgt in alle gevallen hetzelfde
// antwoord, ook als het adres al bestond.
//
// Zelfde bescherming als de andere eindpunten (alles uit gedeeld.mjs): hostcontrole, Origin en JSON-maximum, honeypot,
// Turnstile met een eigen actie ('nieuwsbrief'), eigen limieten per IP-adres, per adres en voor de hele site.
//
// UIT tot de eigenaar de variabele NEWSLETTER_ENABLED op 'on' zet in wrangler.jsonc ("vars"): het formulier op de pagina
// komt pas in een volgende stap, samen met de privacytekst die erbij hoort. Zonder die variabele geeft het eindpunt 503.
// Benodigd verder: de secrets BREVO_API_KEY en TURNSTILE_SECRET, de variabele BREVO_LIST_ID en de drie limiet-
// bindingen voor de nieuwsbrief. Een andere hostname dan de toegestane: 403.
//
// Opslag: als er een database is (MESSAGES), staat de aanmelding daar alleen voor een nieuwe poging als Brevo even niet
// werkt (soort 'nieuwsbrief': naam = voornaam, extra = achternaam). Zodra de aanmelding klaar is (gelukt, afgekeurd of
// na 24 uur) worden adres en namen meteen gewist; de rij houdt alleen dag, soort, bron en status.
import { response, checkTurnstile, EMAIL, hostAllowed, readJson, tooOften } from './shared.mjs'
import { brevoEnabled, subscribe } from './brevo.mjs'
import { save, dayAmsterdam, mark, erase } from './storage.mjs'
import { safeName } from './texts.mjs'

export const PATH = '/api/newsletter'
// Er is alleen een adres, een paar namen en het token
export const MAX_REQUEST = 2048
// De actie die het Turnstile-widget in het formulier moet meegeven (data-action); Turnstile geeft hem terug
const TURNSTILE_ACTION = 'newsletter'
export const SOURCE = 'form'

export const configured = (env) =>
  Boolean(
    env.NEWSLETTER_ENABLED === 'on' &&
    brevoEnabled(env) &&
    env.TURNSTILE_SECRET &&
    env.RATE_LIMIT_NEWSLETTER_IP &&
    env.RATE_LIMIT_NEWSLETTER_ADDRESS &&
    env.RATE_LIMIT_NEWSLETTER_GLOBAL,
  )

// Een naam: alleen tekst die door veiligeNaam komt (maximaal 60 tekens); al het andere (geen tekst, een lijst, te lang,
// een link, cijfers) geeft undefined en wordt gewoon weggelaten.
const name = (value) => (typeof value === 'string' ? (safeName(value, 60) ?? undefined) : undefined)

// Controleert de velden. Alleen het adres is verplicht. De namen zijn optioneel: een naam die geen tekst is, te lang is
// of niet 'gewoon' is (veiligeNaam) wordt weggelaten en nooit afgewezen.
export function check(input) {
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  if (!email || email.length > 254 || !EMAIL.test(email))
    return { error: 'invalid', field: 'email' }
  const token = typeof input.token === 'string' ? input.token : ''
  if (!token || token.length > 2048) return { error: 'verification_failed' }
  return {
    email,
    token,
    firstName: name(input.firstName),
    lastName: name(input.lastName),
  }
}

// Geeft een Response voor een verzoek aan /api/newsletter (de router stuurt alleen dat pad hierheen).
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (request.method !== 'POST') return response(405, { error: 'method' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { error: 'host_not_allowed' })
  if (!configured(env)) return response(503, { error: 'disabled' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: een veld dat een mens niet ziet. Is het gevuld, dan doen we alsof het gelukt is en doen niets.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input)
  if (v.error) return response(400, { error: v.error, ...(v.field ? { field: v.field } : {}) })

  // Turnstile: het token moet voor onze hostname en voor de actie van dit formulier zijn uitgegeven
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Eigen limieten per minuut (los van de andere formulieren), met een vroege stop
  const ip = request.headers.get('cf-connecting-ip') ?? 'geen-ip'
  if (
    await tooOften(env, [
      [env.RATE_LIMIT_NEWSLETTER_IP, `nieuwsbrief-ip:${ip}`],
      [env.RATE_LIMIT_NEWSLETTER_ADDRESS, `nieuwsbrief-adres:${v.email.toLowerCase()}`],
      [env.RATE_LIMIT_NEWSLETTER_GLOBAL, null],
    ])
  )
    return response(429, { error: 'too_many_requests' }, { 'retry-after': '60' })

  const now = deps.now?.() ?? new Date()
  const day = dayAmsterdam(now)
  // Eerst opslaan (als er een database is), alleen voor een nieuwe poging als Brevo even niet werkt
  const id = await save(
    env,
    {
      kind: 'newsletter',
      subject: SOURCE,
      name: v.firstName ?? null,
      email: v.email,
      extra: v.lastName ? { lastName: v.lastName } : null,
    },
    now,
  )
  const result = await subscribe(env, deps, {
    email: v.email,
    source: SOURCE,
    day,
    firstName: v.firstName,
    lastName: v.lastName,
  })
  // Klaar (gelukt of voorgoed afgekeurd): de status bijwerken en adres en namen meteen wissen
  if (result === 'ok' || result === 'permanent') {
    await mark(env, id, 'primary', result, now)
    await erase(env, id)
  } else if (id) {
    // Tijdelijk mislukt (Brevo of de sleutel): de rij blijft op `wacht` voor de Cron, de bezoeker hoort dat het is
    // aangekomen. Zonder opgeslagen rij kan niets later worden gedaan: dan krijgt de bezoeker de fout.
    await mark(env, id, 'primary', result, now)
  }
  if (result === 'ok') return response(200, { ok: true })
  if (result === 'permanent') return response(400, { error: 'invalid', field: 'email' })
  if (id) return response(200, { ok: true, delayed: true })
  return response(503, { error: 'unavailable' })
}
