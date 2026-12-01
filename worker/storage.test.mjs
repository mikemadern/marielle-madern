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
const LIST = { 'hart-van-glas': { titel: 'Hart van glas' } }
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10])
const CONTACT = {
  naam: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  onderwerp: 'vraag',
  bericht: 'Een verzonnen vraag over een optreden.',
  token: 'proef',
}
const BLADMUZIEK = {
  naam: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  nummer: 'hart-van-glas',
  token: 'proef',
  nieuwsbrief: false,
}

let calls
let logLines
let origineel
let sqls

// Een D1-achtige binding op echte SQLite. `fout`: 'prepare' of 'run' laat de database kapot gaan.
function makeD1({ fout = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      sqls.push(sql)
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

function makeEnvironment({ d1 = makeD1() } = {}) {
  const limiter = {
    async limit() {
      return { success: true }
    },
  }
  return {
    CONTACT_AAN: 'aan',
    RESEND_API_KEY: 'proef-sleutel',
    TURNSTILE_SECRET: 'proef-geheim',
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIJST_ID: '4',
    LIMIET_IP: limiter,
    LIMIET_ADRES: limiter,
    LIMIET_ALGEMEEN: limiter,
    LIMIET_CONTACT_IP: limiter,
    LIMIET_CONTACT_ADRES: limiter,
    LIMIET_CONTACT_ALGEMEEN: limiter,
    BLADMUZIEK: {
      get: async (key) =>
        key === 'bladmuziek/hart-van-glas.pdf'
          ? { size: PDF.length, arrayBuffer: async () => PDF.buffer }
          : null,
    },
    ...(d1 ? { BERICHTEN: d1 } : {}),
  }
}

// Nagebootste fetch: Turnstile (met de actie van het eindpunt) en Resend (een uitkomst per mail; 'netwerk' gooit)
function makeFetch({ action, resend = [200, 200], turnstile, brevo = [201] } = {}) {
  let nummer = 0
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
    const off = resend[nummer++] ?? 200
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
const bladmuziek = (body = BLADMUZIEK, env = makeEnvironment(), options = {}, extra = {}) =>
  handle(request('/api/bladmuziek', body), env, {
    list: LIST,
    fetch: makeFetch({ action: 'bladmuziek', ...options }),
    ...extra,
  })
const resend = () => calls.filter((g) => g.url.includes('resend'))
const brevoCalls = () => calls.filter((g) => g.url.includes('brevo'))
const json = async (res) => res.json()

beforeEach(() => {
  calls = []
  logLines = []
  sqls = []
  origineel = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, origineel))

describe('opslaan bij gelukt versturen', () => {
  test('contact: het bericht staat in de database, beide mails zijn verzonden', async () => {
    const env = makeEnvironment()
    const now = new Date('2026-07-01T21:30:00Z') // 23:30 zomertijd: de dag is nog 1 juli in Amsterdam
    const res = await contact(
      { ...CONTACT, onderwerp: 'boeking', plaats: 'Verzonnen-stad', budget: 'nog niet bekend' },
      env,
      {},
      { now: () => now },
    )
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, bevestigingVerstuurd: true })
    const [r, ...rest] = rows(env.BERICHTEN)
    assert.equal(rest.length, 0)
    assert.match(r.id, /^[0-9a-f-]{36}$/)
    assert.deepEqual(
      {
        soort: r.soort,
        onderwerp: r.onderwerp,
        naam: r.naam,
        email: r.email,
        bericht: r.bericht,
        dag: r.dag,
      },
      {
        soort: 'contact',
        onderwerp: 'boeking',
        naam: 'Proefpersoon Verzonnen',
        email: 'test@example.org',
        bericht: CONTACT.bericht,
        dag: '2026-07-01',
      },
    )
    assert.equal(r.aangemaakt, now.toISOString())
    assert.deepEqual(JSON.parse(r.extra), { plaats: 'Verzonnen-stad', budget: 'nog niet bekend' })
    assert.deepEqual([r.status_hoofd, r.status_tweede, r.pogingen], ['verzonden', 'verzonden', 2])
    assert.equal(r.geanonimiseerd_op, null)
  })

  test('contact zonder boekingsvelden: extra is leeg', async () => {
    const env = makeEnvironment()
    await contact(CONTACT, env)
    assert.equal(rows(env.BERICHTEN)[0].extra, null)
  })

  test('bladmuziek: soort, nummer en nieuwsbriefvlag; geen bericht; zonder nieuwsbrief geen tweede mail', async () => {
    const env = makeEnvironment()
    const res = await bladmuziek(BLADMUZIEK, env)
    assert.equal(res.status, 200)
    const [r] = rows(env.BERICHTEN)
    assert.deepEqual(
      { soort: r.soort, onderwerp: r.onderwerp, naam: r.naam, email: r.email, bericht: r.bericht },
      {
        soort: 'bladmuziek',
        onderwerp: 'hart-van-glas',
        naam: 'Proefpersoon Verzonnen',
        email: 'test@example.org',
        bericht: null,
      },
    )
    assert.deepEqual(JSON.parse(r.extra), { nieuwsbrief: false })
    assert.deepEqual([r.status_hoofd, r.status_tweede, r.pogingen], ['verzonden', 'nvt', 1])
    assert.equal(resend().length, 1)
  })

  test('bladmuziek met nieuwsbrief: de aanmelding bij Brevo heeft zijn eigen status (tweede)', async () => {
    const env = makeEnvironment()
    const res = await bladmuziek({ ...BLADMUZIEK, nieuwsbrief: true }, env)
    assert.deepEqual(await json(res), { ok: true, nieuwsbriefAangemeld: true })
    const [r] = rows(env.BERICHTEN)
    assert.deepEqual(JSON.parse(r.extra), { nieuwsbrief: true })
    assert.deepEqual([r.status_hoofd, r.status_tweede, r.pogingen], ['verzonden', 'verzonden', 2])
    // één mail (de pdf), één aanroep naar Brevo, geen mail aan Mariëlle
    assert.equal(resend().length, 1)
    assert.equal(brevoCalls().length, 1)
    // Brevo mislukt tijdelijk: de bezoeker heeft de pdf, de tweede status blijft op wacht (voor een nieuwe poging)
    for (const brevo of [[500], [401], ['netwerk']]) {
      const env2 = makeEnvironment()
      const res2 = await bladmuziek({ ...BLADMUZIEK, nieuwsbrief: true }, env2, { brevo })
      assert.deepEqual(await json(res2), { ok: true, nieuwsbriefAangemeld: false })
      const [r2] = rows(env2.BERICHTEN)
      assert.deepEqual([r2.status_hoofd, r2.status_tweede], ['verzonden', 'wacht'], String(brevo))
      assert.equal(r2.email, 'test@example.org')
    }
    // De naam van de aanvraag gaat mee naar Brevo (de hele naam in FIRSTNAME), en de rij houdt hem 30 dagen
    const env4 = makeEnvironment()
    await bladmuziek({ ...BLADMUZIEK, nieuwsbrief: true }, env4)
    const b = brevoCalls().pop()
    assert.equal(JSON.parse(b.init.body).attributes.FIRSTNAME, 'Proefpersoon Verzonnen')
    assert.equal(rows(env4.BERICHTEN)[0].naam, 'Proefpersoon Verzonnen')
    // Brevo keurt het adres voorgoed af (een andere 400): mislukt, geen nieuwe poging
    const env3 = makeEnvironment()
    await bladmuziek({ ...BLADMUZIEK, nieuwsbrief: true }, env3, { brevo: [400, 400] })
    assert.equal(rows(env3.BERICHTEN)[0].status_tweede, 'mislukt')
  })

  test('elke mail krijgt een Idempotency-Key met het id van het bericht', async () => {
    const env = makeEnvironment()
    await contact(CONTACT, env)
    const [r] = rows(env.BERICHTEN)
    const keys = resend().map((g) => g.init.headers['idempotency-key'])
    assert.deepEqual(keys, [`${r.id}-hoofd`, `${r.id}-tweede`])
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
    for (const call of [contact, bladmuziek]) {
      calls = []
      const res = await call(call === contact ? CONTACT : BLADMUZIEK, makeEnvironment({ d1: null }))
      assert.equal(res.status, 200)
      assert.ok(resend().length >= 1)
      for (const g of resend()) assert.equal(g.init.headers['idempotency-key'], undefined)
    }
  })

  test('de database geeft een fout (bij voorbereiden of uitvoeren): 200 en de mails zijn verzonden, niets gelogd', async () => {
    for (const fout of ['prepare', 'run']) {
      for (const call of [contact, bladmuziek]) {
        calls = []
        const env = makeEnvironment({ d1: makeD1({ fout }) })
        const res = await call(call === contact ? CONTACT : BLADMUZIEK, env)
        assert.equal(res.status, 200, `${fout} ${call.name}`)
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
    const env = makeEnvironment({ d1: makeD1({ fout: 'run' }) })
    assert.equal((await contact(CONTACT, env, { resend: [500] })).status, 502)
    assert.equal((await contact(CONTACT, env, { resend: [429] })).status, 503)
    assert.equal((await bladmuziek(BLADMUZIEK, env, { resend: [500] })).status, 502)
    assert.equal((await bladmuziek(BLADMUZIEK, env, { resend: [429] })).status, 503)
  })
})

describe('de mail mislukt', () => {
  test('tijdelijk (500, 429, geen verbinding) met opgeslagen bericht: 200 met later, status blijft wacht', async () => {
    for (const off of [500, 503, 429, 'netwerk']) {
      for (const [call, body, extra] of [
        [contact, CONTACT, { bevestigingVerstuurd: false }],
        [bladmuziek, BLADMUZIEK, { nieuwsbriefAangemeld: false }],
      ]) {
        const env = makeEnvironment()
        const res = await call(body, env, { resend: [off] })
        assert.equal(res.status, 200, `${off} ${call.name}`)
        assert.deepEqual(await json(res), { ok: true, later: true, ...extra })
        const [r] = rows(env.BERICHTEN)
        assert.equal(r.status_hoofd, 'wacht', `${off} ${call.name}`)
        assert.equal(r.pogingen, 1)
        assert.ok(r.laatste_poging)
        // het adres en het bericht staan er nog (voor de nieuwe poging)
        assert.equal(r.email, 'test@example.org')
      }
    }
  })

  test('de bevestiging mislukt tijdelijk: het bericht is aangekomen, die status blijft wacht', async () => {
    const env = makeEnvironment()
    const res = await contact(CONTACT, env, { resend: [200, 500] })
    assert.deepEqual(await json(res), { ok: true, bevestigingVerstuurd: false })
    const [r] = rows(env.BERICHTEN)
    assert.deepEqual([r.status_hoofd, r.status_tweede], ['verzonden', 'wacht'])
  })

  test('permanent (een andere 4xx): status mislukt en 502', async () => {
    const env = makeEnvironment()
    const res = await bladmuziek(BLADMUZIEK, env, { resend: [422] })
    assert.equal(res.status, 502)
    assert.deepEqual(await json(res), { fout: 'verzenden_mislukt' })
    assert.equal(rows(env.BERICHTEN)[0].status_hoofd, 'mislukt')
    const env2 = makeEnvironment()
    assert.equal((await contact(CONTACT, env2, { resend: [400] })).status, 502)
    assert.equal(rows(env2.BERICHTEN)[0].status_hoofd, 'mislukt')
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
      ['contact limiet', (e) => contact(CONTACT, { ...e, LIMIET_CONTACT_ADRES: rateLimit })],
      ['contact uit', (e) => contact(CONTACT, { ...e, CONTACT_AAN: undefined })],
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
      ['bladmuziek ongeldig', (e) => bladmuziek({ ...BLADMUZIEK, nummer: 'bestaat-niet' }, e)],
      ['bladmuziek honeypot', (e) => bladmuziek({ ...BLADMUZIEK, website: 'x' }, e)],
      ['bladmuziek Turnstile', (e) => bladmuziek(BLADMUZIEK, e, { turnstile: { success: false } })],
      ['bladmuziek limiet', (e) => bladmuziek(BLADMUZIEK, { ...e, LIMIET_ADRES: rateLimit })],
      [
        'bladmuziek geen pdf',
        (e) => bladmuziek(BLADMUZIEK, { ...e, BLADMUZIEK: { get: async () => null } }),
      ],
    ]
    for (const [naam, call] of cases) {
      const env = makeEnvironment()
      await call(env)
      assert.equal(rows(env.BERICHTEN).length, 0, naam)
    }
  })
})

describe('privacy', () => {
  test('alle opdrachten aan de database zijn vast: niets van de bezoeker staat in de SQL, alleen in de parameters', async () => {
    const env = makeEnvironment()
    await contact(
      { ...CONTACT, naam: "Robert'); DROP TABLE berichten;--", bericht: 'geheim-bericht-xyz' },
      env,
    )
    await bladmuziek(BLADMUZIEK, env)
    assert.equal(sqls.length, 5)
    for (const sql of sqls) {
      assert.ok(!/Robert|DROP|geheim-bericht|test@example|Proefpersoon/.test(sql), sql)
      assert.match(sql, /^\s*(INSERT INTO berichten|UPDATE berichten)/)
    }
    // de tabel bestaat nog, met beide rijen
    assert.equal(rows(env.BERICHTEN).length, 2)
    assert.equal(rows(env.BERICHTEN)[0].naam, "Robert'); DROP TABLE berichten;--")
  })

  test('geen naam, adres of bericht in de antwoorden of de logs; niets bewaard of gelogd bij een fout', async () => {
    const responses = []
    for (const [call, body] of [
      [contact, CONTACT],
      [bladmuziek, BLADMUZIEK],
    ]) {
      for (const options of [{}, { resend: [500] }, { resend: [422] }, { resend: ['netwerk'] }]) {
        responses.push(await (await call(body, makeEnvironment(), options)).text())
      }
    }
    for (const tekst of [...responses, ...logLines]) {
      assert.ok(
        !['Proefpersoon', 'test@example.org', 'verzonnen vraag'].some((x) => tekst.includes(x)),
        tekst,
      )
    }
    assert.deepEqual(logLines, [])
  })

  test('het schema heeft precies de afgesproken kolommen', () => {
    const d1 = makeD1()
    assert.deepEqual(
      d1.db
        .prepare('PRAGMA table_info(berichten)')
        .all()
        .map((k) => k.name),
      [
        'id',
        'soort',
        'aangemaakt',
        'dag',
        'onderwerp',
        'naam',
        'email',
        'bericht',
        'extra',
        'status_hoofd',
        'status_tweede',
        'pogingen',
        'laatste_poging',
        'geanonimiseerd_op',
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
        binding: 'BERICHTEN',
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
