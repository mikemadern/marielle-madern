// Tests van het losse aanmeldformulier voor de nieuwsbrief (worker/newsletter.mjs). De database is echte SQLite
// (node:sqlite, zoals D1); Brevo, Turnstile en de limieten zijn nagebootst: er gaat geen echte aanroep weg en er is geen
// echte sleutel nodig. Alle namen, adressen en sleutels zijn verzonnen.
// Draaien: pnpm test:worker
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { handle } from './api.mjs'
import { SCHEMA } from './storage.mjs'

const HOSTNAME = 'mariellemadern.nl'
const ACTION = 'newsletter'
const NOW = new Date('2026-11-24T10:00:00Z')
const GOOD = { email: 'test@example.org', token: 'proef' }

let calls
let logLines
let original

function makeD1({ error = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      if (error === 'prepare') throw new Error('database kapot')
      const command = db.prepare(sql)
      return {
        bind: (...args) => ({
          run: async () => {
            if (error === 'run') throw new Error('database kapot')
            return command.run(...args)
          },
        }),
      }
    },
  }
}
const rows = (d1) =>
  d1.db
    .prepare('SELECT * FROM messages ORDER BY created_at')
    .all()
    .map((r) => ({ ...r }))

function makeEnvironment({ d1 = makeD1(), enabled = true, without = [] } = {}) {
  const limiter = (set = true) => ({
    keys: [],
    async limit({ key }) {
      this.keys.push(key)
      return { success: set }
    },
  })
  const env = {
    ...(enabled ? { NEWSLETTER_ENABLED: 'on' } : {}),
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIST_ID: '4',
    TURNSTILE_SECRET: 'proef-geheim',
    RESEND_API_KEY: 'proef-resend',
    RATE_LIMIT_NEWSLETTER_IP: limiter(),
    RATE_LIMIT_NEWSLETTER_ADDRESS: limiter(),
    RATE_LIMIT_NEWSLETTER_GLOBAL: limiter(),
    // de limieten van de andere formulieren: die mogen hier niet worden gebruikt
    RATE_LIMIT_IP: limiter(),
    RATE_LIMIT_ADDRESS: limiter(),
    RATE_LIMIT_GLOBAL: limiter(),
    ...(d1 ? { MESSAGES: d1 } : {}),
  }
  for (const k of without) delete env[k]
  return env
}

// Nagebootste fetch: Turnstile (met de actie van het eindpunt) en Brevo (een uitkomst per aanroep)
function makeFetch({ action = ACTION, turnstile, brevo = [201] } = {}) {
  let n = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('turnstile'))
      return new Response(
        JSON.stringify(turnstile ?? { success: true, hostname: HOSTNAME, action: action }),
      )
    if (String(url).includes('brevo')) {
      const off = brevo[n++] ?? 201
      if (off === 'netwerk') throw new Error('geen verbinding')
      const [status, body] = Array.isArray(off) ? off : [off, {}]
      return new Response(status === 204 ? null : JSON.stringify(body), { status })
    }
    throw new Error(`onverwachte aanroep: ${url}`)
  }
}

