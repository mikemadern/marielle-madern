// Shared steps of the endpoints of the Worker (sheet music and contact): answers, host check, reading and
// checking the request, Turnstile, limits and Resend. No logging of data of visitors (the storage is in storage.mjs).

export const RESEND = 'https://api.resend.com/emails'
export const TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/

// The Worker only does something on these addresses. A preview address and the plain workers.dev address get 403,
// even if the Turnstile widget allows them (so that does not depend on a setting of the owner). A
// code constant: the real domain and www cannot disappear from a setting by accident. Extending on purpose
// is possible with the optional, non-secret variable ALLOWED_HOSTS (comma-separated host names, exact, no wildcard):
// that is in wrangler.jsonc ("vars"), because the Worker is managed from that file and Cloudflare then does not allow
// variables in the dashboard; see the README.
export const ALLOWED_HOSTS = ['mariellemadern.nl', 'www.mariellemadern.nl']

export const hostAllowed = (env, hostname) =>
  [
    ...ALLOWED_HOSTS,
    ...String(env.ALLOWED_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  ].includes(hostname.toLowerCase())

export const response = (status, body = {}, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  })

// Key for a limit: an HMAC (with the Turnstile secret as key) of the address or the IP address, in hex.
// This way the address itself is nowhere and the key cannot be computed back by someone without the secret.
// The limit binding only keeps a counter in memory; nothing is stored or logged.
export async function rateLimitKey(env, text) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.TURNSTILE_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const hash = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Reads the body streamed and stops as soon as it is larger than the maximum (then gives null)
export async function readLimited(request, max) {
  if (!request.body) return ''
  const reader = request.body.getReader()
  const pieces = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel()
      return null
    }
    pieces.push(value)
  }
  return new TextDecoder().decode(await new Blob(pieces).arrayBuffer())
}

// Checks origin, content type and size and reads the JSON. Gives { response } on an error, otherwise { input }.
export async function readJson(request, url, max) {
  // A simple filter against use from other pages in a browser (no verification, see above)
  if (request.headers.get('origin') !== url.origin)
    return { response: response(403, { error: 'forbidden' }) }
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json'))
    return { response: response(415, { error: 'content_type' }) }
  if (Number(request.headers.get('content-length') ?? 0) > max)
    return { response: response(413, { error: 'too_large' }) }
  let input
  try {
    // Streamed and with a maximum, also if there is no content-length
    const text = await readLimited(request, max)
    if (text === null) return { response: response(413, { error: 'too_large' }) }
    input = JSON.parse(text)
  } catch {
    return { response: response(400, { error: 'invalid' }) }
  }
  if (input === null || typeof input !== 'object')
    return { response: response(400, { error: 'invalid' }) }
  return { input }
}

// Turnstile (without passing on the address of the visitor). Gives null if it is right, otherwise an answer.
// The token must have been issued for our own host name and for this action (otherwise a token of
// another site, with a widget of its own, or of the other form could be used here). If one of the
// two is missing in the answer of Turnstile: refuse.
export async function checkTurnstile(env, deps, token, url, action) {
  let check
  try {
    const res = await deps.fetch(TURNSTILE, {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
    })
    check = await res.json()
  } catch {
    return response(503, { error: 'unavailable' })
  }
  if (!check?.success || check.hostname !== url.hostname || check.action !== action)
    return response(400, { error: 'verification_failed' })
  return null
}

// Limits per minute, in the given order and with an early stop (a blocked request does not count for the
// next limit). Every line is [limit binding, text]; text null is the limit for the whole site. Gives true if
// a limit has been reached.
export async function tooOften(env, lines) {
  for (const [rateLimit, text] of lines) {
    const key = text === null ? 'algemeen' : await rateLimitKey(env, text)
    if (!(await rateLimit.limit({ key: key })).success) return true
  }
  return false
}

// Sends a mail via Resend. Outcome: 'ok'; 'limit' (the daily or monthly limit of Resend: 429); 'delayed' (a
// temporary error: 5xx or no connection, a new attempt can succeed); 'permanent' (another 4xx, for example
// an invalid address: trying again does not help). With a `key` the request gets an Idempotency-Key: Resend
// sends the same key only once within 24 hours, so a repeat cannot give a double mail.
export async function sendMail(env, deps, mail, sender, key) {
  let res
  try {
    res = await deps.fetch(RESEND, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
        ...(key ? { 'idempotency-key': key } : {}),
      },
      body: JSON.stringify({ from: sender, ...mail }),
    })
  } catch {
    return 'delayed'
  }
  if (res.ok) return 'ok'
  if (res.status === 429) return 'limit'
  return res.status >= 500 ? 'delayed' : 'permanent'
}
