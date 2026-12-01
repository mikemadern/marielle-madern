// Tests van de opslag in D1 (worker/storage.mjs) en het gebruik ervan door beide eindpunten. De database is echte SQLite
// (node:sqlite, zoals D1) met het schema uit opslag.mjs; Resend, Turnstile en de limieten zijn nagebootst. Alle namen
// en adressen zijn verzonnen.
// Draaien: pnpm test:worker
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { handle } from './api.mjs'
import { dayAmsterdam, SCHEMA } from './storage.mjs'

const HOSTNAME = 'mariellemadern.nl'
const LIST = { 'hart-van-glas': { title: 'Hart van glas' } }
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10])
const CONTACT = {
  name: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  subject: 'question',
  message: 'Een verzonnen vraag over een optreden.',
  token: 'proef',
}
const SHEET_MUSIC = {
  name: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  track: 'hart-van-glas',
  token: 'proef',
  newsletter: false,
}

let calls
let logLines
let original
let sqls

// Een D1-achtige binding op echte SQLite. `fout`: 'prepare' of 'run' laat de database kapot gaan.
function makeD1({ error = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      sqls.push(sql)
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

function makeEnvironment({ d1 = makeD1() } = {}) {
  const limiter = {
    async limit() {
      return { success: true }
    },
  }
  return {
    CONTACT_ENABLED: 'on',
    RESEND_API_KEY: 'proef-sleutel',
    TURNSTILE_SECRET: 'proef-geheim',
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIST_ID: '4',
    RATE_LIMIT_IP: limiter,
    RATE_LIMIT_ADDRESS: limiter,
    RATE_LIMIT_GLOBAL: limiter,
    RATE_LIMIT_CONTACT_IP: limiter,
    RATE_LIMIT_CONTACT_ADDRESS: limiter,
    RATE_LIMIT_CONTACT_GLOBAL: limiter,
    SHEET_MUSIC: {
      get: async (key) =>
        key === 'sheet-music/hart-van-glas.pdf'
          ? { size: PDF.length, arrayBuffer: async () => PDF.buffer }
          : null,
    },
    ...(d1 ? { MESSAGES: d1 } : {}),
  }
}

// Nagebootste fetch: Turnstile (met de actie van het eindpunt) en Resend (een uitkomst per mail; 'netwerk' gooit)
function makeFetch({ action, resend = [200, 200], turnstile, brevo = [201] } = {}) {
  let track = 0
  let brevoTrack = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('turnstile'))
      return new Response(
        JSON.stringify(turnstile ?? { success: true, hostname: HOSTNAME, action: action }),
      )
    if (String(url).includes('brevo')) {
      const off = brevo[brevoTrack++] ?? 201
      if (off === 'netwerk') throw new Error('geen verbinding')
      return new Response(JSON.stringify({ id: 1 }), { status: off })
    }
    const off = resend[track++] ?? 200
    if (off === 'netwerk') throw new Error('geen verbinding')
    return new Response(JSON.stringify({ id: 'proef' }), { status: off })
  }
}