const request = (
  body,
  { host = HOSTNAME, methode = 'POST', type = 'application/json', path = '/api/newsletter' } = {},
) =>
  new Request(`https://${host}${path}`, {
    method: methode,
    headers: { origin: `https://${host}`, 'content-type': type, 'cf-connecting-ip': '192.0.2.7' },
    ...(methode === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })
const run = (body = GOOD, env = makeEnvironment(), options = {}, extra = {}, requestOptions = {}) =>
  handle(request(body, requestOptions), env, {
    list: {},
    fetch: makeFetch(options),
    now: () => NOW,
    ...extra,
  })
const brevoCalls = () => calls.filter((g) => g.url.includes('brevo'))
const json = (res) => res.json()

beforeEach(() => {
  calls = []
  logLines = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('routes, uit en de hostcontrole', () => {
  test('GET: 405', async () => {
    assert.equal((await run(null, makeEnvironment(), {}, {}, { methode: 'GET' })).status, 405)
  })
  test('staat standaard UIT: zonder NEWSLETTER_ENABLED geeft het eindpunt 503 en doet niets', async () => {
    const res = await run(GOOD, makeEnvironment({ enabled: false }))
    assert.equal(res.status, 503)
    assert.equal((await json(res)).error, 'disabled')
    assert.equal(calls.length, 0)
  })
  test('NEWSLETTER_ENABLED moet precies "on" zijn', async () => {
    for (const value of ['ja', '', 'AAN', 'true']) {
      const env = { ...makeEnvironment(), NEWSLETTER_ENABLED: value }
      assert.equal((await run(GOOD, env)).status, 503, value)
    }
  })
  test('zonder sleutel, lijstnummer, secret of limieten: 503 en niets verzonden', async () => {
    for (const away of [
      'BREVO_API_KEY',
      'BREVO_LIST_ID',
      'TURNSTILE_SECRET',
      'RATE_LIMIT_NEWSLETTER_IP',
      'RATE_LIMIT_NEWSLETTER_ADDRESS',
      'RATE_LIMIT_NEWSLETTER_GLOBAL',
    ]) {
      calls = []
      const res = await run(GOOD, makeEnvironment({ without: [away] }))
      assert.equal(res.status, 503, away)
      assert.equal(calls.length, 0, away)
    }
    assert.equal((await run(GOOD, { ...makeEnvironment(), BREVO_LIST_ID: 'vier' })).status, 503)
  })
  test('een andere hostname: 403, vóór de 503 (ook als het eindpunt uit staat)', async () => {
    assert.equal(
      (
        await run(
          GOOD,
          makeEnvironment(),
          {},
          {},
          { host: 'preview-pr-1-mariellemadern.mmadern.workers.dev' },
        )
      ).status,
      403,
    )
    assert.equal(
      (await run(GOOD, makeEnvironment({ enabled: false }), {}, {}, { host: 'voorbeeld.example' }))
        .status,
      403,
    )
  })
  test('te groot of geen JSON: geweigerd, en niets verzonden', async () => {
    const large = await run({ ...GOOD, firstName: 'x'.repeat(3000) })
    assert.equal(large.status, 413)
    const noJson = await run('<b>', makeEnvironment(), {}, {}, { type: 'text/plain' })
    assert.ok(noJson.status >= 400 && noJson.status < 500)
    assert.equal(calls.length, 0)
  })
})

describe('invoer en misbruik', () => {
  test('geen of ongeldig adres: 400 bij het veld email, niets verzonden', async () => {
    for (const email of [
      undefined,
      '',
      'kapot',
      'a@b',
      'x'.repeat(250) + '@example.org',
      12,
      null,
      ['a@example.org'],
    ]) {
      calls = []
      const res = await run({ ...GOOD, email })
      assert.equal(res.status, 400, String(email))
      assert.deepEqual(await json(res), { error: 'invalid', field: 'email' })
      assert.equal(calls.length, 0)
    }
  })
  test('zonder token: 400 controle_mislukt', async () => {
    const res = await run({ email: GOOD.email })
    assert.equal(res.status, 400)
    assert.equal((await json(res)).error, 'verification_failed')
  })
  test('honeypot gevuld: 200 en niets gedaan (ook niet opgeslagen)', async () => {
    const env = makeEnvironment()
    const res = await run({ ...GOOD, website: 'http://spam.example' }, env)
    assert.deepEqual(await json(res), { ok: true })
    assert.equal(calls.length, 0)
    assert.equal(rows(env.MESSAGES).length, 0)
  })
  test('Turnstile: een token voor een andere actie of hostname wordt geweigerd', async () => {
    for (const turnstile of [
      { success: true, hostname: HOSTNAME, action: 'sheet-music' },
      { success: true, hostname: HOSTNAME, action: 'contact' },
      { success: true, hostname: 'anders.example', action: ACTION },
      { success: false },
    ]) {
      calls = []
      const res = await run(GOOD, makeEnvironment(), { turnstile })
      assert.equal(res.status, 400, JSON.stringify(turnstile))
      assert.equal((await json(res)).error, 'verification_failed')
      assert.equal(brevoCalls().length, 0)
    }
  })
  test('Turnstile krijgt alleen het geheim en het token, niet het adres', async () => {
    await run(GOOD)
    const t = calls.find((g) => g.url.includes('turnstile'))
    assert.deepEqual(Object.keys(Object.fromEntries(t.init.body)).sort(), ['response', 'secret'])
  })
  test('limieten: eigen bindingen (de andere formulieren tellen niet mee), 429 met retry-after, adres in kleine letters', async () => {
    const env = makeEnvironment()
    await run({ ...GOOD, email: 'Test@Example.org' }, env)
    await run({ ...GOOD, email: 'test@example.org' }, env)
    assert.equal(
      env.RATE_LIMIT_NEWSLETTER_ADDRESS.keys[0],
      env.RATE_LIMIT_NEWSLETTER_ADDRESS.keys[1],
    )
    assert.equal(env.RATE_LIMIT_NEWSLETTER_IP.keys.length, 2)
    assert.equal(env.RATE_LIMIT_NEWSLETTER_GLOBAL.keys.length, 2)
    for (const other of ['RATE_LIMIT_IP', 'RATE_LIMIT_ADDRESS', 'RATE_LIMIT_GLOBAL'])
      assert.deepEqual(env[other].keys, [])
    // het IP-adres en het e-mailadres staan niet leesbaar in een sleutel
    for (const k of [
      ...env.RATE_LIMIT_NEWSLETTER_IP.keys,
      ...env.RATE_LIMIT_NEWSLETTER_ADDRESS.keys,
    ])
      assert.ok(!k.includes('192.0.2.7') && !k.includes('example.org'), k)
    for (const which of [
      'RATE_LIMIT_NEWSLETTER_IP',
      'RATE_LIMIT_NEWSLETTER_ADDRESS',
      'RATE_LIMIT_NEWSLETTER_GLOBAL',
    ]) {
      calls = []
      const e = makeEnvironment()
      e[which] = {
        async limit() {
          return { success: false }
        },
      }
      const res = await run(GOOD, e)
      assert.equal(res.status, 429, which)
      assert.equal(res.headers.get('retry-after'), '60')
      assert.equal(brevoCalls().length, 0, which)
    }
  })
})

describe('aanmelden bij Brevo', () => {
  test('alleen het adres: één aanroep met adres, lijst 4, bron en dag; geen mail aan iemand', async () => {
    const res = await run()
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true })
    assert.equal(brevoCalls().length, 1)
    const [b] = brevoCalls()
    assert.equal(b.url, 'https://api.brevo.com/v3/contacts')
    assert.equal(b.init.headers['api-key'], 'proef-brevo-sleutel')
    assert.deepEqual(JSON.parse(b.init.body), {
      email: 'test@example.org',
      listIds: [4],
      attributes: { SOURCE: 'form', SUBSCRIBED_AT: '2026-11-24' },
    })
    // geen mail via Resend (geen bevestiging, geen mail aan Mariëlle)
    assert.equal(calls.filter((g) => g.url.includes('resend')).length, 0)
  })
  test('met voornaam en achternaam: FIRSTNAME en LASTNAME gaan mee, zoals getypt (hoofdletters blijven)', async () => {
    await run({ ...GOOD, firstName: 'Marie-Louise', lastName: "D'Hondt" })
    assert.deepEqual(JSON.parse(brevoCalls()[0].init.body).attributes, {
      FIRSTNAME: 'Marie-Louise',
      LASTNAME: "D'Hondt",
      SOURCE: 'form',
      SUBSCRIBED_AT: '2026-11-24',
    })
  })
  test('gewone namen blijven: accenten, tussenvoegsels, een typografische apostrof, dubbele spaties en spaties eromheen', async () => {
    const cases = [
      ['Zoë', 'van der Berg', 'Zoë', 'van der Berg'],
      ['Şebnem', 'Çelik', 'Şebnem', 'Çelik'],
      ['Łukasz', 'D’Hondt', 'Łukasz', 'D’Hondt'],
      ['  Jan  ', ' de   Vries ', 'Jan', 'de Vries'],
    ]
    for (const [firstName, lastName, f, l] of cases) {
      calls = []
      await run({ ...GOOD, firstName, lastName })
      const a = JSON.parse(brevoCalls()[0].init.body).attributes
      assert.equal(a.FIRSTNAME, f)
      assert.equal(a.LASTNAME, l)
    }
  })
  test('ongeldige namen worden weggelaten en blokkeren de aanmelding nooit (zelfde antwoord, geen hint)', async () => {
    const bad = [
      'anna@voorbeeld.nl',
      'http://kwaad.example',
      'www.kwaad.example',
      'Anna <b>',
      'Anna 2',
      'Anna (Jansen)',
      'J.P.',
      'Anna\r\nBcc: x@example.org',
      '-',
      '1234',
      'x'.repeat(61),
      12,
      null,
      { name: 'Anna' },
      ['Anna'],
      '',
    ]
    const compare = await json(await run())
    for (const name of bad) {
      calls = []
      const res = await run({ ...GOOD, firstName: name, lastName: name })
      assert.equal(res.status, 200, JSON.stringify(name))
      assert.deepEqual(await json(res), compare)
      const a = JSON.parse(brevoCalls()[0].init.body).attributes
      assert.equal(a.FIRSTNAME, undefined, JSON.stringify(name))
      assert.equal(a.LASTNAME, undefined, JSON.stringify(name))
      assert.equal(a.SOURCE, 'form')
    }
  })
  test('de grens: precies 60 tekens mag, 61 niet; alleen de achternaam of alleen de voornaam kan ook', async () => {
    await run({ ...GOOD, firstName: 'a'.repeat(60) })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.FIRSTNAME.length, 60)
    calls = []
    await run({ ...GOOD, lastName: 'b'.repeat(61) })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.LASTNAME, undefined)
    calls = []
    await run({ ...GOOD, lastName: 'Jansen' })
    const a = JSON.parse(brevoCalls()[0].init.body).attributes
    assert.equal(a.FIRSTNAME, undefined)
    assert.equal(a.LASTNAME, 'Jansen')
  })
  test('een bestaand adres geeft hetzelfde antwoord; de PUT zet alleen de lijst (de eerste naam blijft)', async () => {
    const next = await json(await run({ ...GOOD, firstName: 'Anna' }))
    calls = []
    const res = await run({ ...GOOD, firstName: 'Iemand' }, makeEnvironment(), {
      brevo: [[400, { code: 'duplicate_parameter' }], 204],
    })
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), next)
    const [post, put] = brevoCalls()
    assert.equal(put.init.method, 'PUT')
    assert.equal(put.url, 'https://api.brevo.com/v3/contacts/test%40example.org')
    assert.deepEqual(JSON.parse(put.init.body), { listIds: [4] })
    assert.ok(post)
  })
  test('een attribuut dat in Brevo ontbreekt: eerst zonder SOURCE en SUBSCRIBED_AT (de namen blijven), dan zonder attributen', async () => {
    const res = await run({ ...GOOD, firstName: 'Anna', lastName: 'Jansen' }, makeEnvironment(), {
      brevo: [[400, { code: 'invalid_parameter' }], [400, { code: 'invalid_parameter' }], 201],
    })
    assert.equal(res.status, 200)
    const body = brevoCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(body.length, 3)
    assert.ok(body[0].attributes.SOURCE)
    assert.deepEqual(body[1].attributes, { FIRSTNAME: 'Anna', LASTNAME: 'Jansen' })
    assert.equal(body[2].attributes, undefined)
  })
  test('Brevo keurt het adres voorgoed af: 400 bij het veld email', async () => {
    const res = await run(GOOD, makeEnvironment(), {
      brevo: [[400, { code: 'missing_parameter' }]],
    })
    assert.equal(res.status, 400)
    assert.deepEqual(await json(res), { error: 'invalid', field: 'email' })
  })
})

