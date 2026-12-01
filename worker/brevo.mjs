// The newsletter: putting an e-mail address on the Brevo list (POST https://api.brevo.com/v3/contacts). The address and
// the list number go along, two attributes of our own as proof of the consent (SOURCE and SUBSCRIBED_AT; the owner
// makes them in Brevo) and, if the visitor filled them in and they look 'normal', the standard attributes FIRSTNAME and
// LASTNAME. A name is always optional: an invalid name never blocks the sign-up, it is left out.
//
// Needed: the secret BREVO_API_KEY (only in the Cloudflare dashboard) and the plain variable BREVO_LIST_ID in
// wrangler.jsonc ("vars"). The key is nowhere in code, tests or answers, and nothing is logged.
//
// An address that already exists gives a 400 'duplicate_parameter' at Brevo: then we only put the address on the list
// (PUT with only listIds), so that source and date of the first sign-up stay. The visitor never notices the
// difference: whoever is called here gets the same answer in all cases. `emailBlacklisted` is never
// touched: whoever has unsubscribed is not quietly signed up again by a form.
import { dayAmsterdam, mark } from './storage.mjs'
import { safeName } from './texts.mjs'

export const BREVO = 'https://api.brevo.com/v3/contacts'
// The one filled-in name from the sheet music form goes entirely into FIRSTNAME (LASTNAME stays empty: one free field cannot be
// split reliably), with this maximum number of characters; a first or last name from the separate form may be 60.
export const FULL_NAME_MAX = 80
// Brevo must answer within this time, otherwise the visitor waits too long (the Cron tries again later)
const PENDING_MS = 5000

// The list number from the variable BREVO_LIST_ID: a positive integer, otherwise null (then the newsletter is off)
export function listId(env) {
  const text = String(env.BREVO_LIST_ID ?? '').trim()
  if (!/^[1-9]\d{0,9}$/.test(text)) return null
  return Number(text)
}

export const brevoEnabled = (env) => Boolean(env.BREVO_API_KEY && listId(env) !== null)

// One call to Brevo. Gives { status, code } (code from the answer on an error), or null without a connection.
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

// Puts the address on the list. Outcome, as with a mail: 'ok'; 'delayed' (no connection, timeout, 429, 5xx, or
// 401 and 403: a key or setting that the owner can fix, a new attempt can then succeed);
// 'permanent' (another 4xx, for example an invalid address: trying again does not help).
// `source` is 'form' or 'sheet-music:<track>'; `day` is the day of the sign-up (YYYY-MM-DD, Europe/Amsterdam).
// `firstName` and `lastName` are optional: what does not pass `safeName` (too long, a link, digits, parentheses,
// a full stop) is left out; `firstnameMax` is 60 (for a full name in FIRSTNAME: 80).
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
  // An attribute that does not exist in Brevo yet gives a 400: then first without SOURCE and SUBSCRIBED_AT (the names stay),
  // then without attributes, so that a missing attribute does not cost the name and never blocks a sign-up
  const steps = [{ ...names, SOURCE: source, SUBSCRIBED_AT: day }]
  if (Object.keys(names).length) steps.push(names)
  steps.push(null)
  let r
  for (const attributes of steps) {
    r = await call(env, deps, 'POST', BREVO, { ...payload, ...(attributes ? { attributes } : {}) })
    if (!(r?.status === 400 && r.code === 'invalid_parameter')) break
  }
  // If the address already exists: only update the list (source, date and name of the first time stay)
  if (r?.status === 400 && r.code === 'duplicate_parameter')
    r = await call(env, deps, 'PUT', `${BREVO}/${encodeURIComponent(email)}`, {
      listIds: [list],
    })
  if (!r) return 'delayed'
  if (r.status >= 200 && r.status < 300) return 'ok'
  if ([401, 403, 429].includes(r.status) || r.status >= 500) return 'delayed'
  return 'permanent'
}

// Signs up and updates the status of the message in the database (like sendAndMark for a mail): 'sent'
// on success, 'failed' on a permanent error, and `pending` stays on a temporary error: then a new
// attempt follows. Without an id (not stored) it is simply `subscribe`.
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
