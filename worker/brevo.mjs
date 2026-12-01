// De nieuwsbrief: een e-mailadres op de lijst van Brevo zetten (POST https://api.brevo.com/v3/contacts). Het adres en
// het lijstnummer gaan mee, twee eigen attributen als bewijs van de toestemming (SOURCE en SUBSCRIBED_AT; de eigenaar
// maakt ze in Brevo aan) en, als de bezoeker ze invulde en ze er 'gewoon' uitzien, de standaardattributen FIRSTNAME en
// LASTNAME. Een naam is altijd optioneel: een ongeldige naam blokkeert de aanmelding nooit, hij wordt weggelaten.
//
// Benodigd: de secret BREVO_API_KEY (alleen in het Cloudflare-dashboard) en de gewone variabele BREVO_LIST_ID in
// wrangler.jsonc ("vars"). De sleutel staat nergens in code, tests of antwoorden, en er wordt niets gelogd.
//
// Een adres dat al bestaat geeft bij Brevo een 400 'duplicate_parameter': dan zetten we het adres alleen op de lijst
// (PUT met alleen listIds), zodat bron en datum van de eerste aanmelding blijven staan. De bezoeker merkt het verschil
// nooit: wie hier wordt aangeroepen krijgt in alle gevallen hetzelfde antwoord. `emailBlacklisted` wordt nooit
// aangeraakt: wie zich heeft uitgeschreven, wordt door een formulier niet stilletjes opnieuw ingeschreven.
import { dayAmsterdam, mark } from './storage.mjs'
import { safeName } from './texts.mjs'

export const BREVO = 'https://api.brevo.com/v3/contacts'
// De ene ingevulde naam uit het bladmuziekformulier gaat helemaal in FIRSTNAME (LASTNAME blijft leeg: één vrij veld is niet
// betrouwbaar te splitsen), met dit maximum aantal tekens; een voor- of achternaam van het losse formulier mag 60 zijn.
export const FULL_NAME_MAX = 80
// Brevo moet binnen deze tijd antwoorden, anders wacht de bezoeker te lang (de Cron probeert het later opnieuw)
const PENDING_MS = 5000

// Het lijstnummer uit de variabele BREVO_LIST_ID: een positief geheel getal, anders null (dan is de nieuwsbrief uit)
export function listId(env) {
  const text = String(env.BREVO_LIST_ID ?? '').trim()
  if (!/^[1-9]\d{0,9}$/.test(text)) return null
  return Number(text)
}

export const brevoEnabled = (env) => Boolean(env.BREVO_API_KEY && listId(env) !== null)

// Eén aanroep naar Brevo. Geeft { status, code } (code uit het antwoord bij een fout), of null zonder verbinding.
async function call(env, deps, methode, address, body) {
  try {
    const res = await deps.fetch(address, {
      method: methode,
      headers: {
        'api-key': env.BREVO_API_KEY,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PENDING_MS),
    })
    const code = res.ok ? '' : String((await res.json().catch(() => null))?.code ?? '')
    return { status: res.status, code }
  } catch {
    return null
  }
}

// Zet het adres op de lijst. Uitkomst, zoals bij een mail: 'ok'; 'later' (geen verbinding, time-out, 429, 5xx, of
// 401 en 403: een sleutel of instelling die de eigenaar kan herstellen, een nieuwe poging kan dan slagen);
// 'permanent' (een andere 4xx, bijvoorbeeld een ongeldig adres: opnieuw proberen helpt niet).
// `bron` is 'formulier' of 'bladmuziek:<nummer>'; `dag` is de dag van de aanmelding (JJJJ-MM-DD, Europe/Amsterdam).
// `voornaam` en `achternaam` zijn optioneel: wat niet door `veiligeNaam` komt (te lang, een link, cijfers, haakjes,
// een punt) wordt weggelaten; `voornaamMax` is 60 (voor een volledige naam in FIRSTNAME: 80).
export async function subscribe(
  env,
  deps,
  { email, source, day = dayAmsterdam(), firstName, lastName, firstnameMax = 60 },
) {
  const list = listId(env)
  if (!env.BREVO_API_KEY || list === null) return 'delayed'
  const names = {}
  const first = safeName(firstName, firstnameMax)
  const last = safeName(lastName, 60)
  if (first) names.FIRSTNAME = first
  if (last) names.LASTNAME = last
  const payload = { email, listIds: [list] }
  // Een attribuut dat in Brevo nog niet bestaat geeft een 400: dan eerst zonder SOURCE en SUBSCRIBED_AT (de namen blijven),
  // dan zonder attributen, zodat een ontbrekend attribuut de naam niet kost en nooit een aanmelding tegenhoudt
  const steps = [{ ...names, SOURCE: source, SUBSCRIBED_AT: day }]
  if (Object.keys(names).length) steps.push(names)
  steps.push(null)
  let r
  for (const attributes of steps) {
    r = await call(env, deps, 'POST', BREVO, { ...payload, ...(attributes ? { attributes } : {}) })
    if (!(r?.status === 400 && r.code === 'invalid_parameter')) break
  }
  // Bestaat het adres al: alleen de lijst bijwerken (bron, datum en naam van de eerste keer blijven staan)
  if (r?.status === 400 && r.code === 'duplicate_parameter')
    r = await call(env, deps, 'PUT', `${BREVO}/${encodeURIComponent(email)}`, {
      listIds: [list],
    })
  if (!r) return 'delayed'
  if (r.status >= 200 && r.status < 300) return 'ok'
  if ([401, 403, 429].includes(r.status) || r.status >= 500) return 'delayed'
  return 'permanent'
}

// Meldt aan en werkt de status van het bericht in de database bij (zoals verstuurEnMarkeer bij een mail): 'verzonden'
// bij gelukt, 'mislukt' bij een permanente fout, en `wacht` blijft staan bij een tijdelijke fout: dan volgt een nieuwe
// poging. Zonder id (niet opgeslagen) is het gewoon `meldAan`.
export async function subscribeAndMark(
  env,
  deps,
  { id, email, source, day, firstName, lastName, firstnameMax, which = 'secondary' },
  now = new Date(),
) {
  const result = await subscribe(env, deps, {
    email,
    source,
    day: day ?? dayAmsterdam(now),
    firstName,
    lastName,
    firstnameMax,
  })
  await mark(env, id, which, result, now)
  return result
}