describe('opslag in D1 (alleen voor een nieuwe poging)', () => {
  test('gelukt: de rij bestaat (soort nieuwsbrief, bron formulier, verzonden) maar adres en namen zijn meteen gewist', async () => {
    const env = makeEnvironment()
    const res = await run({ ...GOOD, firstName: 'Anna', lastName: 'Jansen' }, env)
    assert.deepEqual(await json(res), { ok: true })
    const [r, ...rest] = rows(env.MESSAGES)
    assert.equal(rest.length, 0)
    assert.deepEqual(
      {
        kind: r.kind,
        subject: r.subject,
        day: r.day,
        status_primary: r.status_primary,
        status_secondary: r.status_secondary,
      },
      {
        kind: 'newsletter',
        subject: 'form',
        day: '2026-11-24',
        status_primary: 'sent',
        status_secondary: 'not_applicable',
      },
    )
    assert.deepEqual([r.name, r.email, r.message, r.extra], [null, null, null, null])
    assert.equal(r.attempts, 1)
  })
  test('afgekeurd: mislukt en meteen gewist', async () => {
    const env = makeEnvironment()
    await run({ ...GOOD, firstName: 'Anna' }, env, {
      brevo: [[400, { code: 'missing_parameter' }]],
    })
    const [r] = rows(env.MESSAGES)
    assert.equal(r.status_primary, 'failed')
    assert.deepEqual([r.name, r.email, r.extra], [null, null, null])
  })
  test('Brevo tijdelijk weg (500, 429, 401, geen verbinding): 200 met later, de rij wacht met adres, voornaam (naam) en achternaam (extra)', async () => {
    for (const off of [500, 503, 429, 401, 403, 'netwerk']) {
      const env = makeEnvironment()
      const res = await run({ ...GOOD, firstName: 'Anna', lastName: 'Jansen' }, env, {
        brevo: [off],
      })
      assert.equal(res.status, 200, String(off))
      assert.deepEqual(await json(res), { ok: true, delayed: true })
      const [r] = rows(env.MESSAGES)
      assert.equal(r.status_primary, 'pending', String(off))
      assert.equal(r.email, 'test@example.org')
      assert.equal(r.name, 'Anna')
      assert.deepEqual(JSON.parse(r.extra), { lastName: 'Jansen' })
      assert.equal(r.attempts, 1)
    }
  })
  test('alleen het adres en tijdelijk weg: de namen zijn leeg, extra ook', async () => {
    const env = makeEnvironment()
    await run(GOOD, env, { brevo: [500] })
    const [r] = rows(env.MESSAGES)
    assert.deepEqual([r.name, r.extra], [null, null])
  })
  test('zonder database en Brevo tijdelijk weg: 503 (er is niets om later te herhalen)', async () => {
    const res = await run(GOOD, makeEnvironment({ d1: null }), { brevo: [500] })
    assert.equal(res.status, 503)
    assert.equal((await json(res)).error, 'unavailable')
  })
  test('zonder database of met een kapotte database gaat de aanmelding gewoon door', async () => {
    for (const d1 of [null, makeD1({ error: 'prepare' }), makeD1({ error: 'run' })]) {
      calls = []
      const res = await run({ ...GOOD, firstName: 'Anna' }, makeEnvironment({ d1 }))
      assert.equal(res.status, 200)
      assert.deepEqual(await json(res), { ok: true })
      assert.equal(brevoCalls().length, 1)
    }
    assert.deepEqual(logLines, [])
  })
  test('een kapotte database en Brevo tijdelijk weg: 503', async () => {
    const res = await run(GOOD, makeEnvironment({ d1: makeD1({ error: 'run' }) }), { brevo: [500] })
    assert.equal(res.status, 503)
  })
})

