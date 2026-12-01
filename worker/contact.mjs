// POST /api/contact: het contactformulier (algemene vragen en boekingen). Stuurt een mail aan Mariëlle (met het
// adres van de bezoeker als reply_to) en een bevestiging met alleen vaste tekst aan de bezoeker (Resend).
// Zelfde aanpak als de bladmuziek: Turnstile (actie 'contact'), eigen limieten, niets gelogd, en (als er een database is) 30 dagen bewaard als back-up (opslag.mjs).
//
// UIT tot de eigenaar de variabele CONTACT_AAN op 'aan' zet in wrangler.jsonc ("vars"): zonder die variabele geeft het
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
    env.CONTACT_AAN === 'aan' &&
    env.RESEND_API_KEY &&
    env.TURNSTILE_SECRET &&
    env.LIMIET_CONTACT_IP &&
    env.LIMIET_CONTACT_ADRES &&
    env.LIMIET_CONTACT_ALGEMEEN,
  )

// Een regel zonder stuurtekens en regeleinden, met een maximum aan tekens (niet bytes)
const singleLine = (tekst) => tekst.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()
const countCharacters = (tekst) => [...tekst].length

// Controleert de velden. Geeft { fout, veld } bij een fout, anders de schone waarden. De velden voor een boeking
// zijn allemaal optioneel (gewone tekstvelden) en tellen alleen mee als het onderwerp 'boeking' is.
export function check(input) {
  const naam = typeof input.naam === 'string' ? singleLine(input.naam) : ''
  if (!naam || countCharacters(naam) > 100) return { fout: 'ongeldig', veld: 'naam' }
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  if (!email || email.length > 254 || !EMAIL.test(email)) return { fout: 'ongeldig', veld: 'email' }
  const onderwerp = typeof input.onderwerp === 'string' ? input.onderwerp : ''
  if (!Object.hasOwn(SUBJECTS, onderwerp)) return { fout: 'ongeldig', veld: 'onderwerp' }
  // Regeleinden mogen in het bericht blijven; andere stuurtekens niet
  const bericht =
    typeof input.bericht === 'string'
      ? input.bericht
          .replace(/\r\n?/g, '\n')
          .replace(/[^\P{C}\n\t]/gu, ' ')
          .trim()
      : ''
  if (!bericht || countCharacters(bericht) > MAX_MESSAGE)
    return { fout: 'ongeldig', veld: 'bericht' }
  const token = typeof input.token === 'string' ? input.token : ''
  if (!token || token.length > 2048) return { fout: 'controle_mislukt' }

  const boeking = {}
  if (onderwerp === 'boeking') {
    for (const veld of Object.keys(BOOKING_FIELDS)) {
      const value = input[veld]
      if (value === undefined || value === null || value === '') continue
      const tekst = typeof value === 'number' ? String(value) : value
      if (typeof tekst !== 'string') return { fout: 'ongeldig', veld }
      const clean = singleLine(tekst)
      if (!clean) continue
      // Gewone tekstvelden ('een zondag in maart', 'ongeveer 200', 'nog niet bekend' zijn goede antwoorden)
      const max = veld === 'speeltijden' ? 200 : 100
      if (countCharacters(clean) > max) return { fout: 'ongeldig', veld }
      boeking[veld] = clean
    }
  }
  return { naam, email, onderwerp, bericht, token, boeking }
}

// Geeft een Response voor een verzoek aan /api/contact (de router stuurt alleen dat pad hierheen).
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (request.method !== 'POST') return response(405, { fout: 'methode' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { fout: 'adres_niet_toegestaan' })
  if (!configured(env)) return response(503, { fout: 'uitgeschakeld' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: een veld dat een mens niet ziet. Is het gevuld, dan doen we alsof het gelukt is en sturen niets.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input)
  if (v.fout) return response(400, { fout: v.fout, ...(v.veld ? { veld: v.veld } : {}) })

  // Turnstile: het token moet voor onze hostname en voor de actie van dit formulier zijn uitgegeven (een token van
  // het formulier voor de bladmuziek werkt hier dus niet)
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Eigen limieten per minuut voor dit eindpunt (los van de bladmuziek), met een vroege stop: per IP-adres (alleen
  // voor de beveiliging, als HMAC-sleutel, nooit bewaard of gelogd), per e-mailadres, en voor de hele site.
  const ip = request.headers.get('cf-connecting-ip') ?? 'geen-ip'
  if (
    await tooOften(env, [
      [env.LIMIET_CONTACT_IP, `contact-ip:${ip}`],
      [env.LIMIET_CONTACT_ADRES, `contact-adres:${v.email.toLowerCase()}`],
      [env.LIMIET_CONTACT_ALGEMEEN, null],
    ])
  )
    return response(429, { fout: 'te_vaak' }, { 'retry-after': '60' })

  // Eerst opslaan (als er een database is): staat het bericht daar, dan gaat er niets verloren als de mail niet lukt
  const now = deps.now?.() ?? new Date()
  const id = await save(
    env,
    {
      soort: 'contact',
      onderwerp: v.onderwerp,
      naam: v.naam,
      email: v.email,
      bericht: v.bericht,
      extra: Object.keys(v.boeking).length ? v.boeking : null,
      tweede: true,
    },
    now,
  )

  // Dan de mail aan Mariëlle: dat is de belangrijke.
  const toMarielle = await sendAndMark(
    env,
    deps,
    {
      id,
      which: 'hoofd',
      sender: SENDER,
      mail: { to: [ADDRESS_MARIELLE], reply_to: v.email, ...mailContactMarielle(v) },
    },
    now,
  )
  if (toMarielle !== 'ok') {
    // Een tijdelijke fout met het bericht veilig opgeslagen: de bezoeker hoort dat het is aangekomen, de mail volgt
    if (id && (toMarielle === 'limiet' || toMarielle === 'later'))
      return response(200, { ok: true, later: true, bevestigingVerstuurd: false })
    if (toMarielle === 'limiet') return response(503, { fout: 'tijdelijk_niet_beschikbaar' })
    return response(502, { fout: 'verzenden_mislukt' })
  }

  // Dan de bevestiging, als bijzaak: mislukt die, dan is het bericht toch aangekomen
  const bevestigingVerstuurd =
    (await sendAndMark(
      env,
      deps,
      {
        id,
        which: 'tweede',
        sender: SENDER,
        mail: { to: [v.email], ...mailContactConfirmation() },
      },
      now,
    )) === 'ok'
  return response(200, { ok: true, bevestigingVerstuurd })
}
