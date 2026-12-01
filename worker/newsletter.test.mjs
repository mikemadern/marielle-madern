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
const ACTION = 'nieuwsbrief'
const NOW = new Date('2026-11-24T10:00:00Z')
const GOOD = { email: 'test@example.org', token: 'proef' }

let calls
let logLines
let origineel

function makeD1({ fout = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      if (fout === 'prepare') throw new Error('database kapot')
      const command = db.prepare(sql)
      return {
        bind: (...args) => ({
          run: async () => {
            if (fout === 'run') throw new Error('database kapot')
            return command.run(...args)
          },
        }),
      }
    },
  }
}
const rows = (d1) =>
  d1.db
    .prepare('SELECT * FROM berichten ORDER BY aangemaakt')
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
    ...(enabled ? { NIEUWSBRIEF_AAN: 'aan' } : {}),
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIJST_ID: '4',
    TURNSTILE_SECRET: 'proef-geheim',
    RESEND_API_KEY: 'proef-resend',
    LIMIET_NIEUWSBRIEF_IP: limiter(),
    LIMIET_NIEUWSBRIEF_ADRES: limiter(),
    LIMIET_NIEUWSBRIEF_ALGEMEEN: limiter(),
    // de limieten van de andere formulieren: die mogen hier niet worden gebruikt
    LIMIET_IP: limiter(),
    LIMIET_ADRES: limiter(),
    LIMIET_ALGEMEEN: limiter(),
    ...(d1 ? { BERICHTEN: d1 } : {}),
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
  { host = HOSTNAME, methode = 'POST', type = 'application/json', path = '/api/nieuwsbrief' } = {},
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
  origineel = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, origineel))

