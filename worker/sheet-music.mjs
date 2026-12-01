// POST /api/sheet-music: sends the sheet music of a track by e-mail (Resend) to the visitor.
// No logging of name or e-mail address. If there is a database (storage.mjs) the message is there for 30 days, after that
// it is anonymous; without a database they only exist in this request and in the mails.
// Everything that comes from outside (fetch, the list of tracks) is passed in, so that the tests can simulate it.
//
// Needed (Cloudflare, set by the owner): secrets RESEND_API_KEY and TURNSTILE_SECRET, the R2 bucket
// with binding SHEET_MUSIC (files sheet-music/<track>.pdf) and the three limit bindings from wrangler.jsonc.
// If one is missing, the Worker gives 503 and the feature does nothing. A host name other than the allowed ones
// (see ALLOWED_HOSTS): 403.
//
// What really protects: Turnstile, with a check of the host name and the action in the answer, and the limits.
// The Origin check is only a simple filter against wrong use by a browser: any script can
// set that header itself, it is not verification.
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
// The action that the Turnstile widget in the form must pass (data-action); Turnstile gives it back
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

// Reads the pdf of a track from the private bucket; the key follows from the name of the track, never from the input
// itself. Gives { content } (base64) or { error: 'no_file' | 'too_large' }. The repeat (maintenance.mjs) also reads the
// file again this way: the pdf is never stored in the database.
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

// The mail with the pdf to the visitor
export const sheetMusicMail = ({ name, email, track, title, newsletter, content }) => ({
  to: [email],
  ...mailVisitor({ name, title, newsletter }),
  attachments: [{ filename: `bladmuziek-${track}.pdf`, content: content }],
})

// Checks the fields. Gives { error, field } on an error, otherwise the clean values.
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

// Gives a Response for every request to /api/..., and null for everything else.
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

  // Honeypot: a field that a human does not see. If it is filled, we act as if it succeeded and send nothing.
  if (typeof input.website === 'string' && input.website !== '') return response(200, { ok: true })

  const v = check(input, deps.list)
  if (v.error)
    return response(v.error === 'unknown_track' ? 404 : 400, {
      error: v.error,
      ...(v.field ? { field: v.field } : {}),
    })

  // Turnstile: the token must have been issued for our host name and for the action of this form
  const refused = await checkTurnstile(env, deps, v.token, url, TURNSTILE_ACTION)
  if (refused) return refused

  // Limits per minute, in this order and with an early stop (a blocked request does not count for the
  // next limit): per IP address of the visitor (only for the security, as an HMAC key, never
  // stored or logged), per e-mail address, and for the whole site.
  const ip = request.headers.get('cf-connecting-ip') ?? 'geen-ip'
  if (
    await tooOften(env, [
      [env.RATE_LIMIT_IP, `ip:${ip}`],
      [env.RATE_LIMIT_ADDRESS, `adres:${v.email.toLowerCase()}`],
      [env.RATE_LIMIT_GLOBAL, null],
    ])
  )
    return response(429, { error: 'too_many_requests' }, { 'retry-after': '60' })

  // The file comes from the private bucket
  const pdf = await readPdf(env, v.track)
  if (pdf.error === 'no_file') return response(404, { error: 'no_file' })
  if (pdf.error) return response(500, { error: 'send_failed' })

  const title = deps.list[v.track].title
  const now = deps.now?.() ?? new Date()
  // Store first (if there is a database): if the message is there, nothing is lost if the mail fails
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
    // A temporary error with the message stored safely: the visitor hears that it arrived, the mail follows
    if (id && (result === 'limit' || result === 'delayed'))
      return response(200, { ok: true, delayed: true, newsletterSubscribed: false })
    if (result === 'limit') return response(503, { error: 'unavailable' })
    return response(502, { error: 'send_failed' })
  }

  // Newsletter: the address and the filled-in name go to Brevo (the whole name in FIRSTNAME, LASTNAME stays empty; a name
  // that does not look normal is left out and never blocks the sign-up), after the mail with the pdf has succeeded. If that
  // fails temporarily, it stays on `pending` and the Cron tries again (up to 24 hours); the visitor has the
  // sheet music and notices nothing. No mail goes to Mariëlle any more: Brevo is the only place.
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

// The host check is shared with the contact form (shared.mjs); the sheet music tests import it from here
export { hostAllowed, ALLOWED_HOSTS }
