// Tests of the Worker for sheet music. Everything is simulated: Resend, Brevo, Turnstile, the R2 bucket and the limits.
// No real mail goes out and no key is needed. All names and addresses are made up.
// Run: pnpm test:worker
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { handle, configured, hostAllowed, readPdf, ALLOWED_HOSTS } from './sheet-music.mjs'
import { mailVisitor, safeName } from './texts.mjs'

const SITE = 'https://mariellemadern.nl'
const HOSTNAME = 'mariellemadern.nl'
const ACTION = 'sheet-music'
const LIST = { 'hart-van-glas': { title: 'Hart van glas' } }
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10]) // "%PDF-1.4"
const GOOD = {
  name: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  track: 'hart-van-glas',
  token: 'proef',
  newsletter: false,
}

let calls
let logLines
let original

// A bit of simulated environment with everything on; a test turns something of it off
function makeEnvironment({ file = true, rateLimit = true, ipRateLimit = true } = {}) {
  const limiter = (set) => ({
    keys: [],
    async limit({ key }) {
      this.keys.push(key)
      return { success: set }
    },
  })
  return {
    RESEND_API_KEY: 'proef-sleutel',
    TURNSTILE_SECRET: 'proef-geheim',
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIST_ID: '4',
    SHEET_MUSIC: {
      keys: [],
      async get(key) {
        this.keys.push(key)
        // file: true is the right place (sheet-music/); a string is the folder where the pdf is instead (a test for a wrong place)
        const folder = file === true ? 'sheet-music' : file
        return file && key === `${folder}/hart-van-glas.pdf`
          ? { size: PDF.length, arrayBuffer: async () => PDF.buffer }
          : null
      },
    },
    RATE_LIMIT_IP: limiter(ipRateLimit),
    RATE_LIMIT_ADDRESS: limiter(rateLimit),
    RATE_LIMIT_GLOBAL: limiter(true),
  }
}

// Simulated fetch: Turnstile, Resend and Brevo, with adjustable outcomes (Brevo: one status per call)
function makeFetch({
  turnstile = { success: true, hostname: HOSTNAME, action: ACTION },
  resend = [200, 200],
  brevo = [201],
} = {}) {
  let track = 0
  let brevoTrack = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('turnstile')) return new Response(JSON.stringify(turnstile))
    if (String(url).includes('brevo')) {
      const off = brevo[brevoTrack++] ?? 201
      if (off === 'netwerk') throw new Error('geen verbinding')
      return new Response(JSON.stringify(off === 400 ? { code: 'invalid_parameter' } : { id: 1 }), {
        status: off,
      })
    }
    const status = resend[track++] ?? 200
    return new Response(JSON.stringify({ id: 'proef' }), { status })
  }
}