describe('privacy en de configuratie', () => {
  test('geen adres, naam, IP-adres, token of sleutel in een antwoord of in wat de Worker logt', async () => {
    const secrets = [
      'test@example.org',
      'Proefnaam',
      'Verzonnen',
      '192.0.2.7',
      'proef-brevo-sleutel',
      'proef-geheim',
    ]
    const responses = []
    const body = { ...GOOD, firstName: 'Proefnaam', lastName: 'Verzonnen' }
    for (const [b, options, env] of [
      [body, {}, makeEnvironment()],
      [body, { brevo: [500] }, makeEnvironment()],
      [body, { brevo: [[400, { code: 'missing_parameter' }]] }, makeEnvironment()],
      [body, { brevo: [[400, { code: 'duplicate_parameter' }], 204] }, makeEnvironment()],
      [{ ...body, email: 'kapot' }, {}, makeEnvironment()],
      [body, { turnstile: { success: false } }, makeEnvironment()],
    ]) {
      responses.push(await (await run(b, env, options)).text())
    }
    const rateLimit = makeEnvironment()
    rateLimit.RATE_LIMIT_NEWSLETTER_IP = {
      async limit() {
        return { success: false }
      },
    }
    responses.push(await (await run(body, rateLimit)).text())
    for (const text of [...responses, ...logLines])
      for (const g of secrets) assert.ok(!text.includes(g), `${g} in ${text}`)
    assert.deepEqual(logLines, [])
  })
  test('antwoorden zijn niet te bewaren en niet te indexeren', async () => {
    const res = await run()
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex')
  })
  test('wrangler.jsonc: drie eigen limieten met eigen namespace_id; het eindpunt staat aan (NEWSLETTER_ENABLED is aan, in het bestand); het lijstnummer is 4', () => {
    const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf-8')
    const config = JSON.parse(
      text
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))
        .join('\n'),
    )
    const next = config.ratelimits.filter((r) => r.name.startsWith('RATE_LIMIT_NEWSLETTER_'))
    assert.deepEqual(next.map((r) => r.name).sort(), [
      'RATE_LIMIT_NEWSLETTER_ADDRESS',
      'RATE_LIMIT_NEWSLETTER_GLOBAL',
      'RATE_LIMIT_NEWSLETTER_IP',
    ])
    const ids = config.ratelimits.map((r) => r.namespace_id)
    assert.equal(new Set(ids).size, ids.length, 'namespace_id moet uniek zijn')
    const per = Object.fromEntries(next.map((r) => [r.name, [r.simple.limit, r.simple.period]]))
    assert.deepEqual(per, {
      RATE_LIMIT_NEWSLETTER_IP: [3, 60],
      RATE_LIMIT_NEWSLETTER_ADDRESS: [1, 60],
      RATE_LIMIT_NEWSLETTER_GLOBAL: [10, 60],
    })
    assert.equal(config.vars.NEWSLETTER_ENABLED, 'on')
    assert.equal(config.vars.BREVO_LIST_ID, '4')
  })
})