const request = (path, body, { host = HOSTNAME } = {}) =>
  new Request(`https://${host}${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const contact = (body = CONTACT, env = makeEnvironment(), options = {}, extra = {}) =>
  handle(request('/api/contact', body), env, {
    list: LIST,
    fetch: makeFetch({ action: 'contact', ...options }),
    ...extra,
  })
const sheetMusic = (body = SHEET_MUSIC, env = makeEnvironment(), options = {}, extra = {}) =>
  handle(request('/api/sheet-music', body), env, {
    list: LIST,
    fetch: makeFetch({ action: 'sheet-music', ...options }),
    ...extra,
  })
const resend = () => calls.filter((g) => g.url.includes('resend'))
const brevoCalls = () => calls.filter((g) => g.url.includes('brevo'))
const json = async (res) => res.json()

beforeEach(() => {
  calls = []
  logLines = []
  sqls = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('opslaan bij gelukt versturen', () => {
  test('contact: het bericht staat in de database, beide mails zijn verzonden', async () => {
    const env = makeEnvironment()
    const now = new Date('2026-07-01T21:30:00Z') // 23:30 zomertijd: de dag is nog 1 juli in Amsterdam
    const res = await contact(
      { ...CONTACT, subject: 'booking', place: 'Verzonnen-stad', budget: 'nog niet bekend' },
      env,
      {},
      { now: () => now },
    )
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true })
    const [r, ...rest] = rows(env.MESSAGES)
    assert.equal(rest.length, 0)
    assert.match(r.id, /^[0-9a-f-]{36}$/)
    assert.deepEqual(
      {
        kind: r.kind,
        subject: r.subject,
        name: r.name,
        email: r.email,
        message: r.message,
        day: r.day,
      },
      {
        kind: 'contact',
        subject: 'booking',
        name: 'Proefpersoon Verzonnen',
        email: 'test@example.org',
        message: CONTACT.message,
        day: '2026-07-01',
      },
    )
    assert.equal(r.created_at, now.toISOString())
    assert.deepEqual(JSON.parse(r.extra), { place: 'Verzonnen-stad', budget: 'nog niet bekend' })
    assert.deepEqual([r.status_primary, r.status_secondary, r.attempts], ['sent', 'sent', 2])
    assert.equal(r.anonymized_at, null)
  })

  test('contact zonder boekingsvelden: extra is leeg', async () => {
    const env = makeEnvironment()
    await contact(CONTACT, env)
    assert.equal(rows(env.MESSAGES)[0].extra, null)
  })

  test('sheet-music: soort, nummer en nieuwsbriefvlag; geen bericht; zonder nieuwsbrief geen tweede mail', async () => {
    const env = makeEnvironment()
    const res = await sheetMusic(SHEET_MUSIC, env)
    assert.equal(res.status, 200)
    const [r] = rows(env.MESSAGES)
    assert.deepEqual(
      { kind: r.kind, subject: r.subject, name: r.name, email: r.email, message: r.message },
      {
        kind: 'sheet_music',
        subject: 'hart-van-glas',
        name: 'Proefpersoon Verzonnen',
        email: 'test@example.org',
        message: null,
      },
    )
    assert.deepEqual(JSON.parse(r.extra), { newsletter: false })
    assert.deepEqual(
      [r.status_primary, r.status_secondary, r.attempts],
      ['sent', 'not_applicable', 1],
    )
    assert.equal(resend().length, 1)
  })

  test('bladmuziek met nieuwsbrief: de aanmelding bij Brevo heeft zijn eigen status (tweede)', async () => {
    const env = makeEnvironment()
    const res = await sheetMusic({ ...SHEET_MUSIC, newsletter: true }, env)
    assert.deepEqual(await json(res), { ok: true, newsletterSubscribed: true })
    const [r] = rows(env.MESSAGES)
    assert.deepEqual(JSON.parse(r.extra), { newsletter: true })
    assert.deepEqual([r.status_primary, r.status_secondary, r.attempts], ['sent', 'sent', 2])
    // één mail (de pdf), één aanroep naar Brevo, geen mail aan Mariëlle
    assert.equal(resend().length, 1)
    assert.equal(brevoCalls().length, 1)
    // Brevo mislukt tijdelijk: de bezoeker heeft de pdf, de tweede status blijft op wacht (voor een nieuwe poging)
    for (const brevo of [[500], [401], ['netwerk']]) {
      const env2 = makeEnvironment()
      const res2 = await sheetMusic({ ...SHEET_MUSIC, newsletter: true }, env2, { brevo })
      assert.deepEqual(await json(res2), { ok: true, newsletterSubscribed: false })
      const [r2] = rows(env2.MESSAGES)
      assert.deepEqual([r2.status_primary, r2.status_secondary], ['sent', 'pending'], String(brevo))
      assert.equal(r2.email, 'test@example.org')
    }
    // De naam van de aanvraag gaat mee naar Brevo (de hele naam in FIRSTNAME), en de rij houdt hem 30 dagen
    const env4 = makeEnvironment()
    await sheetMusic({ ...SHEET_MUSIC, newsletter: true }, env4)
    const b = brevoCalls().pop()
    assert.equal(JSON.parse(b.init.body).attributes.FIRSTNAME, 'Proefpersoon Verzonnen')
    assert.equal(rows(env4.MESSAGES)[0].name, 'Proefpersoon Verzonnen')
    // Brevo keurt het adres voorgoed af (een andere 400): mislukt, geen nieuwe poging
    const env3 = makeEnvironment()
    await sheetMusic({ ...SHEET_MUSIC, newsletter: true }, env3, { brevo: [400, 400] })
    assert.equal(rows(env3.MESSAGES)[0].status_secondary, 'failed')
  })

  test('elke mail krijgt een Idempotency-Key met het id van het bericht', async () => {
    const env = makeEnvironment()
    await contact(CONTACT, env)
    const [r] = rows(env.MESSAGES)
    const keys = resend().map((g) => g.init.headers['idempotency-key'])
    assert.deepEqual(keys, [`${r.id}-primary`, `${r.id}-secondary`])
  })

  test('de dag volgt Europe/Amsterdam, niet UTC', () => {
    assert.equal(dayAmsterdam(new Date('2026-07-01T21:30:00Z')), '2026-07-01')
    assert.equal(dayAmsterdam(new Date('2026-07-01T22:30:00Z')), '2026-07-02')
    assert.equal(dayAmsterdam(new Date('2026-12-31T22:30:00Z')), '2026-12-31')
    assert.equal(dayAmsterdam(new Date('2026-12-31T23:30:00Z')), '2027-01-01')
  })
})

describe('zonder binding of met een kapotte database: het versturen gaat gewoon door', () => {
  test('zonder binding: dezelfde uitkomst en geen Idempotency-Key', async () => {
    for (const call of [contact, sheetMusic]) {
      calls = []
      const res = await call(
        call === contact ? CONTACT : SHEET_MUSIC,
        makeEnvironment({ d1: null }),
      )
      assert.equal(res.status, 200)
      assert.ok(resend().length >= 1)
      for (const g of resend()) assert.equal(g.init.headers['idempotency-key'], undefined)
    }
  })

  test('de database geeft een fout (bij voorbereiden of uitvoeren): 200 en de mails zijn verzonden, niets gelogd', async () => {
    for (const error of ['prepare', 'run']) {
      for (const call of [contact, sheetMusic]) {
        calls = []
        const env = makeEnvironment({ d1: makeD1({ error }) })
        const res = await call(call === contact ? CONTACT : SHEET_MUSIC, env)
        assert.equal(res.status, 200, `${error} ${call.name}`)
        assert.ok(resend().length >= 1)
        assert.equal(rows(makeD1()).length, 0)
        for (const g of resend())
          assert.equal(
            g.init.headers['idempotency-key'],
            undefined,
            'niet opgeslagen: geen sleutel',
          )
      }
    }
    assert.deepEqual(logLines, [])
  })

  test('de database geeft een fout en de mail mislukt ook: de fout van de mail (zoals zonder opslag)', async () => {
    const env = makeEnvironment({ d1: makeD1({ error: 'run' }) })
    assert.equal((await contact(CONTACT, env, { resend: [500] })).status, 502)
    assert.equal((await contact(CONTACT, env, { resend: [429] })).status, 503)
    assert.equal((await sheetMusic(SHEET_MUSIC, env, { resend: [500] })).status, 502)
    assert.equal((await sheetMusic(SHEET_MUSIC, env, { resend: [429] })).status, 503)
  })
})

describe('de mail mislukt', () => {
  test('tijdelijk (500, 429, geen verbinding) met opgeslagen bericht: 200 met later, status blijft wacht', async () => {
    for (const off of [500, 503, 429, 'netwerk']) {
      for (const [call, body, extra] of [
        [contact, CONTACT, { confirmationSent: false }],
        [sheetMusic, SHEET_MUSIC, { newsletterSubscribed: false }],
      ]) {
        const env = makeEnvironment()
        const res = await call(body, env, { resend: [off] })
        assert.equal(res.status, 200, `${off} ${call.name}`)
        assert.deepEqual(await json(res), { ok: true, delayed: true, ...extra })
        const [r] = rows(env.MESSAGES)
        assert.equal(r.status_primary, 'pending', `${off} ${call.name}`)
        assert.equal(r.attempts, 1)
        assert.ok(r.last_attempt_at)
        // het adres en het bericht staan er nog (voor de nieuwe poging)
        assert.equal(r.email, 'test@example.org')
      }
    }
  })

  test('de bevestiging mislukt tijdelijk: het bericht is aangekomen, die status blijft wacht', async () => {
    const env = makeEnvironment()
    const res = await contact(CONTACT, env, { resend: [200, 500] })
    assert.deepEqual(await json(res), { ok: true, confirmationSent: false })
    const [r] = rows(env.MESSAGES)
    assert.deepEqual([r.status_primary, r.status_secondary], ['sent', 'pending'])
  })

  test('permanent (een andere 4xx): status mislukt en 502', async () => {
    const env = makeEnvironment()
    const res = await sheetMusic(SHEET_MUSIC, env, { resend: [422] })
    assert.equal(res.status, 502)
    assert.deepEqual(await json(res), { error: 'send_failed' })
    assert.equal(rows(env.MESSAGES)[0].status_primary, 'failed')
    const env2 = makeEnvironment()
    assert.equal((await contact(CONTACT, env2, { resend: [400] })).status, 502)
    assert.equal(rows(env2.MESSAGES)[0].status_primary, 'failed')
  })
})

describe('wat niet wordt opgeslagen', () => {
  test('geen opslag bij een ongeldig verzoek, honeypot, mislukte Turnstile, limiet, geen pdf, ander adres of uitgeschakeld', async () => {
    const rateLimit = {
      async limit() {
        return { success: false }
      },
    }
    const cases = [
      ['contact ongeldig', (e) => contact({ ...CONTACT, email: 'kapot' }, e)],
      ['contact honeypot', (e) => contact({ ...CONTACT, website: 'http://x' }, e)],
      ['contact Turnstile', (e) => contact(CONTACT, e, { turnstile: { success: false } })],
      ['contact limiet', (e) => contact(CONTACT, { ...e, RATE_LIMIT_CONTACT_ADDRESS: rateLimit })],
      ['contact uit', (e) => contact(CONTACT, { ...e, CONTACT_ENABLED: undefined })],
      [
        'contact ander adres',
        (e) =>
          handle(
            request('/api/contact', CONTACT, {
              host: 'preview-pr-1-mariellemadern.mmadern.workers.dev',
            }),
            e,
            { list: LIST, fetch: makeFetch({ action: 'contact' }) },
          ),
      ],
      ['bladmuziek ongeldig', (e) => sheetMusic({ ...SHEET_MUSIC, track: 'bestaat-niet' }, e)],
      ['bladmuziek honeypot', (e) => sheetMusic({ ...SHEET_MUSIC, website: 'x' }, e)],
      [
        'bladmuziek Turnstile',
        (e) => sheetMusic(SHEET_MUSIC, e, { turnstile: { success: false } }),
      ],
      [
        'bladmuziek limiet',
        (e) => sheetMusic(SHEET_MUSIC, { ...e, RATE_LIMIT_ADDRESS: rateLimit }),
      ],
      [
        'bladmuziek geen pdf',
        (e) => sheetMusic(SHEET_MUSIC, { ...e, SHEET_MUSIC: { get: async () => null } }),
      ],
    ]
    for (const [name, call] of cases) {
      const env = makeEnvironment()
      await call(env)
      assert.equal(rows(env.MESSAGES).length, 0, name)
    }
  })
})

describe('privacy', () => {
  test('alle opdrachten aan de database zijn vast: niets van de bezoeker staat in de SQL, alleen in de parameters', async () => {
    const env = makeEnvironment()
    await contact(
      { ...CONTACT, name: "Robert'); DROP TABLE messages;--", message: 'geheim-bericht-xyz' },
      env,
    )
    await sheetMusic(SHEET_MUSIC, env)
    assert.equal(sqls.length, 5)
    for (const sql of sqls) {
      assert.ok(!/Robert|DROP|geheim-message|test@example|Proefpersoon/.test(sql), sql)
      assert.match(sql, /^\s*(INSERT INTO messages|UPDATE messages)/)
    }
    // de tabel bestaat nog, met beide rijen
    assert.equal(rows(env.MESSAGES).length, 2)
    assert.equal(rows(env.MESSAGES)[0].name, "Robert'); DROP TABLE messages;--")
  })

  test('geen naam, adres of bericht in de antwoorden of de logs; niets bewaard of gelogd bij een fout', async () => {
    const responses = []
    for (const [call, body] of [
      [contact, CONTACT],
      [sheetMusic, SHEET_MUSIC],
    ]) {
      for (const options of [{}, { resend: [500] }, { resend: [422] }, { resend: ['netwerk'] }]) {
        responses.push(await (await call(body, makeEnvironment(), options)).text())
      }
    }
    for (const text of [...responses, ...logLines]) {
      assert.ok(
        !['Proefpersoon', 'test@example.org', 'verzonnen vraag'].some((x) => text.includes(x)),
        text,
      )
    }
    assert.deepEqual(logLines, [])
  })

  test('het schema heeft precies de afgesproken kolommen', () => {
    const d1 = makeD1()
    assert.deepEqual(
      d1.db
        .prepare('PRAGMA table_info(messages)')
        .all()
        .map((k) => k.name),
      [
        'id',
        'kind',
        'created_at',
        'day',
        'subject',
        'name',
        'email',
        'message',
        'extra',
        'status_primary',
        'status_secondary',
        'attempts',
        'last_attempt_at',
        'anonymized_at',
      ],
    )
  })

  test('de README bevat precies de CREATE TABLE-opdracht uit de code, en wrangler.jsonc de binding met de database van de eigenaar', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf-8')
    assert.ok(readme.includes(SCHEMA), 'het schema in de README wijkt af van worker/storage.mjs')
    const config = JSON.parse(
      readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf-8')
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))
        .join('\n'),
    )
    assert.deepEqual(config.d1_databases, [
      {
        binding: 'MESSAGES',
        database_name: 'marielle-madern',
        database_id: '74756d1e-94a8-4909-9165-14e6190d95d4',
      },
    ])
    // de SQL-voorbeelden in de README werken op het schema
    const d1 = makeD1()
    const examples = [...readme.matchAll(/```sql\n([\s\S]*?)```/g)]
      .map((m) => m[1])
      .filter((t) => t.includes('-- De laatste 20'))[0]
    assert.ok(examples)
    const commands = examples
      .split('\n')
      .filter((r) => !r.startsWith('--'))
      .join('\n')
      .split(';')
      .map((t) => t.trim())
      .filter(Boolean)
    assert.equal(commands.length, 7)
    for (const sql of commands) d1.db.prepare(sql).all()
  })
})
