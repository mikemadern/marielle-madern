// POST /api/sheet-music: stuurt de bladmuziek van een nummer per e-mail (Resend) naar de bezoeker.
// Geen logging van naam of e-mailadres. Als er een database is (opslag.mjs) staat het bericht daar 30 dagen, daarna
// is het anoniem; zonder database bestaan ze alleen in dit verzoek en in de mails.
// Alles wat van buiten komt (fetch, de lijst met nummers) wordt meegegeven, zodat de tests het kunnen nabootsen.
//
// Benodigd (Cloudflare, door de eigenaar ingesteld): secrets RESEND_API_KEY en TURNSTILE_SECRET, de R2-bucket
// met binding SHEET_MUSIC (bestanden bladmuziek/<nummer>.pdf) en de drie limiet-bindingen uit wrangler.jsonc.
// Ontbreekt er één, dan geeft de Worker 503 en doet de feature niets. Een andere hostname dan de toegestane
// (zie ALLOWED_HOSTS): 403.
//
// Wat echt beschermt: Turnstile, met controle van de hostname en de actie in het antwoord, en de limieten.
// De Origin-controle is alleen een eenvoudig filter tegen verkeerd gebruik door een browser: elk script kan
// die kop zelf zetten, het is geen verificatie.
import {
  response,
  checkTurnstile,
  EMAIL,
  hostAllowed,
  readJson,
  tooOften,
  ALLOWED_HOSTS,
} from './shared.mjs'

import { SENDER, mailVisitor } from './texts.mjs'
import { save, dayAmsterdam, sendAndMark } from './storage.mjs'
import { subscribeAndMark, FULL_NAME_MAX } from './brevo.mjs'

export const PATH = '/api/sheet-music'
const MAX_REQUEST = 4096
// De actie die het Turnstile-widget in het formulier moet meegeven (data-action); Turnstile geeft hem terug
const TURNSTILE_ACTION = 'sheet-music'
const MAX_PDF = 15 * 1024 * 1024

export const configured = (env) =>
  Boolean(
    env.RESEND_API_KEY &&
    env.TURNSTILE_SECRET &&
    env.SHEET_MUSIC &&
    env.RATE_LIMIT_IP &&
    env.RATE_LIMIT_ADDRESS &&
    env.RATE_LIMIT_GLOBAL,
  )

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

// Leest de pdf van een nummer uit de privé-bucket; de sleutel volgt uit de naam van het nummer, nooit uit de invoer
// zelf. Geeft { inhoud } (base64) of { fout: 'geen_bestand' | 'te_groot' }. Ook de herhaling (onderhoud.mjs) leest het
// bestand zo opnieuw: de pdf wordt nooit in de database bewaard.
export async function readPdf(env, track) {
  // The files move from bladmuziek/ to sheet-music/ in the bucket: until they are all moved, the old place is tried when the new one
  // has nothing (remove the second get() then).
  const file =
    (await env.SHEET_MUSIC.get(`sheet-music/${track}.pdf`)) ??
    (await env.SHEET_MUSIC.get(`bladmuziek/${track}.pdf`))
  if (!file) return { error: 'no_file' }
  if (file.size > MAX_PDF) return { error: 'too_large' }
  return { content: toBase64(await file.arrayBuffer()) }
}

// De mail met de pdf aan de bezoeker
export const sheetMusicMail = ({ name, email, track, title, newsletter, content }) => ({
  to: [email],
  ...mailVisitor({ name, title, newsletter }),
  attachments: [{ filename: `bladmuziek-${track}.pdf`, content: content }],
})

// Controleert de velden. Geeft { fout, veld } bij een fout, anders de schone waarden.
function check(input, list) {
  const name =
    typeof input.name === 'string'
      ? input.name.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()
      : ''
  if (!name || name.length > 100) return { error: 'invalid', field: 'name' }
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  if (!email || email.length > 254 || !EMAIL.test(email))
    return { error: 'invalid', field: 'email' }
  const track = typeof input.track === 'string' ? input.track : ''
  if (!/^[a-z0-9-]{1,80}$/.test(track) || !Object.hasOwn(list, track))
    return { error: 'unknown_track' }
  const token = typeof input.token === 'string' ? input.token : ''
  if (!token || token.length > 2048) return { error: 'verification_failed' }
  return { name, email, track, token, newsletter: input.newsletter === true }
}