describe('routes, uit en de hostcontrole', () => {
  test('GET: 405', async () => {
    assert.equal((await run(null, makeEnvironment(), {}, {}, { methode: 'GET' })).status, 405)
  })
  test('staat standaard UIT: zonder NIEUWSBRIEF_AAN geeft het eindpunt 503 en doet niets', async () => {
    const res = await run(GOOD, makeEnvironment({ enabled: false }))
    assert.equal(res.status, 503)
    assert.equal((await json(res)).fout, 'uitgeschakeld')
    assert.equal(calls.length, 0)
  })
  test('NIEUWSBRIEF_AAN moet precies "aan" zijn', async () => {
    for (const value of ['ja', '', 'AAN', 'true']) {
      const env = { ...makeEnvironment(), NIEUWSBRIEF_AAN: value }
      assert.equal((await run(GOOD, env)).status, 503, value)
    }
  })
  test('zonder sleutel, lijstnummer, secret of limieten: 503 en niets verzonden', async () => {
    for (const away of [
      'BREVO_API_KEY',
      'BREVO_LIJST_ID',
      'TURNSTILE_SECRET',
      'LIMIET_NIEUWSBRIEF_IP',
      'LIMIET_NIEUWSBRIEF_ADRES',
      'LIMIET_NIEUWSBRIEF_ALGEMEEN',
    ]) {
      calls = []
      const res = await run(GOOD, makeEnvironment({ without: [away] }))
      assert.equal(res.status, 503, away)
      assert.equal(calls.length, 0, away)
    }
    assert.equal((await run(GOOD, { ...makeEnvironment(), BREVO_LIJST_ID: 'vier' })).status, 503)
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
    const large = await run({ ...GOOD, voornaam: 'x'.repeat(3000) })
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
      assert.deepEqual(await json(res), { fout: 'ongeldig', veld: 'email' })
      assert.equal(calls.length, 0)
    }
  })
  test('zonder token: 400 controle_mislukt', async () => {
    const res = await run({ email: GOOD.email })
    assert.equal(res.status, 400)
    assert.equal((await json(res)).fout, 'controle_mislukt')
  })
  test('honeypot gevuld: 200 en niets gedaan (ook niet opgeslagen)', async () => {
    const env = makeEnvironment()
    const res = await run({ ...GOOD, website: 'http://spam.example' }, env)
    assert.deepEqual(await json(res), { ok: true })
    assert.equal(calls.length, 0)
    assert.equal(rows(env.BERICHTEN).length, 0)
  })
  test('Turnstile: een token voor een andere actie of hostname wordt geweigerd', async () => {
    for (const turnstile of [
      { success: true, hostname: HOSTNAME, action: 'bladmuziek' },
      { success: true, hostname: HOSTNAME, action: 'contact' },
      { success: true, hostname: 'anders.example', action: ACTION },
      { success: false },
    ]) {
      calls = []
      const res = await run(GOOD, makeEnvironment(), { turnstile })
      assert.equal(res.status, 400, JSON.stringify(turnstile))
      assert.equal((await json(res)).fout, 'controle_mislukt')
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
    assert.equal(env.LIMIET_NIEUWSBRIEF_ADRES.keys[0], env.LIMIET_NIEUWSBRIEF_ADRES.keys[1])
    assert.equal(env.LIMIET_NIEUWSBRIEF_IP.keys.length, 2)
    assert.equal(env.LIMIET_NIEUWSBRIEF_ALGEMEEN.keys.length, 2)
    for (const other of ['LIMIET_IP', 'LIMIET_ADRES', 'LIMIET_ALGEMEEN'])
      assert.deepEqual(env[other].keys, [])
    // het IP-adres en het e-mailadres staan niet leesbaar in een sleutel
    for (const k of [...env.LIMIET_NIEUWSBRIEF_IP.keys, ...env.LIMIET_NIEUWSBRIEF_ADRES.keys])
      assert.ok(!k.includes('192.0.2.7') && !k.includes('example.org'), k)
    for (const which of [
      'LIMIET_NIEUWSBRIEF_IP',
      'LIMIET_NIEUWSBRIEF_ADRES',
      'LIMIET_NIEUWSBRIEF_ALGEMEEN',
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
      attributes: { BRON: 'formulier', AANGEMELD_OP: '2026-11-24' },
    })
    // geen mail via Resend (geen bevestiging, geen mail aan Mariëlle)
    assert.equal(calls.filter((g) => g.url.includes('resend')).length, 0)
  })
  test('met voornaam en achternaam: FIRSTNAME en LASTNAME gaan mee, zoals getypt (hoofdletters blijven)', async () => {
    await run({ ...GOOD, voornaam: 'Marie-Louise', achternaam: "D'Hondt" })
    assert.deepEqual(JSON.parse(brevoCalls()[0].init.body).attributes, {
      FIRSTNAME: 'Marie-Louise',
      LASTNAME: "D'Hondt",
      BRON: 'formulier',
      AANGEMELD_OP: '2026-11-24',
    })
  })
  test('gewone namen blijven: accenten, tussenvoegsels, een typografische apostrof, dubbele spaties en spaties eromheen', async () => {
    const cases = [
      ['Zoë', 'van der Berg', 'Zoë', 'van der Berg'],
      ['Şebnem', 'Çelik', 'Şebnem', 'Çelik'],
      ['Łukasz', 'D’Hondt', 'Łukasz', 'D’Hondt'],
      ['  Jan  ', ' de   Vries ', 'Jan', 'de Vries'],
    ]
    for (const [voornaam, achternaam, f, l] of cases) {
      calls = []
      await run({ ...GOOD, voornaam, achternaam })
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
      { naam: 'Anna' },
      ['Anna'],
      '',
    ]
    const compare = await json(await run())
    for (const naam of bad) {
      calls = []
      const res = await run({ ...GOOD, voornaam: naam, achternaam: naam })
      assert.equal(res.status, 200, JSON.stringify(naam))
      assert.deepEqual(await json(res), compare)
      const a = JSON.parse(brevoCalls()[0].init.body).attributes
      assert.equal(a.FIRSTNAME, undefined, JSON.stringify(naam))
      assert.equal(a.LASTNAME, undefined, JSON.stringify(naam))
      assert.equal(a.BRON, 'formulier')
    }
  })
  test('de grens: precies 60 tekens mag, 61 niet; alleen de achternaam of alleen de voornaam kan ook', async () => {
    await run({ ...GOOD, voornaam: 'a'.repeat(60) })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.FIRSTNAME.length, 60)
    calls = []
    await run({ ...GOOD, achternaam: 'b'.repeat(61) })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.LASTNAME, undefined)
    calls = []
    await run({ ...GOOD, achternaam: 'Jansen' })
    const a = JSON.parse(brevoCalls()[0].init.body).attributes
    assert.equal(a.FIRSTNAME, undefined)
    assert.equal(a.LASTNAME, 'Jansen')
  })
  test('een bestaand adres geeft hetzelfde antwoord; de PUT zet alleen de lijst (de eerste naam blijft)', async () => {
    const next = await json(await run({ ...GOOD, voornaam: 'Anna' }))
    calls = []
    const res = await run({ ...GOOD, voornaam: 'Iemand' }, makeEnvironment(), {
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
  test('een attribuut dat in Brevo ontbreekt: eerst zonder BRON en AANGEMELD_OP (de namen blijven), dan zonder attributen', async () => {
    const res = await run({ ...GOOD, voornaam: 'Anna', achternaam: 'Jansen' }, makeEnvironment(), {
      brevo: [[400, { code: 'invalid_parameter' }], [400, { code: 'invalid_parameter' }], 201],
    })
    assert.equal(res.status, 200)
    const body = brevoCalls().map((g) => JSON.parse(g.init.body))
    assert.equal(body.length, 3)
    assert.ok(body[0].attributes.BRON)
    assert.deepEqual(body[1].attributes, { FIRSTNAME: 'Anna', LASTNAME: 'Jansen' })
    assert.equal(body[2].attributes, undefined)
  })
  test('Brevo keurt het adres voorgoed af: 400 bij het veld email', async () => {
    const res = await run(GOOD, makeEnvironment(), {
      brevo: [[400, { code: 'missing_parameter' }]],
    })
    assert.equal(res.status, 400)
    assert.deepEqual(await json(res), { fout: 'ongeldig', veld: 'email' })
  })
})

describe('opslag in D1 (alleen voor een nieuwe poging)', () => {
  test('gelukt: de rij bestaat (soort nieuwsbrief, bron formulier, verzonden) maar adres en namen zijn meteen gewist', async () => {
    const env = makeEnvironment()
    const res = await run({ ...GOOD, voornaam: 'Anna', achternaam: 'Jansen' }, env)
    assert.deepEqual(await json(res), { ok: true })
    const [r, ...rest] = rows(env.BERICHTEN)
    assert.equal(rest.length, 0)
    assert.deepEqual(
      {
        soort: r.soort,
        onderwerp: r.onderwerp,
        dag: r.dag,
        status_hoofd: r.status_hoofd,
        status_tweede: r.status_tweede,
      },
      {
        soort: 'nieuwsbrief',
        onderwerp: 'formulier',
        dag: '2026-11-24',
        status_hoofd: 'verzonden',
        status_tweede: 'nvt',
      },
    )
    assert.deepEqual([r.naam, r.email, r.bericht, r.extra], [null, null, null, null])
    assert.equal(r.pogingen, 1)
  })
  test('afgekeurd: mislukt en meteen gewist', async () => {
    const env = makeEnvironment()
    await run({ ...GOOD, voornaam: 'Anna' }, env, { brevo: [[400, { code: 'missing_parameter' }]] })
    const [r] = rows(env.BERICHTEN)
    assert.equal(r.status_hoofd, 'mislukt')
    assert.deepEqual([r.naam, r.email, r.extra], [null, null, null])
  })
  test('Brevo tijdelijk weg (500, 429, 401, geen verbinding): 200 met later, de rij wacht met adres, voornaam (naam) en achternaam (extra)', async () => {
    for (const off of [500, 503, 429, 401, 403, 'netwerk']) {
      const env = makeEnvironment()
      const res = await run({ ...GOOD, voornaam: 'Anna', achternaam: 'Jansen' }, env, {
        brevo: [off],
      })
      assert.equal(res.status, 200, String(off))
      assert.deepEqual(await json(res), { ok: true, later: true })
      const [r] = rows(env.BERICHTEN)
      assert.equal(r.status_hoofd, 'wacht', String(off))
      assert.equal(r.email, 'test@example.org')
      assert.equal(r.naam, 'Anna')
      assert.deepEqual(JSON.parse(r.extra), { achternaam: 'Jansen' })
      assert.equal(r.pogingen, 1)
    }
  })
  test('alleen het adres en tijdelijk weg: de namen zijn leeg, extra ook', async () => {
    const env = makeEnvironment()
    await run(GOOD, env, { brevo: [500] })
    const [r] = rows(env.BERICHTEN)
    assert.deepEqual([r.naam, r.extra], [null, null])
  })
  test('zonder database en Brevo tijdelijk weg: 503 (er is niets om later te herhalen)', async () => {
    const res = await run(GOOD, makeEnvironment({ d1: null }), { brevo: [500] })
    assert.equal(res.status, 503)
    assert.equal((await json(res)).fout, 'tijdelijk_niet_beschikbaar')
  })
  test('zonder database of met een kapotte database gaat de aanmelding gewoon door', async () => {
    for (const d1 of [null, makeD1({ fout: 'prepare' }), makeD1({ fout: 'run' })]) {
      calls = []
      const res = await run({ ...GOOD, voornaam: 'Anna' }, makeEnvironment({ d1 }))
      assert.equal(res.status, 200)
      assert.deepEqual(await json(res), { ok: true })
      assert.equal(brevoCalls().length, 1)
    }
    assert.deepEqual(logLines, [])
  })
  test('een kapotte database en Brevo tijdelijk weg: 503', async () => {
    const res = await run(GOOD, makeEnvironment({ d1: makeD1({ fout: 'run' }) }), { brevo: [500] })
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
    const body = { ...GOOD, voornaam: 'Proefnaam', achternaam: 'Verzonnen' }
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
    rateLimit.LIMIET_NIEUWSBRIEF_IP = {
      async limit() {
        return { success: false }
      },
    }
    responses.push(await (await run(body, rateLimit)).text())
    for (const tekst of [...responses, ...logLines])
      for (const g of secrets) assert.ok(!tekst.includes(g), `${g} in ${tekst}`)
    assert.deepEqual(logLines, [])
  })
  test('antwoorden zijn niet te bewaren en niet te indexeren', async () => {
    const res = await run()
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex')
  })
  test('wrangler.jsonc: drie eigen limieten met eigen namespace_id; het eindpunt staat aan (NIEUWSBRIEF_AAN is aan, in het bestand); het lijstnummer is 4', () => {
    const tekst = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf-8')
    const config = JSON.parse(
      tekst
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))
        .join('\n'),
    )
    const next = config.ratelimits.filter((r) => r.name.startsWith('LIMIET_NIEUWSBRIEF_'))
    assert.deepEqual(next.map((r) => r.name).sort(), [
      'LIMIET_NIEUWSBRIEF_ADRES',
      'LIMIET_NIEUWSBRIEF_ALGEMEEN',
      'LIMIET_NIEUWSBRIEF_IP',
    ])
    const ids = config.ratelimits.map((r) => r.namespace_id)
    assert.equal(new Set(ids).size, ids.length, 'namespace_id moet uniek zijn')
    const per = Object.fromEntries(next.map((r) => [r.name, [r.simple.limit, r.simple.period]]))
    assert.deepEqual(per, {
      LIMIET_NIEUWSBRIEF_IP: [3, 60],
      LIMIET_NIEUWSBRIEF_ADRES: [1, 60],
      LIMIET_NIEUWSBRIEF_ALGEMEEN: [10, 60],
    })
    assert.equal(config.vars.NIEUWSBRIEF_AAN, 'aan')
    assert.equal(config.vars.BREVO_LIJST_ID, '4')
  })
})