const request = (
  body,
  { methode = 'POST', path = '/api/sheet-music', origin = SITE, type = 'application/json' } = {},
) =>
  new Request(SITE + path, {
    method: methode,
    headers: { origin, 'content-type': type },
    ...(methode === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })

const run = (request, env = makeEnvironment(), fetchFn = makeFetch()) =>
  handle(request, env, { list: LIST, fetch: fetchFn })
const resendCalls = () => calls.filter((g) => g.url.includes('resend'))
const brevoCalls = () => calls.filter((g) => g.url.includes('brevo'))
const json = async (res) => res.json()

beforeEach(() => {
  calls = []
  logLines = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('routes en uitgeschakeld', () => {
  test('geen /api-verzoek: null (gaat naar de statische bestanden)', async () => {
    assert.equal(await run(request(null, { methode: 'GET', path: '/over-mij/' })), null)
  })
  test('onbekend /api-pad: 404', async () => {
    assert.equal((await run(request({}, { path: '/api/iets' }))).status, 404)
  })
  test('GET: 405', async () => {
    assert.equal((await run(request(null, { methode: 'GET' }))).status, 405)
  })
  test('zonder secrets of bucket: 503 uitgeschakeld, en niets verzonden', async () => {
    for (const away of [
      'RESEND_API_KEY',
      'TURNSTILE_SECRET',
      'SHEET_MUSIC',
      'RATE_LIMIT_IP',
      'RATE_LIMIT_ADDRESS',
      'RATE_LIMIT_GLOBAL',
    ]) {
      const env = makeEnvironment()
      delete env[away]
      assert.equal(configured(env), false)
      const res = await run(request(GOOD), env)
      assert.equal(res.status, 503)
      assert.deepEqual(await json(res), { error: 'disabled' })
    }
    assert.equal(calls.length, 0)
  })
  test('lege omgeving (zoals nu op Cloudflare): 503', async () => {
    assert.equal((await run(request(GOOD), {})).status, 503)
  })
})

describe('verzoek controleren', () => {
  test('andere herkomst of geen herkomst: 403', async () => {
    assert.equal((await run(request(GOOD, { origin: 'https://kwaad.example' }))).status, 403)
    const without = new Request(SITE + '/api/sheet-music', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(GOOD),
    })
    assert.equal((await run(without)).status, 403)
  })
  test('een body zonder content-length wordt gestreamd gelezen en stopt bij 4 KB: 413', async () => {
    let choiceRead = 0
    const stream = new ReadableStream({
      pull(controller) {
        choiceRead++
        controller.enqueue(new TextEncoder().encode('x'.repeat(1024)))
      },
    })
    const request = new Request(SITE + '/api/sheet-music', {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    })
    assert.equal(request.headers.get('content-length'), null)
    const res = await run(request)
    assert.equal(res.status, 413)
    assert.ok(choiceRead <= 8, `er is ${choiceRead} keer gelezen uit een oneindige stroom`)
    assert.equal(calls.length, 0)
  })
  test('geen JSON: 415', async () => {
    assert.equal((await run(request('naam=x', { type: 'text/plain' }))).status, 415)
  })
  test('ongeldige JSON of te groot: 400 of 413', async () => {
    assert.equal((await run(request('{kapot'))).status, 400)
    assert.equal(
      (await run(request(JSON.stringify({ ...GOOD, name: 'x'.repeat(5000) })))).status,
      413,
    )
  })
  test('naam of adres leeg of ongeldig: 400 met het veld', async () => {
    const name = await run(request({ ...GOOD, name: '   ' }))
    assert.equal(name.status, 400)
    assert.deepEqual(await json(name), { error: 'invalid', field: 'name' })
    for (const email of ['', 'geen-adres', 'a@b', 'a b@c.nl', 'a@b.nl,c@d.nl', '<x>@b.nl']) {
      const res = await run(request({ ...GOOD, email }))
      assert.equal(res.status, 400, email)
      assert.equal((await json(res)).field, 'email')
    }
    assert.equal(calls.length, 0)
  })
  test('onbekend nummer of een bestandsnaam van de bezoeker: 404, geen bucket-aanroep', async () => {
    const env = makeEnvironment()
    for (const track of [
      'bestaat-niet',
      '../geheim',
      'hart-van-glas.pdf',
      '[object Object]',
      'function Object() { [native code] }',
    ]) {
      const res = await run(request({ ...GOOD, track }), env)
      assert.equal(res.status, 404, track)
    }
    assert.deepEqual(env.SHEET_MUSIC.keys, [])
    assert.equal(calls.length, 0)
  })
})

describe('misbruik', () => {
  test('honeypot gevuld: 200, maar niets verzonden en niets gecontroleerd', async () => {
    const env = makeEnvironment()
    const res = await run(request({ ...GOOD, website: 'http://spam.example' }), env)
    assert.equal(res.status, 200)
    assert.equal(calls.length, 0)
    assert.deepEqual(env.SHEET_MUSIC.keys, [])
  })
  test('Turnstile mislukt: 400, geen mail, geen bucket', async () => {
    const env = makeEnvironment()
    const res = await run(request(GOOD), env, makeFetch({ turnstile: { success: false } }))
    assert.equal(res.status, 400)
    assert.equal((await json(res)).error, 'verification_failed')
    assert.equal(resendCalls().length, 0)
    assert.deepEqual(env.SHEET_MUSIC.keys, [])
  })
  test('token van een andere hostname (andere site): 400, geen mail, geen bucket', async () => {
    const env = makeEnvironment()
    const res = await run(
      request(GOOD),
      env,
      makeFetch({ turnstile: { success: true, hostname: 'aanvaller.example', action: ACTION } }),
    )
    assert.equal(res.status, 400)
    assert.equal((await json(res)).error, 'verification_failed')
    assert.equal(resendCalls().length, 0)
    assert.deepEqual(env.SHEET_MUSIC.keys, [])
    assert.deepEqual(env.RATE_LIMIT_IP.keys, [])
  })
  test('hostname of actie ontbreekt of klopt niet in het antwoord van Turnstile: 400, geen mail', async () => {
    for (const turnstile of [
      { success: true },
      { success: true, action: ACTION },
      { success: true, hostname: HOSTNAME },
      { success: true, hostname: HOSTNAME, action: 'iets-anders' },
      { success: true, hostname: 'www.' + HOSTNAME, action: ACTION },
      { success: true, hostname: HOSTNAME.toUpperCase(), action: '' },
    ]) {
      const res = await run(request(GOOD), makeEnvironment(), makeFetch({ turnstile }))
      assert.equal(res.status, 400, JSON.stringify(turnstile))
    }
    assert.equal(resendCalls().length, 0)
  })
  test('andere hostnamen (preview, workers.dev, onbekend): 403, ook als Turnstile ze zou toestaan', async () => {
    for (const host of [
      'preview-pr-1-mariellemadern.mmadern.workers.dev',
      'mariellemadern.mmadern.workers.dev',
      'mariellemadern.nl.aanvaller.example',
      'xmariellemadern.nl',
    ]) {
      const address = `https://${host}`
      const request = new Request(address + '/api/sheet-music', {
        method: 'POST',
        headers: { origin: address, 'content-type': 'application/json' },
        body: JSON.stringify(GOOD),
      })
      const env = makeEnvironment()
      const res = await run(
        request,
        env,
        makeFetch({ turnstile: { success: true, hostname: host, action: ACTION } }),
      )
      assert.equal(res.status, 403, host)
      assert.deepEqual(await json(res), { error: 'host_not_allowed' })
      assert.equal(env.SHEET_MUSIC.keys.length, 0)
    }
    assert.equal(calls.length, 0, 'geen Turnstile, geen Resend')
  })
  test('the test address new.mariellemadern.nl (as in wrangler.jsonc): the Origin, the host name of Turnstile and the form work there', async () => {
    const config = JSON.parse(
      readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf-8')
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))
        .join('\n'),
    )
    const vars = { ALLOWED_HOSTS: config.vars.ALLOWED_HOSTS }
    const post = (host, origin = `https://${host}`) =>
      new Request(`https://${host}/api/sheet-music`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(GOOD),
      })
    const turnstile = (hostname) =>
      makeFetch({ turnstile: { success: true, hostname, action: ACTION } })
    // on new.: a request with Origin new. and a token for new. goes through (200)
    let res = await run(
      post('new.mariellemadern.nl'),
      { ...makeEnvironment(), ...vars },
      turnstile('new.mariellemadern.nl'),
    )
    assert.equal(res.status, 200)
    // a token that was issued for the real domain does not work on new. (the host name must be that of the request)
    res = await run(
      post('new.mariellemadern.nl'),
      { ...makeEnvironment(), ...vars },
      turnstile('mariellemadern.nl'),
    )
    assert.equal(res.status, 400)
    // a page on the real domain cannot post to new. (the Origin must be the host name of the request)
    res = await run(
      post('new.mariellemadern.nl', 'https://mariellemadern.nl'),
      { ...makeEnvironment(), ...vars },
      turnstile('new.mariellemadern.nl'),
    )
    assert.equal(res.status, 403)
    // without the variable new. is not allowed (403): the address is not in the code, only in wrangler.jsonc
    res = await run(
      post('new.mariellemadern.nl'),
      makeEnvironment(),
      turnstile('new.mariellemadern.nl'),
    )
    assert.equal(res.status, 403)
    // the real domain keeps working without the variable
    res = await run(post('mariellemadern.nl'), makeEnvironment(), turnstile('mariellemadern.nl'))
    assert.equal(res.status, 200)
  })
  test('toegestane hosts: standaard het echte domein en www; ALLOWED_HOSTS breidt bewust uit', async () => {
    assert.deepEqual(ALLOWED_HOSTS, ['mariellemadern.nl', 'www.mariellemadern.nl'])
    assert.equal(hostAllowed({}, 'www.mariellemadern.nl'), true)
    assert.equal(hostAllowed({}, 'mariellemadern.mmadern.workers.dev'), false)
    const env = { ALLOWED_HOSTS: ' Test.example , ,andere.example' }
    assert.equal(hostAllowed(env, 'test.example'), true)
    assert.equal(hostAllowed(env, 'andere.example'), true)
    assert.equal(hostAllowed(env, 'mariellemadern.nl'), true)
    assert.equal(hostAllowed(env, 'derde.example'), false)
    // With the variable set, an address that was added on purpose does work (for itself: Origin and Turnstile host name)
    const address = 'https://test.example'
    const request = new Request(address + '/api/sheet-music', {
      method: 'POST',
      headers: { origin: address, 'content-type': 'application/json' },
      body: JSON.stringify(GOOD),
    })
    const good = await run(
      request,
      { ...makeEnvironment(), ALLOWED_HOSTS: 'test.example' },
      makeFetch({ turnstile: { success: true, hostname: 'test.example', action: ACTION } }),
    )
    assert.equal(good.status, 200)
  })
  test('ALLOWED_HOSTS is een exacte vergelijking: geen wildcard en geen suffixmatch (preview blijft geweigerd)', async () => {
    const env = { ALLOWED_HOSTS: 'mariellemadern.mmadern.workers.dev' }
    // The main address of the Worker is in there on purpose (decision of the owner), the preview addresses are not
    assert.equal(hostAllowed(env, 'mariellemadern.mmadern.workers.dev'), true)
    assert.equal(hostAllowed(env, 'preview-pr-35-mariellemadern.mmadern.workers.dev'), false)
    assert.equal(hostAllowed(env, 'x.mariellemadern.mmadern.workers.dev'), false)
    assert.equal(hostAllowed(env, 'mmadern.workers.dev'), false)
    assert.equal(
      hostAllowed(
        { ALLOWED_HOSTS: '*.mmadern.workers.dev' },
        'preview-pr-35-mariellemadern.mmadern.workers.dev',
      ),
      false,
    )
    const preview = 'https://preview-pr-35-mariellemadern.mmadern.workers.dev'
    const request = new Request(preview + '/api/sheet-music', {
      method: 'POST',
      headers: { origin: preview, 'content-type': 'application/json' },
      body: JSON.stringify(GOOD),
    })
    const blocked = await run(
      request,
      { ...makeEnvironment(), ...env },
      makeFetch({
        turnstile: {
          success: true,
          hostname: 'preview-pr-35-mariellemadern.mmadern.workers.dev',
          action: ACTION,
        },
      }),
    )
    assert.equal(blocked.status, 403)
    assert.equal(calls.length, 0)
    // And the main address itself does work
    const primary = 'https://mariellemadern.mmadern.workers.dev'
    const good = await run(
      new Request(primary + '/api/sheet-music', {
        method: 'POST',
        headers: { origin: primary, 'content-type': 'application/json' },
        body: JSON.stringify(GOOD),
      }),
      { ...makeEnvironment(), ...env },
      makeFetch({
        turnstile: {
          success: true,
          hostname: 'mariellemadern.mmadern.workers.dev',
          action: ACTION,
        },
      }),
    )
    assert.equal(good.status, 200)
  })
  test('wrangler.jsonc: de variabele ALLOWED_HOSTS staat daar (niet in het dashboard) en is precies het testadres; geen adres op workers.dev', () => {
    // wrangler.jsonc has comment lines; remove them and read the rest as JSON
    const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf-8')
    const config = JSON.parse(
      text
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))
        .join('\n'),
    )
    assert.equal(config.vars?.ALLOWED_HOSTS, 'new.mariellemadern.nl')
    // No address on workers.dev: neither the Worker itself nor the previews on workers.dev (decision of the owner, 2026-12-01)
    assert.equal(config.workers_dev, false)
    assert.equal(config.preview_urls, false)
    const env = { ALLOWED_HOSTS: config.vars.ALLOWED_HOSTS }
    assert.equal(hostAllowed(env, 'mariellemadern.mmadern.workers.dev'), false)
    assert.equal(hostAllowed(env, 'www.mariellemadern.nl'), true)
    assert.equal(hostAllowed(env, 'mariellemadern.nl'), true)
    assert.equal(hostAllowed(env, 'new.mariellemadern.nl'), true)
    assert.equal(hostAllowed(env, 'newx.mariellemadern.nl'), false)
    assert.equal(hostAllowed(env, 'new.mariellemadern.nl.aanvaller.example'), false)
    assert.equal(hostAllowed(env, 'preview-pr-35-mariellemadern.mmadern.workers.dev'), false)
    // No wildcard and no secrets in the file
    assert.ok(!String(config.vars.ALLOWED_HOSTS).includes('*'))
    // Only plain variables, no secrets (the contact form and the sign-up form are on: exactly 'on')
    assert.deepEqual(Object.keys(config.vars), [
      'ALLOWED_HOSTS',
      'CONTACT_ENABLED',
      'BREVO_LIST_ID',
      'NEWSLETTER_ENABLED',
    ])
    assert.equal(config.vars.CONTACT_ENABLED, 'on')
    assert.equal(config.vars.NEWSLETTER_ENABLED, 'on')
    // The list number of the newsletter (list 'Nieuwsbrief' in Brevo); the key is a secret and is not here
    assert.equal(config.vars.BREVO_LIST_ID, '4')
    assert.ok(!JSON.stringify(config).includes('BREVO_API_KEY'))
  })
  test('niet-toegestaan adres zonder secrets: 403 (de hostcontrole komt vóór de 503)', async () => {
    const address = 'https://mariellemadern.mmadern.workers.dev'
    const request = new Request(address + '/api/sheet-music', {
      method: 'POST',
      headers: { origin: address, 'content-type': 'application/json' },
      body: JSON.stringify(GOOD),
    })
    assert.equal((await run(request, {})).status, 403)
  })
  test('Turnstile onbereikbaar: 503', async () => {
    const res = await run(request(GOOD), makeEnvironment(), async () => {
      throw new Error('netwerk')
    })
    assert.equal(res.status, 503)
  })
  test('limiet per adres bereikt: 429 met Retry-After, geen mail', async () => {
    const env = makeEnvironment({ rateLimit: false })
    const res = await run(request(GOOD), env)
    assert.equal(res.status, 429)
    assert.equal(res.headers.get('retry-after'), '60')
    assert.equal(resendCalls().length, 0)
  })
  test('limiet per IP-adres bereikt: 429 en de andere limieten tellen niet mee', async () => {
    const env = makeEnvironment({ ipRateLimit: false })
    const res = await run(request(GOOD), env)
    assert.equal(res.status, 429)
    assert.deepEqual(env.RATE_LIMIT_ADDRESS.keys, [])
    assert.deepEqual(env.RATE_LIMIT_GLOBAL.keys, [])
    assert.equal(resendCalls().length, 0)
  })
  test('de IP-sleutel is een hash, hangt van het IP af en bevat het IP niet', async () => {
    const env = makeEnvironment()
    const withIp = (ip) =>
      new Request(SITE + '/api/sheet-music', {
        method: 'POST',
        headers: { origin: SITE, 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify(GOOD),
      })
    await run(withIp('192.0.2.7'), env)
    await run(withIp('192.0.2.7'), env)
    await run(withIp('192.0.2.8'), env)
    const [a, b, c] = env.RATE_LIMIT_IP.keys
    assert.match(a, /^[0-9a-f]{64}$/)
    assert.equal(a, b)
    assert.notEqual(a, c)
    assert.ok(!a.includes('192') && !a.includes('.'))
  })
  test('de sleutel van de limiet is een hash, niet het adres', async () => {
    const env = makeEnvironment()
    await run(request({ ...GOOD, email: 'Test@Example.org' }), env)
    const key = env.RATE_LIMIT_ADDRESS.keys[0]
    assert.match(key, /^[0-9a-f]{64}$/)
    assert.ok(!key.includes('@'))
    // capital letters do not count: the same address gives the same key
    await run(request({ ...GOOD, email: 'test@example.org' }), env)
    assert.equal(env.RATE_LIMIT_ADDRESS.keys[0], env.RATE_LIMIT_ADDRESS.keys[1])
  })
  test('geen bestand in de bucket: 404 en geen mail', async () => {
    const res = await run(request(GOOD), makeEnvironment({ file: false }))
    assert.equal(res.status, 404)
    assert.equal((await json(res)).error, 'no_file')
    assert.equal(resendCalls().length, 0)
  })
})