// Geeft een Response voor elk verzoek aan /api/..., en null voor al het andere.
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) return null
  if (url.pathname !== PATH) return response(404, { error: 'not_found' })
  if (request.method !== 'POST') return response(405, { error: 'method' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { error: 'host_not_allowed' })
  if (!configured(env)) return response(503, { error: 'disabled' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: een veld dat een mens niet ziet. Is het gevuld, dan doen we alsof het gelukt is en sturen niets.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input, deps.list)
  if (v.error)
    return response(v.error === 'unknown_track' ? 404 : 400, {
      error: v.error,
      ...(v.field ? { field: v.field } : {}),
    })

  // Turnstile: het token moet voor onze hostname en voor de actie van dit formulier zijn uitgegeven
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Limieten per minuut, in deze volgorde en met een vroege stop (een geblokkeerd verzoek telt niet mee voor de
  // volgende limiet): per IP-adres van de bezoeker (alleen voor de beveiliging, als HMAC-sleutel, nooit
  // bewaard of gelogd), per e-mailadres, en voor de hele site.
  const ip = request.headers.get('cf-connecting-ip') ?? 'geen-ip'
  if (
    await tooOften(env, [
      [env.RATE_LIMIT_IP, `ip:${ip}`],
      [env.RATE_LIMIT_ADDRESS, `adres:${v.email.toLowerCase()}`],
      [env.RATE_LIMIT_GLOBAL, null],
    ])
  )
    return response(429, { error: 'too_many_requests' }, { 'retry-after': '60' })

  // Het bestand komt uit de privé-bucket
  const pdf = await readPdf(env, v.track)
  if (pdf.error === 'no_file') return response(404, { error: 'no_file' })
  if (pdf.error) return response(500, { error: 'send_failed' })

  const title = deps.list[v.track].title
  const now = deps.now?.() ?? new Date()
  // Eerst opslaan (als er een database is): staat het bericht daar, dan gaat er niets verloren als de mail niet lukt
  const id = await save(
    env,
    {
      kind: 'sheet_music',
      subject: v.track,
      name: v.name,
      email: v.email,
      extra: { newsletter: v.newsletter },
      secondary: v.newsletter,
    },
    now,
  )
  const result = await sendAndMark(
    env,
    deps,
    {
      id,
      which: 'primary',
      sender: SENDER,
      mail: sheetMusicMail({ ...v, title, content: pdf.content }),
    },
    now,
  )
  if (result !== 'ok') {
    // Een tijdelijke fout met het bericht veilig opgeslagen: de bezoeker hoort dat het is aangekomen, de mail volgt
    if (id && (result === 'limit' || result === 'delayed'))
      return response(200, { ok: true, delayed: true, newsletterSubscribed: false })
    if (result === 'limit') return response(503, { error: 'unavailable' })
    return response(502, { error: 'send_failed' })
  }

  // Nieuwsbrief: het adres en de ingevulde naam gaan naar Brevo (de hele naam in FIRSTNAME, LASTNAME blijft leeg; een naam
  // die er niet gewoon uitziet wordt weggelaten en blokkeert de aanmelding nooit), nadat de mail met de pdf is gelukt. Mislukt
  // dat tijdelijk, dan blijft het op `wacht` staan en probeert de Cron het opnieuw (tot 24 uur); de bezoeker heeft de
  // bladmuziek en merkt niets. Er gaat geen mail meer naar Mariëlle: Brevo is de enige plek.
  let newsletterSubscribed = false
  if (v.newsletter) {
    newsletterSubscribed =
      (await subscribeAndMark(
        env,
        deps,
        {
          id,
          email: v.email,
          source: `sheet-music:${v.track}`,
          day: dayAmsterdam(now),
          firstName: v.name,
          firstnameMax: FULL_NAME_MAX,
        },
        now,
      )) === 'ok'
  }
  return response(200, { ok: true, newsletterSubscribed })
}

// De hostcontrole is gedeeld met het contactformulier (gedeeld.mjs); de tests van de bladmuziek importeren haar hier
export { hostAllowed, ALLOWED_HOSTS }
