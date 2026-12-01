// POST /api/contact: the contact form (general questions and bookings). Sends a mail to Mariëlle (with the
// address of the visitor as reply_to) and a confirmation with only fixed text to the visitor (Resend).
// The same approach as the sheet music: Turnstile (action 'contact'), own limits, nothing logged, and (if there is a database) kept for 30 days as a backup (storage.mjs).
//
// OFF until the owner sets the variable CONTACT_ENABLED to 'on' in wrangler.jsonc ("vars"): without that variable the
// endpoint gives 503. Needed: the secrets RESEND_API_KEY and TURNSTILE_SECRET (the same as for the sheet music) and the three
// limit bindings for contact from wrangler.jsonc. A host name other than the allowed ones: 403.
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
import { signUpFromContact } from './newsletter.mjs'

export const PATH = '/api/contact'
// 5,000 characters can be up to 20 KB of UTF-8, plus the other fields and the token
export const MAX_REQUEST = 24 * 1024
export const MAX_MESSAGE = 5000
// The action that the Turnstile widget in the form must pass (data-action); Turnstile gives it back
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

// A line without control characters and line breaks, with a maximum number of characters (not bytes)
const singleLine = (text) => text.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()
const countCharacters = (text) => [...text].length

// Checks the fields. Gives { error, field } on an error, otherwise the clean values. The fields for a booking
// are all optional (plain text fields) and only count if the subject is 'booking'.
export function check(input) {
  const name = typeof input.name === 'string' ? singleLine(input.name) : ''
  if (!name || countCharacters(name) > 100) return { error: 'invalid', field: 'name' }
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  if (!email || email.length > 254 || !EMAIL.test(email))
    return { error: 'invalid', field: 'email' }
  const subject = typeof input.subject === 'string' ? input.subject : ''
  if (!Object.hasOwn(SUBJECTS, subject)) return { error: 'invalid', field: 'subject' }
  // Line breaks may stay in the message; other control characters may not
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
      // Plain text fields ('een zondag in maart', 'ongeveer 200', 'nog niet bekend' are good answers)
      const max = field === 'playTimes' ? 200 : 100
      if (countCharacters(clean) > max) return { error: 'invalid', field }
      booking[field] = clean
    }
  }
  // The box for the newsletter: only a real `true` counts, anything else is no (a flag, never an error)
  const newsletter = input.newsletter === true
  return { name, email, subject, message, token, booking, newsletter }
}

// Gives a Response for a request to /api/contact (the router only sends that path here).
export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (request.method !== 'POST') return response(405, { error: 'method' }, { allow: 'POST' })
  if (!hostAllowed(env, url.hostname)) return response(403, { error: 'host_not_allowed' })
  if (!configured(env)) return response(503, { error: 'disabled' })

  const choiceRead = await readJson(request, url, MAX_REQUEST)
  if (choiceRead.response) return choiceRead.response
  const input = choiceRead.input

  // Honeypot: a field that a human does not see. If it is filled, we act as if it succeeded and send nothing.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input)
  if (v.error) return response(400, { error: v.error, ...(v.field ? { field: v.field } : {}) })

  // Turnstile: the token must have been issued for our host name and for the action of this form (a token of
  // the sheet music form therefore does not work here)
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Own limits per minute for this endpoint (separate from the sheet music), with an early stop: per IP address (only
  // for the security, as an HMAC key, never stored or logged), per e-mail address, and for the whole site.
  const ip = request.headers.get('cf-connecting-ip') ?? 'geen-ip'
  if (
    await tooOften(env, [
      [env.RATE_LIMIT_CONTACT_IP, `contact-ip:${ip}`],
      [env.RATE_LIMIT_CONTACT_ADDRESS, `contact-adres:${v.email.toLowerCase()}`],
      [env.RATE_LIMIT_CONTACT_GLOBAL, null],
    ])
  )
    return response(429, { error: 'too_many_requests' }, { 'retry-after': '60' })

  // Store first (if there is a database): if the message is there, nothing is lost if the mail fails
  const now = deps.now?.() ?? new Date()
  const id = await save(
    env,
    {
      kind: 'contact',
      subject: v.subject,
      name: v.name,
      email: v.email,
      message: v.message,
      // The booking fields, and for a ticked box for the newsletter the flag (needed to repeat the mail with its extra line)
      extra:
        Object.keys(v.booking).length || v.newsletter
          ? { ...v.booking, ...(v.newsletter ? { newsletter: true } : {}) }
          : null,
      secondary: true,
    },
    now,
  )

  // Then the mail to Mariëlle: that is the important one.
  const toMarielle = await sendAndMark(
    env,
    deps,
    {
      id,
      which: 'primary',
      sender: SENDER,
      mail: { to: [ADDRESS_MARIELLE], reply_to: v.email, ...mailContactMarielle(v) }, // v has the flag `newsletter`
    },
    now,
  )
  if (toMarielle !== 'ok') {
    // A temporary error with the message stored safely: the visitor hears that it arrived, the mail follows. The message is
    // accepted, so the sign-up for the newsletter (if the box is ticked) goes ahead.
    if (id && (toMarielle === 'limit' || toMarielle === 'delayed'))
      return response(200, {
        ok: true,
        delayed: true,
        confirmationSent: false,
        ...(await signUp(env, deps, v, now)),
      })
    if (toMarielle === 'limit') return response(503, { error: 'unavailable' })
    return response(502, { error: 'send_failed' })
  }

  // Then the confirmation, as a side matter: if that fails, the message has arrived anyway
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
  return response(200, { ok: true, confirmationSent, ...(await signUp(env, deps, v, now)) })
}

// The sign-up for the newsletter of a ticked box, only after the message is accepted (a request that fails never signs up
// anyone). Gives `{ newsletterSubscribed }` (true only if Brevo has accepted it), or nothing without the box. A Brevo
// that is away or refuses never fails the message: the answer then says false and the Cron tries again (worker/newsletter.mjs).
async function signUp(env, deps, v, now) {
  if (!v.newsletter) return {}
  return { newsletterSubscribed: await signUpFromContact(env, deps, { name: v.name, email: v.email }, now) }
}