describe('the bucket: exactly sheet-music/<track>.pdf', () => {
  test('the key is exactly sheet-music/<track>.pdf for each of the eight tracks, and only that key is read', async () => {
    const slugs = [
      'in-het-licht',
      'kijk-eens-waar-je-nu-staat',
      'noem-mijn-naam',
      'spiegel',
      'u-geeft-leven',
      'u-ziet-mij',
      'voor-nu-en-voor-altijd',
      'wat-een-liefde',
    ]
    for (const slug of slugs) {
      const keys = []
      const env = { SHEET_MUSIC: { get: async (key) => (keys.push(key), null) } }
      assert.deepEqual(await readPdf(env, slug), { error: 'no_file' })
      assert.deepEqual(keys, [`sheet-music/${slug}.pdf`])
    }
  })

  test('a pdf in another place (bladmuziek/, a folder with a space, capitals) is not found: 404, no mail, and the answer names no path', async () => {
    for (const folder of ['bladmuziek', 'sheet music', 'Sheet-Music', 'sheet_music']) {
      const env = makeEnvironment({ file: folder })
      const res = await run(request(GOOD), env)
      assert.equal(res.status, 404, folder)
      assert.equal(await res.clone().text(), '{"error":"no_file"}', folder)
      assert.deepEqual(env.SHEET_MUSIC.keys, ['sheet-music/hart-van-glas.pdf'], folder)
      assert.equal(resendCalls().length, 0, folder)
    }
  })

  test('in the right place: 200 and one mail with the pdf', async () => {
    const env = makeEnvironment()
    const res = await run(request(GOOD), env)
    assert.equal(res.status, 200)
    assert.deepEqual(env.SHEET_MUSIC.keys, ['sheet-music/hart-van-glas.pdf'])
    assert.equal(resendCalls().length, 1)
  })
})

