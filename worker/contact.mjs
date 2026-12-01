// POST /api/contact: het contactformulier (algemene vragen en boekingen). Stuurt een mail aan Mariëlle (met het
// adres van de bezoeker als reply_to) en een bevestiging met alleen vaste tekst aan de bezoeker (Resend).
// Zelfde aanpak als de bladmuziek: Turnstile (actie 'contact'), eigen limieten, niets gelogd, en (als er een database is) 30 dagen bewaard als back-up (opslag.mjs).
//
// UIT tot de eigenaar de variabele CONTACT_ENABLED op 'on' zet in wrangler.jsonc ("vars"): zonder die variabele geeft het
// eindpunt 503. Benodigd: de secrets RESEND_API_KEY en TURNSTILE_SECRET (dezelfde als bij de bladmuziek) en de drie
// limiet-bindingen voor contact uit wrangler.jsonc. Een andere hostname dan de toegestane: 403.
import { response, checkTurnstile, EMAIL, hostAllowed, readJson, tooOften } from './shared.mjs'
import {
  ADDRESS_MARIELLE,
  SENDER,
  BOOKING_FIELDS,
  mailContactConfirmation,
  mailContactMarielle,
  SUBJECTS,
} from './texts.mjs'
import { save, sendAndMark } from './storage.mjs'

export const PATH = '/api/contact'
// 5.000 tekens kunnen tot 20 KB UTF-8 zijn, plus de overige velden en het token
export const MAX_REQUEST = 24 * 1024
export const MAX_MESSAGE = 5000
// De actie die het Turnstile-widget in het formulier moet meegeven (data-action); Turnstile geeft hem terug
const TURNSTILE_ACTION = 'contact'

export const configured = (env) =>
  Boolean(
    env.CONTACT_ENABLED === 'on' &&
    env.RESEND_API_KEY &&
    env.TURNSTILE_SECRET &&
    env.RATE_LIMIT_CONTACT_IP &&
    env.RATE_LIMIT_CONTACT_ADDRESS &&
    env.RATE_LIMIT_CONTACT_GLOBAL,
  )

// Een regel zonder stuurtekens en regeleinden, met een maximum aan tekens (niet bytes)
const singleLine = (text) => text.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()
const countCharacters = (text) => [...text].length

// Controleert de velden. Geeft { fout, veld } bij een fout, anders de schone waarden. De velden voor een boeking
// zijn allemaal optioneel (gewone tekstvelden) en tellen alleen mee als het onderwerp 'boeking' is.
export function check(input) {
  const name = typeof input.name === 'string' ? singleLine(input.name) : ''
  if (!name || countCharacters(name) > 100) return { error: 'invalid', field: 'name' }
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  if (!email || email.length > 254 || !EMAIL.test(email))
    return { error: 'invalid', field: 'email' }
  const subject = typeof input.subject === 'string' ? input.subject : ''
  if (!Object.hasOwn(SUBJECTS, subject)) return { error: 'invalid', field: 'subject' }
  // Regeleinden mogen in het bericht blijven; andere stuurtekens niet
  const message =
    typeof input.message === 'string'
      ? input.message
          .replace(/\r\n?/g, '\n')
          .replace(/[^\P{C}\n\t]/gu, ' ')
          .trim()
      : ''
  if (!message || countCharacters(message) > MAX_MESSAGE)
    return { error: 'invalid', field: 'message' }
  const token = typeof input.token === 'string' ? input.token : ''
  if (!token || token.length > 2048) return { error: 'verification_failed' }

  const booking = {}
  if (subject === 'booking') {
    for (const field of Object.keys(BOOKING_FIELDS)) {
      const value = input[field]
      if (value === undefined || value === null || value === '') continue
      const text = typeof value === 'number' ? String(value) : value
      if (typeof text !== 'string') return { error: 'invalid', field }
      const clean = singleLine(text)
      if (!clean) continue
      // Gewone tekstvelden ('een zondag in maart', 'ongeveer 200', 'nog niet bekend' zijn goede antwoorden)
      const max = field === 'playTimes' ? 200 : 100
      if (countCharacters(clean) > max) return { error: 'invalid', field }
      booking[field] = clean
    }
  }
  return { name, email, subject, message, token, booking }
}

// Geeft een Response voor een verzoek aan /api/contact (de router stuurt alleen dat pad hierheen).
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (request.method !== 'POST') return response(405, { error: 'method' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { error: 'host_not_allowed' })
  if (!configured(env)) return response(503, { error: 'disabled' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: een veld dat een mens niet ziet. Is het gevuld, dan doen we alsof het gelukt is en sturen niets.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input)
  if (v.error) return response(400, { error: v.error, ...(v.field ? { field: v.field } : {}) })

  // Turnstile: het token moet voor onze hostname en voor de actie van dit formulier zijn uitgegeven (een token van
  // het formulier voor de bladmuziek werkt hier dus niet)
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Eigen limieten per minuut voor dit eindpunt (los van de bladmuziek), met een vroege stop: per IP-adres (alleen
  // voor de beveiliging, als HMAC-sleutel, nooit bewaard of gelogd), per e-mailadres, en voor de hele site.
  const ip = request.headers.get('cf-connecting-ip') ?? 'geen-ip'
  if (
    await tooOften(env, [
      [env.RATE_LIMIT_CONTACT_IP, `contact-ip:${ip}`],
      [env.RATE_LIMIT_CONTACT_ADDRESS, `contact-adres:${v.email.toLowerCase()}`],
      [env.RATE_LIMIT_CONTACT_GLOBAL, null],
    ])
  )
    return response(429, { error: 'too_many_requests' }, { 'retry-after': '60' })

  // Eerst opslaan (als er een database is): staat het bericht daar, dan gaat er niets verloren als de mail niet lukt
  const now = deps.now?.() ?? new Date()
  const id = await save(
    env,
    {
      kind: 'contact',
      subject: v.subject,
      name: v.name,
      email: v.email,
      message: v.message,
      extra: Object.keys(v.booking).length ? v.booking : null,
      secondary: true,
    },
    now,
  )

  // Dan de mail aan Mariëlle: dat is de belangrijke.
  const toMarielle = await sendAndMark(
    env,
    deps,
    {
      id,
      which: 'primary',
      sender: SENDER,
      mail: { to: [ADDRESS_MARIELLE], reply_to: v.email, ...mailContactMarielle(v) },
    },
    now,
  )
  if (toMarielle !== 'ok') {
    // Een tijdelijke fout met het bericht veilig opgeslagen: de bezoeker hoort dat het is aangekomen, de mail volgt
    if (id && (toMarielle === 'limit' || toMarielle === 'delayed'))
      return response(200, { ok: true, delayed: true, confirmationSent: false })
    if (toMarielle === 'limit') return response(503, { error: 'unavailable' })
    return response(502, { error: 'send_failed' })
  }

  // Dan de bevestiging, als bijzaak: mislukt die, dan is het bericht toch aangekomen
  const confirmationSent =
    (await sendAndMark(
      env,
      deps,
      {
        id,
        which: 'secondary',
        sender: SENDER,
        mail: { to: [v.email], ...mailContactConfirmation() },
      },
      now,
    )) === 'ok'
  return response(200, { ok: true, confirmationSent })
}
