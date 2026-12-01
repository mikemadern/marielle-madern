// POST /api/bladmuziek: stuurt de bladmuziek van een nummer per e-mail (Resend) naar de bezoeker.
// Geen logging van naam of e-mailadres. Als er een database is (opslag.mjs) staat het bericht daar 30 dagen, daarna
// is het anoniem; zonder database bestaan ze alleen in dit verzoek en in de mails.
// Alles wat van buiten komt (fetch, de lijst met nummers) wordt meegegeven, zodat de tests het kunnen nabootsen.
//
// Benodigd (Cloudflare, door de eigenaar ingesteld): secrets RESEND_API_KEY en TURNSTILE_SECRET, de R2-bucket
// met binding BLADMUZIEK (bestanden bladmuziek/<nummer>.pdf) en de drie limiet-bindingen uit wrangler.jsonc.
// Ontbreekt er één, dan geeft de Worker 503 en doet de feature niets. Een andere hostname dan de toegestane
// (zie TOEGESTANE_HOSTS): 403.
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
  TOEGESTANE_HOSTS,
} from './shared.mjs'

import { SENDER, mailVisitor } from './texts.mjs'
import { save, dayAmsterdam, sendAndMark } from './storage.mjs'
import { subscribeAndMark, FULL_NAME_MAX } from './brevo.mjs'

export const PATH = '/api/bladmuziek'
const MAX_REQUEST = 4096
// De actie die het Turnstile-widget in het formulier moet meegeven (data-action); Turnstile geeft hem terug
const TURNSTILE_ACTION = 'bladmuziek'
const MAX_PDF = 15 * 1024 * 1024

export const configured = (env) =>
  Boolean(
    env.RESEND_API_KEY &&
    env.TURNSTILE_SECRET &&
    env.BLADMUZIEK &&
    env.LIMIET_IP &&
    env.LIMIET_ADRES &&
    env.LIMIET_ALGEMEEN,
  )

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let tekst = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    tekst += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(tekst)
}

// Leest de pdf van een nummer uit de privé-bucket; de sleutel volgt uit de naam van het nummer, nooit uit de invoer
// zelf. Geeft { inhoud } (base64) of { fout: 'geen_bestand' | 'te_groot' }. Ook de herhaling (onderhoud.mjs) leest het
// bestand zo opnieuw: de pdf wordt nooit in de database bewaard.
export async function readPdf(env, nummer) {
  const file = await env.BLADMUZIEK.get(`bladmuziek/${nummer}.pdf`)
  if (!file) return { fout: 'geen_bestand' }
  if (file.size > MAX_PDF) return { fout: 'te_groot' }
  return { content: toBase64(await file.arrayBuffer()) }
}

// De mail met de pdf aan de bezoeker
export const sheetMusicMail = ({ naam, email, nummer, titel, nieuwsbrief, content }) => ({
  to: [email],
  ...mailVisitor({ naam, titel, nieuwsbrief }),
  attachments: [{ filename: `bladmuziek-${nummer}.pdf`, content: content }],
})

// Controleert de velden. Geeft { fout, veld } bij een fout, anders de schone waarden.
function check(input, list) {
  const naam =
    typeof input.naam === 'string'
      ? input.naam.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()
      : ''
  if (!naam || naam.length > 100) return { fout: 'ongeldig', veld: 'naam' }
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  if (!email || email.length > 254 || !EMAIL.test(email)) return { fout: 'ongeldig', veld: 'email' }
  const nummer = typeof input.nummer === 'string' ? input.nummer : ''
  if (!/^[a-z0-9-]{1,80}$/.test(nummer) || !Object.hasOwn(list, nummer))
    return { fout: 'onbekend_nummer' }
  const token = typeof input.token === 'string' ? input.token : ''
  if (!token || token.length > 2048) return { fout: 'controle_mislukt' }
  return { naam, email, nummer, token, nieuwsbrief: input.nieuwsbrief === true }
}

// Geeft een Response voor elk verzoek aan /api/..., en null voor al het andere.
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) return null
  if (url.pathname !== PATH) return response(404, { fout: 'niet_gevonden' })
  if (request.method !== 'POST') return response(405, { fout: 'methode' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { fout: 'adres_niet_toegestaan' })
  if (!configured(env)) return response(503, { fout: 'uitgeschakeld' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: een veld dat een mens niet ziet. Is het gevuld, dan doen we alsof het gelukt is en sturen niets.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input, deps.list)
  if (v.fout)
    return response(v.fout === 'onbekend_nummer' ? 404 : 400, {
      fout: v.fout,
      ...(v.veld ? { veld: v.veld } : {}),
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
      [env.LIMIET_IP, `ip:${ip}`],
      [env.LIMIET_ADRES, `adres:${v.email.toLowerCase()}`],
      [env.LIMIET_ALGEMEEN, null],
    ])
  )
    return response(429, { fout: 'te_vaak' }, { 'retry-after': '60' })

  // Het bestand komt uit de privé-bucket
  const pdf = await readPdf(env, v.nummer)
  if (pdf.fout === 'geen_bestand') return response(404, { fout: 'geen_bestand' })
  if (pdf.fout) return response(500, { fout: 'verzenden_mislukt' })

  const titel = deps.list[v.nummer].titel
  const now = deps.now?.() ?? new Date()
  // Eerst opslaan (als er een database is): staat het bericht daar, dan gaat er niets verloren als de mail niet lukt
  const id = await save(
    env,
    {
      soort: 'bladmuziek',
      onderwerp: v.nummer,
      naam: v.naam,
      email: v.email,
      extra: { nieuwsbrief: v.nieuwsbrief },
      tweede: v.nieuwsbrief,
    },
    now,
  )
  const result = await sendAndMark(
    env,
    deps,
    {
      id,
      which: 'hoofd',
      sender: SENDER,
      mail: sheetMusicMail({ ...v, titel, content: pdf.content }),
    },
    now,
  )
  if (result !== 'ok') {
    // Een tijdelijke fout met het bericht veilig opgeslagen: de bezoeker hoort dat het is aangekomen, de mail volgt
    if (id && (result === 'limiet' || result === 'later'))
      return response(200, { ok: true, later: true, nieuwsbriefAangemeld: false })
    if (result === 'limiet') return response(503, { fout: 'tijdelijk_niet_beschikbaar' })
    return response(502, { fout: 'verzenden_mislukt' })
  }

  // Nieuwsbrief: het adres en de ingevulde naam gaan naar Brevo (de hele naam in FIRSTNAME, LASTNAME blijft leeg; een naam
  // die er niet gewoon uitziet wordt weggelaten en blokkeert de aanmelding nooit), nadat de mail met de pdf is gelukt. Mislukt
  // dat tijdelijk, dan blijft het op `wacht` staan en probeert de Cron het opnieuw (tot 24 uur); de bezoeker heeft de
  // bladmuziek en merkt niets. Er gaat geen mail meer naar Mariëlle: Brevo is de enige plek.
  let nieuwsbriefAangemeld = false
  if (v.nieuwsbrief) {
    nieuwsbriefAangemeld =
      (await subscribeAndMark(
        env,
        deps,
        {
          id,
          email: v.email,
          source: `bladmuziek:${v.nummer}`,
          dag: dayAmsterdam(now),
          voornaam: v.naam,
          firstnameMax: FULL_NAME_MAX,
        },
        now,
      )) === 'ok'
  }
  return response(200, { ok: true, nieuwsbriefAangemeld })
}

// De hostcontrole is gedeeld met het contactformulier (gedeeld.mjs); de tests van de bladmuziek importeren haar hier
export { hostAllowed, TOEGESTANE_HOSTS }