describe('versturen', () => {
  test('gelukt: één mail aan de bezoeker met de pdf als bijlage', async () => {
    const env = makeEnvironment()
    const res = await run(request(GOOD), env)
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: false })
    assert.deepEqual(env.SHEET_MUSIC.keys, ['sheet-music/hart-van-glas.pdf'])
    const mails = resendCalls()
    assert.equal(mails.length, 1)
    assert.equal(mails[0].init.headers.authorization, 'Bearer proef-sleutel')
    const body = JSON.parse(mails[0].init.body)
    assert.equal(body.from, 'Mariëlle Madern <hallo@mariellemadern.nl>')
    assert.deepEqual(body.to, ['test@example.org'])
    assert.equal(body.subject, 'De bladmuziek van Hart van glas')
    assert.equal(body.attachments.length, 1)
    assert.equal(body.attachments[0].filename, 'bladmuziek-hart-van-glas.pdf')
    assert.equal(Buffer.from(body.attachments[0].content, 'base64').toString(), '%PDF-1.4\n')
    assert.match(body.text, /^Dag Proefpersoon Verzonnen,/)
    // Mariëlle ends her mails with 'Liefs,' (plain text and HTML)
    assert.match(body.text, /\n\nLiefs,\n\nMariëlle Madern$/)
    assert.match(body.html, /<p>Liefs,<\/p>\n<p>Mariëlle Madern<\/p>$/)
    assert.doesNotMatch(body.text + body.html, /Hartelijke groet/)
  })
  test('Turnstile krijgt het geheim en het token, niet het adres van de bezoeker', async () => {
    await run(request(GOOD))
    const t = calls.find((g) => g.url.includes('turnstile'))
    const fields = Object.fromEntries(t.init.body)
    assert.deepEqual(Object.keys(fields).sort(), ['response', 'secret'])
  })
  test('met nieuwsbrief: het adres en de naam gaan naar Brevo; er is geen tweede mail en geen mail aan Mariëlle meer', async () => {
    const res = await run(request({ ...GOOD, newsletter: true }), makeEnvironment(), makeFetch())
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: true })
    // exactly one mail (the sheet music to the visitor), nothing to hallo@
    const mails = resendCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(mails.length, 1)
    assert.deepEqual(mails[0].to, ['test@example.org'])
    assert.ok(mails.every((m) => !m.to.includes('hallo@mariellemadern.nl')))
    // and one call to Brevo: the address, list 4, the source and the whole name in FIRSTNAME (LASTNAME stays empty)
    const b = brevoCalls()
    assert.equal(b.length, 1)
    assert.equal(b[0].url, 'https://api.brevo.com/v3/contacts')
    assert.equal(b[0].init.headers['api-key'], 'proef-brevo-sleutel')
    const body = JSON.parse(b[0].init.body)
    assert.equal(body.email, 'test@example.org')
    assert.deepEqual(body.listIds, [4])
    assert.equal(body.attributes.SOURCE, 'sheet-music:hart-van-glas')
    assert.equal(body.attributes.FIRSTNAME, 'Proefpersoon Verzonnen')
    assert.ok(!('LASTNAME' in body.attributes))
  })
  test('de hele ingevulde naam gaat in FIRSTNAME en wordt nooit gesplitst; gewone namen blijven zoals getypt', async () => {
    for (const name of [
      "Marie-Louise D'Hondt",
      'Jan de Vries',
      'Mariëlle',
      'Şebnem Çelik',
      'Anna van der Berg-Jansen',
      'Zoë',
    ]) {
      calls = []
      await run(request({ ...GOOD, name, newsletter: true }))
      const a = JSON.parse(brevoCalls()[0].init.body).attributes
      assert.equal(a.FIRSTNAME, name)
      assert.ok(!('LASTNAME' in a), name)
    }
  })
  test('een naam van precies 80 tekens gaat mee, 81 niet (de aanmelding gaat in beide gevallen door)', async () => {
    let res = await run(request({ ...GOOD, name: 'a'.repeat(80), newsletter: true }))
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: true })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.FIRSTNAME.length, 80)
    calls = []
    res = await run(request({ ...GOOD, name: 'a'.repeat(81), newsletter: true }))
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: true })
    assert.ok(!('FIRSTNAME' in JSON.parse(brevoCalls()[0].init.body).attributes))
  })
  test('een naam die er niet gewoon uitziet wordt weggelaten bij Brevo en blokkeert niets: de bladmuziek en de aanmelding gaan door', async () => {
    const bad = [
      'http://kwaad.example',
      'www.kwaad.example',
      'anna@voorbeeld.nl',
      'Anna <b>',
      'Anna (Jansen)',
      'Anna 2',
      'J.P. Jansen',
      '1234',
      'Anna Bcc: x@example.org',
    ]
    for (const name of bad) {
      calls = []
      const res = await run(request({ ...GOOD, name, newsletter: true }))
      assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: true }, name)
      assert.equal(resendCalls().length, 1, name)
      const a = JSON.parse(brevoCalls()[0].init.body).attributes
      assert.ok(!('FIRSTNAME' in a) && !('LASTNAME' in a), name)
      assert.equal(a.SOURCE, 'sheet-music:hart-van-glas')
    }
  })
  test('regeleinden en stuurtekens in de naam komen niet bij Brevo (de naam wordt eerst schoongemaakt)', async () => {
    await run(request({ ...GOOD, name: 'Anna\r\nJansen', newsletter: true }))
    const a = JSON.parse(brevoCalls()[0].init.body).attributes
    assert.equal(a.FIRSTNAME, 'Anna Jansen')
  })
  test('zonder het vakje gaat de naam nergens heen: geen aanroep naar Brevo', async () => {
    await run(request({ ...GOOD, name: 'Marie-Louise', newsletter: false }))
    assert.equal(brevoCalls().length, 0)
  })
  test('een ontbrekend eigen attribuut kost de naam niet: eerst zonder SOURCE en SUBSCRIBED_AT, de naam blijft', async () => {
    const res = await run(
      request({ ...GOOD, newsletter: true }),
      makeEnvironment(),
      makeFetch({ brevo: [400, 201] }),
    )
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: true })
    const body = brevoCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(body.length, 2)
    assert.deepEqual(body[1].attributes, { FIRSTNAME: 'Proefpersoon Verzonnen' })
  })
  test('de naam staat nooit in een antwoord of een log', async () => {
    const res = await run(request({ ...GOOD, newsletter: true }))
    assert.ok(!(await res.clone().text()).includes('Proefpersoon'))
    assert.deepEqual(logLines, [])
  })
  test('zonder het vakje: geen aanroep naar Brevo', async () => {
    const res = await run(request(GOOD))
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: false })
    assert.equal(brevoCalls().length, 0)
  })
  test('de aanmelding komt ná de mail met de pdf', async () => {
    await run(request({ ...GOOD, newsletter: true }))
    const order = calls
      .filter((g) => !g.url.includes('turnstile'))
      .map((g) => (g.url.includes('resend') ? 'mail' : 'brevo'))
    assert.deepEqual(order, ['mail', 'brevo'])
  })
  test('de mail met de pdf mislukt: geen aanmelding bij Brevo (de bezoeker krijgt een foutmelding en probeert het opnieuw)', async () => {
    const res = await run(
      request({ ...GOOD, newsletter: true }),
      makeEnvironment(),
      makeFetch({ resend: [500] }),
    )
    assert.equal(res.status, 502)
    assert.equal(brevoCalls().length, 0)
  })
  test('Brevo mislukt (500, 401, geen verbinding, ongeldig): de bezoeker krijgt de bladmuziek wel, zonder fout', async () => {
    for (const brevo of [[500], [401], ['netwerk'], [400, 400, 400]]) {
      calls = []
      const res = await run(
        request({ ...GOOD, newsletter: true }),
        makeEnvironment(),
        makeFetch({ brevo }),
      )
      assert.equal(res.status, 200, String(brevo))
      assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: false })
      assert.equal(resendCalls().length, 1)
    }
  })
  test('Brevo niet ingesteld (geen sleutel of lijstnummer): de bladmuziek gaat gewoon, geen aanroep naar Brevo', async () => {
    for (const away of ['BREVO_API_KEY', 'BREVO_LIST_ID']) {
      calls = []
      const env = makeEnvironment()
      delete env[away]
      const res = await run(request({ ...GOOD, newsletter: true }), env)
      assert.equal(res.status, 200)
      assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: false })
      assert.equal(brevoCalls().length, 0)
    }
  })
  test('een naam met HTML of regeleinden komt niet in de mail aan de bezoeker: alleen Dag,', async () => {
    await run(request({ ...GOOD, name: '<b>Proef</b>\r\nBcc: x@example.org' }))
    const body = JSON.parse(resendCalls()[0].init.body)
    assert.match(body.text, /^Dag,\n\n/)
    assert.match(body.html, /^<p>Dag,<\/p>/)
    assert.ok(
      !body.html.includes('<b>') && !body.html.includes('Proef') && !body.html.includes('Bcc'),
    )
    assert.ok(!body.text.includes('\r'))
  })
  test('Resend: daglimiet of maandlimiet geeft 503, een andere fout 502', async () => {
    assert.equal(
      (await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [429] }))).status,
      503,
    )
    assert.equal(
      (await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [500] }))).status,
      502,
    )
  })
})

