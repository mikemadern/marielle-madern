// POST /api/newsletter: the separate sign-up form for the newsletter. Puts the e-mail address (and, if the visitor
// filled them in, the first name and last name) on the Brevo list (worker/brevo.mjs). There is no confirmation mail from
// Brevo (decision of the owner) and no mail to Mariëlle. The visitor gets the same answer in all cases,
// also if the address already existed.
//
// The same protection as the other endpoints (all from shared.mjs): host check, Origin and JSON maximum, honeypot,
// Turnstile with its own action ('newsletter'), own limits per IP address, per address and for the whole site.
//
// OFF until the owner sets the variable NEWSLETTER_ENABLED to 'on' in wrangler.jsonc ("vars"): the form on the page
// only comes in a next step, together with the privacy text that goes with it. Without that variable the endpoint gives 503.
// Also needed: the secrets BREVO_API_KEY and TURNSTILE_SECRET, the variable BREVO_LIST_ID and the three limit
// bindings for the newsletter. A host name other than the allowed ones: 403.
//
// Storage: if there is a database (MESSAGES), the sign-up is only there for a new attempt if Brevo is briefly not
// working (kind 'newsletter': name = first name, extra = last name). As soon as the sign-up is done (succeeded, rejected or
// after 24 hours) address and names are erased at once; the row only keeps day, kind, source and status.
import { response, checkTurnstile, EMAIL, hostAllowed, readJson, tooOften } from './shared.mjs'
import { brevoEnabled, subscribe, FULL_NAME_MAX } from './brevo.mjs'
import { save, dayAmsterdam, mark, erase } from './storage.mjs'
import { safeName } from './texts.mjs'

export const PATH = '/api/newsletter'
// There is only an address, a couple of names and the token
export const MAX_REQUEST = 2048
// The action that the Turnstile widget in the form must pass (data-action); Turnstile gives it back
const TURNSTILE_ACTION = 'newsletter'
export const SOURCE = 'form'
// The source of a sign-up with the box at the contact form (the value of SOURCE at Brevo and of `subject` in the row)
export const SOURCE_CONTACT = 'contact'

export const configured = (env) =>
  Boolean(
    env.NEWSLETTER_ENABLED === 'on' &&
    brevoEnabled(env) &&
    env.TURNSTILE_SECRET &&
    env.RATE_LIMIT_NEWSLETTER_IP &&
    env.RATE_LIMIT_NEWSLETTER_ADDRESS &&
    env.RATE_LIMIT_NEWSLETTER_GLOBAL,
  )

// A name: only text that passes safeName (at most 60 characters); everything else (no text, a list, too long,
// a link, digits) gives undefined and is simply left out.
const name = (value) => (typeof value === 'string' ? (safeName(value, 60) ?? undefined) : undefined)

// Checks the fields. Only the address is required. The names are optional: a name that is not text, is too long
// or is not 'normal' (safeName) is left out and never rejected.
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

// Gives a Response for a request to /api/newsletter (the router only sends that path here).
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (request.method !== 'POST') return response(405, { error: 'method' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { error: 'host_not_allowed' })
  if (!configured(env)) return response(503, { error: 'disabled' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: a field that a human does not see. If it is filled, we act as if it succeeded and do nothing.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input)
  if (v.error) return response(400, { error: v.error, ...(v.field ? { field: v.field } : {}) })

  // Turnstile: the token must have been issued for our host name and for the action of this form
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Own limits per minute (separate from the other forms), with an early stop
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
  // Store first (if there is a database), only for a new attempt if Brevo is briefly not working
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
  // Done (succeeded or rejected for good): update the status and erase address and names at once
  if (result === 'ok' || result === 'permanent') {
    await mark(env, id, 'primary', result, now)
    await erase(env, id)
  } else if (id) {
    // Failed temporarily (Brevo or the key): the row stays on `pending` for the Cron, the visitor hears that it
    // arrived. Without a stored row nothing can be done later: then the visitor gets the error.
    await mark(env, id, 'primary', result, now)
  }
  if (result === 'ok') return response(200, { ok: true })
  if (result === 'permanent') return response(400, { error: 'invalid', field: 'email' })
  if (id) return response(200, { ok: true, delayed: true })
  return response(503, { error: 'unavailable' })
}

// The sign-up with the box for the newsletter at the contact form: the same steps as the separate form, as a step of a request that
// has already passed Turnstile and the limits of the contact form (no second check is needed). The whole name goes in
// FIRSTNAME (LASTNAME stays empty, as at the sheet music), only if it passes safeName. Gives true only if Brevo has accepted
// the address now. Without a configured newsletter nothing is stored and nothing happens; if Brevo is briefly away, the row
// (kind newsletter, subject contact) stays on `pending` for the Cron, which erases name and address as soon as it is done.
export async function signUpFromContact(env, deps, { name, email }, now = new Date()) {
  if (!brevoEnabled(env)) return false
  const id = await save(
    env,
    { kind: 'newsletter', subject: SOURCE_CONTACT, name: name ?? null, email },
    now,
  )
  const result = await subscribe(env, deps, {
    email,
    source: SOURCE_CONTACT,
    day: dayAmsterdam(now),
    firstName: name,
    firstnameMax: FULL_NAME_MAX,
  })
  if (result === 'ok' || result === 'permanent') {
    await mark(env, id, 'primary', result, now)
    await erase(env, id)
  } else if (id) {
    await mark(env, id, 'primary', result, now)
  }
  return result === 'ok'
}