describe('privacy', () => {
  test('geen naam of adres in antwoorden of in wat de Worker logt', async () => {
    const name = 'Proefpersoon Verzonnen'
    const email = 'test@example.org'
    const ip = '192.0.2.7'
    const responses = []
    for (const body of [
      GOOD,
      { ...GOOD, newsletter: true },
      { ...GOOD, email: 'kapot' },
      { ...GOOD, track: 'bestaat-niet' },
    ]) {
      responses.push(await (await run(request(body))).text())
    }
    responses.push(
      await (await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [500] }))).text(),
    )
    responses.push(await (await run(request(GOOD), makeEnvironment({ rateLimit: false }))).text())
    for (const text of [...responses, ...logLines]) {
      assert.ok(!text.includes(name) && !text.includes(email) && !text.includes(ip), text)
    }
    assert.deepEqual(logLines, [])
  })
  test('antwoorden zijn niet te bewaren en niet te indexeren', async () => {
    const res = await run(request(GOOD))
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  })
})

describe('de alinea over de nieuwsbrief in de mail met de bladmuziek', () => {
  const PARAGRAPH =
    'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.'
  const WITHOUT = [
    'Dag Anna,',
    'Fijn dat je de bladmuziek van Spiegel wilt hebben. Je vindt hem in de bijlage.',
    'Ik hoop dat het nummer je iets brengt, wanneer je het speelt of zingt.',
    'Liefs,',
    'Mariëlle Madern',
  ]
  const WITH = [...WITHOUT.slice(0, 3), PARAGRAPH, ...WITHOUT.slice(3)]

  test('zonder het vakje is de mail ongewijzigd (precies de bestaande tekst, platte tekst en HTML)', () => {
    const mail = mailVisitor({ name: 'Anna', title: 'Spiegel', newsletter: false })
    assert.equal(mail.text, WITHOUT.join('\n\n'))
    assert.equal(mail.html, WITHOUT.map((a) => `<p>${a}</p>`).join('\n'))
    assert.ok(!mail.text.includes('newsletter') && !mail.html.includes('newsletter'))
  })
  test('met het vakje staat de alinea na "Ik hoop dat het nummer..." en vóór "Liefs," en "Mariëlle Madern", in platte tekst en HTML', () => {
    const mail = mailVisitor({ name: 'Anna', title: 'Spiegel', newsletter: true })
    assert.equal(mail.text, WITH.join('\n\n'))
    assert.equal(mail.html, WITH.map((a) => `<p>${a}</p>`).join('\n'))
    assert.ok(mail.text.indexOf('Ik hoop dat het nummer') < mail.text.indexOf(PARAGRAPH))
    assert.ok(mail.text.indexOf(PARAGRAPH) < mail.text.indexOf('Liefs,'))
    assert.ok(mail.html.indexOf(PARAGRAPH) < mail.html.indexOf('<p>Liefs,</p>'))
    // the subject line stays the same
    assert.equal(mail.subject, 'De bladmuziek van Spiegel')
  })
  test('geen dubbele lege regels, geen lege alinea, geen em dash, geen persoonsgegevens in de alinea', () => {
    for (const name of ['Anna', '<b>Anna</b>', 'anna@voorbeeld.nl', '']) {
      const mail = mailVisitor({ name, title: 'Spiegel', newsletter: true })
      assert.ok(!/\n{3,}/.test(mail.text), name)
      assert.ok(!mail.html.includes('<p></p>') && !/\n{2,}/.test(mail.html), name)
      assert.ok(!mail.text.includes('\u2014') && !mail.html.includes('\u2014'), name)
      assert.ok(mail.text.includes(PARAGRAPH) && mail.html.includes(`<p>${PARAGRAPH}</p>`), name)
    }
    // the paragraph itself is fixed text: no name, address, title or link
    assert.ok(!/[@:/]|http|www/.test(PARAGRAPH))
    // and it does not change with the data of the visitor
    const a = mailVisitor({ name: 'Anna', title: 'Spiegel', newsletter: true }).text
    const two = mailVisitor({
      name: 'Jan de Vries',
      title: 'Hart van glas',
      newsletter: true,
    }).text
    assert.ok(a.includes(PARAGRAPH) && two.includes(PARAGRAPH))
  })
  test('bij een naam die niet gewoon is, staat er "Dag," en de alinea blijft op dezelfde plek', () => {
    const mail = mailVisitor({ name: 'http://kwaad.example', title: 'Spiegel', newsletter: true })
    assert.match(mail.text, /^Dag,\n\n/)
    assert.equal(mail.text, ['Dag,', ...WITH.slice(1)].join('\n\n'))
  })
  test('via het eindpunt: met het vakje staat de alinea in de mail met de pdf, zonder vakje niet; geen tweede mail', async () => {
    await run(request({ ...GOOD, newsletter: true }))
    const mails = resendCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(mails.length, 1)
    assert.ok(mails[0].text.includes(PARAGRAPH) && mails[0].html.includes(`<p>${PARAGRAPH}</p>`))
    assert.ok(mails[0].text.indexOf(PARAGRAPH) < mails[0].text.indexOf('Liefs,'))
    assert.equal(mails[0].attachments.length, 1)
    calls = []
    await run(request({ ...GOOD, newsletter: false }))
    const without = resendCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(without.length, 1)
    assert.ok(!without[0].text.includes('newsletter') && !without[0].html.includes('newsletter'))
  })
  test('de mail gaat ook uit met de alinea als de aanmelding bij Brevo mislukt (de mail komt eerst)', async () => {
    await run(
      request({ ...GOOD, newsletter: true }),
      makeEnvironment(),
      makeFetch({ brevo: [500] }),
    )
    const mails = resendCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(mails.length, 1)
    assert.ok(mails[0].text.includes(PARAGRAPH))
  })
})

describe('veiligeNaam met een eigen maximum (voor Brevo)', () => {
  test('standaard 40 tekens (de aanhef); met een maximum van 60 of 80 mogen langere namen', () => {
    const lang = 'Anna Maria van der Berg-Jansen Wilhelmina Oranje'.slice(0, 48)
    assert.equal(safeName(lang), null)
    assert.equal(safeName(lang, 60), lang)
    assert.equal(safeName('a'.repeat(60), 60)?.length, 60)
    assert.equal(safeName('a'.repeat(61), 60), null)
    assert.equal(safeName('a'.repeat(80), 80)?.length, 80)
    assert.equal(safeName('a'.repeat(81), 80), null)
  })
  test("Marie-Louise, D’Hondt en D'Hondt blijven, een punt of cijfer niet, op elk maximum", () => {
    for (const max of [40, 60, 80]) {
      assert.equal(safeName('Marie-Louise', max), 'Marie-Louise')
      assert.equal(safeName("D'Hondt", max), "D'Hondt")
      assert.equal(safeName('D’Hondt', max), 'D’Hondt')
      assert.equal(safeName('J.P. Jansen', max), null)
      assert.equal(safeName('Anna 2', max), null)
    }
  })
})

describe('aanhef van de mail met de bladmuziek', () => {
  test("gewone namen staan in de aanhef: 'Dag <naam>,'", () => {
    for (const name of [
      'Anna',
      'Anna-Marie',
      'Zoë',
      "O'Neil",
      'O’Neil',
      'Jan de Vries',
      'Şebnem Çelik',
      'Łukasz',
      'José  Maria',
      '  Anna  ',
    ]) {
      const expected = name.trim().replace(/ {2,}/g, ' ')
      assert.equal(safeName(name), expected, name)
      const mail = mailVisitor({ name, title: 'Spiegel', newsletter: false })
      assert.match(
        mail.text,
        new RegExp(`^Dag ${expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},\n\n`),
        name,
      )
    }
    // a name with a loose accent (e + combining mark) also counts as letters
    assert.equal(safeName('Zoe\u0308'), 'Zoe\u0308')
  })

  test("al het andere geeft 'Dag,' zonder naam", () => {
    for (const name of [
      'anna@voorbeeld.nl',
      'http://x.nl',
      'www.x.nl',
      'Anna <b>',
      '<script>alert(1)</script>',
      'Anna\nBcc: x',
      'Anna\r\nSubject: x',
      'Anna\tJansen',
      'Anna 2',
      '2Pac',
      'Anna (Jansen)',
      'Anna, Jansen',
      'Anna: Jansen',
      'x'.repeat(41),
      'Jan ' + 'x'.repeat(37),
      '',
      '   ',
      '-',
      "'",
      '- -',
      '1234',
      'Anna\u00a0Jansen',
      'Anna\u0000',
      null,
      undefined,
    ]) {
      assert.equal(safeName(name), null, JSON.stringify(name))
      const mail = mailVisitor({ name, title: 'Spiegel', newsletter: false })
      assert.match(mail.text, /^Dag,\n\n/, JSON.stringify(name))
      assert.match(mail.html, /^<p>Dag,<\/p>/, JSON.stringify(name))
    }
  })

  test('de grens ligt op 40 tekens (na trimmen en dubbele spaties samenvoegen)', () => {
    assert.equal(safeName('x'.repeat(40)), 'x'.repeat(40))
    assert.equal(safeName('x'.repeat(41)), null)
    assert.equal(safeName('  ' + 'x'.repeat(40) + '  '), 'x'.repeat(40))
    assert.equal(
      safeName('x'.repeat(19) + '     ' + 'x'.repeat(20)),
      'x'.repeat(19) + ' ' + 'x'.repeat(20),
    ) // 40 after merging
    // characters count, not bytes: 40 letters with accents and 40 emoji letters
    assert.equal(safeName('é'.repeat(40)), 'é'.repeat(40))
    assert.equal(safeName('😀'.repeat(3)), null)
  })

  test('platte tekst en HTML hebben dezelfde aanhef; een apostrof wordt in de HTML veilig gemaakt', () => {
    const mail = mailVisitor({ name: "O'Neil", title: 'Spiegel', newsletter: false })
    assert.match(mail.text, /^Dag O'Neil,\n\n/)
    assert.match(mail.html, /^<p>Dag O&#39;Neil,<\/p>/)
  })
})
