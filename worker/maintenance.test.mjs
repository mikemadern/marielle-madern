// Tests van het onderhoud (worker/maintenance.mjs): opnieuw versturen en anonimiseren. De database is echte SQLite
// (node:sqlite, zoals D1); Resend en de bucket zijn nagebootst. Alle namen en adressen zijn verzonnen.
// Draaien: pnpm test:worker
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { maintenance } from './maintenance.mjs'
import { SCHEMA } from './storage.mjs'

const LIST = { 'hart-van-glas': { title: 'Hart van glas' } }
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10])
const NOW = new Date('2026-12-01T12:00:00Z')
const hourAgo = (u) => new Date(NOW.getTime() - u * 3_600_000).toISOString()

let calls
let logLines
let original
let sqls

function makeD1({ failOn = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      sqls.push(sql)
      if (failOn && sql.includes(failOn)) throw new Error('database kapot')
      const command = db.prepare(sql)
      return {
        bind: (...args) => ({
          run: async () => {
            const r = command.run(...args)
            return { meta: { changes: Number(r.changes) } }
          },
          all: async () => ({ results: command.all(...args).map((x) => ({ ...x })) }),
        }),
      }
    },
  }
}

// Zet een rij in de tabel
function set(d1, r) {
  const row = {
    id: crypto.randomUUID(),
    kind: 'contact',
    created_at: hourAgo(1),
    day: '2026-12-01',
    subject: 'question',
    name: 'Proefpersoon Verzonnen',
    email: 'test@example.org',
    message: 'Een verzonnen vraag.',
    extra: null,
    status_primary: 'pending',
    status_secondary: 'pending',
    attempts: 1,
    last_attempt_at: hourAgo(1),
    anonymized_at: null,
    ...r,
  }
  d1.db
    .prepare(
      `INSERT INTO messages (id, kind, created_at, day, subject, name, email, message, extra, status_primary, status_secondary, attempts, last_attempt_at, anonymized_at)
       VALUES (:id, :kind, :created_at, :day, :subject, :name, :email, :message, :extra, :status_primary, :status_secondary, :attempts, :last_attempt_at, :anonymized_at)`,
    )
    .run(row)
  return row.id
}
const row = (d1, id) => ({ ...d1.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) })

function makeEnv({ d1 = makeD1(), pdf = true } = {}) {
  return {
    RESEND_API_KEY: 'proef-sleutel',
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIST_ID: '4',
    SHEET_MUSIC: {
      get: async (key) =>
        pdf && key === 'sheet-music/hart-van-glas.pdf'
          ? { size: PDF.length, arrayBuffer: async () => PDF.buffer }
          : null,
    },
    ...(d1 ? { MESSAGES: d1 } : {}),
  }
}

// Nagebootste fetch voor Resend (een uitkomst per mail) en Brevo (een uitkomst per aanroep)
function makeFetch(resend = [], brevo = []) {
  let n = 0
  let b = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('brevo')) {
      const resultB = brevo[b++] ?? 201
      if (resultB === 'netwerk') throw new Error('geen verbinding')
      return new Response(JSON.stringify(resultB === 400 ? { code: 'duplicate_parameter' } : {}), {
        status: resultB,
      })
    }
    const off = resend[n++] ?? 200
    if (off === 'netwerk') throw new Error('geen verbinding')
    return new Response('{}', { status: off })
  }
}
const run = (env, resend = [], now = NOW, brevo = []) =>
  maintenance(env, { list: LIST, fetch: makeFetch(resend, brevo) }, now)
const mails = () =>
  calls
    .filter((g) => g.url.includes('resend'))
    .map((g) => ({
      ...JSON.parse(g.init.body),
      key: g.init.headers['idempotency-key'],
    }))
const signups = () =>
  calls
    .filter((g) => g.url.includes('brevo'))
    .map((g) => ({ methode: g.init.method, url: g.url, body: JSON.parse(g.init.body) }))

beforeEach(() => {
  calls = []
  logLines = []
  sqls = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('opnieuw versturen', () => {
  test('contact: de mail aan Mariëlle en daarna de bevestiging, met de Idempotency-Key van het bericht', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {
      extra: JSON.stringify({ place: 'Verzonnen-stad' }),
      subject: 'booking',
    })
    const result = await run(env)
    assert.deepEqual(result, { expired: 0, repeated: 1, deleted: 0, anonymized: 0 })
    const m = mails()
    assert.equal(m.length, 2)
    assert.deepEqual(m[0].to, ['hallo@mariellemadern.nl'])
    assert.equal(m[0].reply_to, 'test@example.org')
    assert.equal(m[0].subject, 'Contactformulier: Boeking (Proefpersoon Verzonnen)')
    assert.match(m[0].text, /Plaats: Verzonnen-stad/)
    assert.equal(m[0].key, `${id}-primary`)
    assert.deepEqual(m[1].to, ['test@example.org'])
    assert.equal(m[1].key, `${id}-secondary`)
    const r = row(env.MESSAGES, id)
    assert.deepEqual([r.status_primary, r.status_secondary, r.attempts], ['sent', 'sent', 3])
  })

  test('alleen de tweede mail nog open: de hoofdmail wordt niet opnieuw verstuurd (geen dubbele mail)', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, { status_primary: 'sent', status_secondary: 'pending' })
    await run(env)
    const m = mails()
    assert.equal(m.length, 1)
    assert.deepEqual(m[0].to, ['test@example.org'])
    assert.equal(row(env.MESSAGES, id).status_secondary, 'sent')
    // een bericht dat klaar is wordt niet aangeraakt
    calls = []
    set(env.MESSAGES, { status_primary: 'sent', status_secondary: 'sent' })
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('sheet-music: de pdf wordt opnieuw uit de bucket gelezen, de mail gaat naar de bezoeker, de aanmelding bij Brevo daarna', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      day: '2026-11-30',
      extra: JSON.stringify({ newsletter: true }),
    })
    await run(env)
    const m = mails()
    assert.equal(m.length, 1)
    assert.deepEqual(m[0].to, ['test@example.org'])
    assert.equal(m[0].subject, 'De bladmuziek van Hart van glas')
    assert.equal(m[0].attachments[0].filename, 'bladmuziek-hart-van-glas.pdf')
    assert.equal(Buffer.from(m[0].attachments[0].content, 'base64').toString(), '%PDF-1.4\n')
    assert.equal(m[0].key, `${id}-primary`)
    // geen mail aan Mariëlle meer; wel één aanmelding bij Brevo, met de dag van de eerste aanvraag
    assert.ok(m.every((x) => !x.to.includes('hallo@mariellemadern.nl')))
    const b = signups()
    assert.equal(b.length, 1)
    assert.deepEqual(b[0].body, {
      email: 'test@example.org',
      listIds: [4],
      attributes: {
        FIRSTNAME: 'Proefpersoon Verzonnen',
        SOURCE: 'sheet-music:hart-van-glas',
        SUBSCRIBED_AT: '2026-11-30',
      },
    })
    assert.deepEqual(
      [row(env.MESSAGES, id).status_primary, row(env.MESSAGES, id).status_secondary],
      ['sent', 'sent'],
    )
  })

  test('alleen de aanmelding bij Brevo is nog open: de pdf wordt niet opnieuw verstuurd (geen dubbele mail)', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      extra: '{"newsletter":true}',
      status_primary: 'sent',
      status_secondary: 'pending',
    })
    await run(env)
    assert.equal(mails().length, 0)
    assert.equal(signups().length, 1)
    assert.equal(row(env.MESSAGES, id).status_secondary, 'sent')
  })

  test('Brevo mislukt tijdelijk (500, 401, 429, geen verbinding): wacht blijft staan en de volgende keer wordt het opnieuw geprobeerd', async () => {
    for (const off of [500, 401, 429, 'netwerk']) {
      const env = makeEnv()
      const id = set(env.MESSAGES, {
        kind: 'sheet_music',
        subject: 'hart-van-glas',
        message: null,
        extra: '{"newsletter":true}',
        status_primary: 'sent',
        status_secondary: 'pending',
      })
      calls = []
      await run(env, [], NOW, [off])
      assert.equal(row(env.MESSAGES, id).status_secondary, 'pending', String(off))
      assert.equal(row(env.MESSAGES, id).attempts, 2)
      // de volgende keer lukt het
      calls = []
      await run(env, [], new Date(NOW.getTime() + 300_000), [201])
      assert.equal(row(env.MESSAGES, id).status_secondary, 'sent', String(off))
      assert.equal(signups().length, 1)
    }
  })

  test('Brevo keurt het adres voorgoed af: mislukt, en niet opnieuw proberen', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      extra: '{"newsletter":true}',
      status_primary: 'sent',
      status_secondary: 'pending',
    })
    await run(env, [], NOW, [404])
    assert.equal(row(env.MESSAGES, id).status_secondary, 'failed')
    calls = []
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('Brevo blijft 24 uur weg: daarna mislukt, en er wordt niet meer geprobeerd', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      created_at: hourAgo(25),
      extra: '{"newsletter":true}',
      status_primary: 'sent',
      status_secondary: 'pending',
    })
    const result = await run(env)
    assert.equal(result.expired, 1)
    assert.equal(calls.length, 0)
    assert.equal(row(env.MESSAGES, id).status_secondary, 'failed')
  })

  test('de nieuwsbrief is niet ingesteld (geen sleutel of lijstnummer): geen aanroep, de aanmelding wacht', async () => {
    for (const away of ['BREVO_API_KEY', 'BREVO_LIST_ID']) {
      const env = makeEnv()
      delete env[away]
      const id = set(env.MESSAGES, {
        kind: 'sheet_music',
        subject: 'hart-van-glas',
        message: null,
        extra: '{"newsletter":true}',
        status_primary: 'sent',
        status_secondary: 'pending',
      })
      calls = []
      await run(env)
      assert.equal(calls.length, 0)
      assert.equal(row(env.MESSAGES, id).status_secondary, 'pending')
    }
  })

  test('de pdf is weg of het nummer staat niet meer in de lijst: mislukt, geen mail', async () => {
    const env = makeEnv({ pdf: false })
    const id = set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      extra: '{"newsletter":true}',
    })
    await run(env)
    assert.equal(calls.length, 0)
    assert.deepEqual(
      [row(env.MESSAGES, id).status_primary, row(env.MESSAGES, id).status_secondary],
      ['failed', 'failed'],
    )
    const env2 = makeEnv()
    const id2 = set(env2.MESSAGES, {
      kind: 'sheet_music',
      subject: 'bestaat-niet',
      message: null,
      extra: '{}',
    })
    await run(env2)
    assert.equal(row(env2.MESSAGES, id2).status_primary, 'failed')
  })

  test('de mail mislukt weer tijdelijk: het blijft op wacht staan en de volgende keer wordt het opnieuw geprobeerd', async () => {
    for (const off of [500, 429, 'netwerk']) {
      const env = makeEnv()
      const id = set(env.MESSAGES, {})
      calls = []
      await run(env, [off])
      assert.equal(calls.length, 1, String(off))
      assert.equal(row(env.MESSAGES, id).status_primary, 'pending', String(off))
      assert.equal(row(env.MESSAGES, id).status_secondary, 'pending')
      assert.equal(row(env.MESSAGES, id).attempts, 2)
      // de volgende keer lukt het
      calls = []
      await run(env, [200, 200])
      assert.deepEqual(
        [row(env.MESSAGES, id).status_primary, row(env.MESSAGES, id).status_secondary],
        ['sent', 'sent'],
      )
    }
  })

  test('de mail mislukt voorgoed (een andere 4xx): mislukt, en de bevestiging wordt niet meer verstuurd', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {})
    await run(env, [422])
    assert.equal(calls.length, 1)
    assert.deepEqual(
      [row(env.MESSAGES, id).status_primary, row(env.MESSAGES, id).status_secondary],
      ['failed', 'failed'],
    )
  })

  test('hooguit 20 berichten per keer, de oudste eerst', async () => {
    const env = makeEnv()
    const ids = []
    for (let i = 0; i < 25; i++)
      ids.push(set(env.MESSAGES, { created_at: hourAgo(20 - i * 0.5), status_secondary: 'sent' }))
    const result = await run(env)
    assert.equal(result.repeated, 20)
    assert.equal(calls.length, 20)
    const sent = ids.filter((id) => row(env.MESSAGES, id).status_primary === 'sent')
    assert.deepEqual(sent, ids.slice(0, 20))
  })

  test('een fout bij één bericht houdt de andere niet tegen', async () => {
    const env = makeEnv()
    const broken = set(env.MESSAGES, { created_at: hourAgo(5), extra: '{kapot-json' })
    const good = set(env.MESSAGES, { created_at: hourAgo(4) })
    const result = await run(env)
    assert.equal(result.repeated, 1)
    assert.equal(row(env.MESSAGES, broken).status_primary, 'pending')
    assert.equal(row(env.MESSAGES, good).status_primary, 'sent')
  })
})

describe('na 24 uur: mislukt', () => {
  test('wat na 24 uur nog op wacht staat wordt mislukt en niet meer geprobeerd; wat klaar is blijft', async () => {
    const env = makeEnv()
    const old = set(env.MESSAGES, { created_at: hourAgo(25) })
    const oldHalf = set(env.MESSAGES, {
      created_at: hourAgo(26),
      status_primary: 'sent',
      status_secondary: 'pending',
    })
    const done = set(env.MESSAGES, {
      created_at: hourAgo(30),
      status_primary: 'sent',
      status_secondary: 'sent',
    })
    const result = await run(env)
    assert.equal(result.expired, 2)
    assert.equal(calls.length, 0)
    assert.deepEqual(
      [row(env.MESSAGES, old).status_primary, row(env.MESSAGES, old).status_secondary],
      ['failed', 'failed'],
    )
    assert.deepEqual(
      [row(env.MESSAGES, oldHalf).status_primary, row(env.MESSAGES, oldHalf).status_secondary],
      ['sent', 'failed'],
    )
    assert.deepEqual(
      [row(env.MESSAGES, done).status_primary, row(env.MESSAGES, done).status_secondary],
      ['sent', 'sent'],
    )
  })
})

describe('anonimiseren na 30 dagen', () => {
  test('naam, adres, bericht en extra verdwijnen; dag, soort, onderwerp en statussen blijven', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {
      day: '2026-10-25',
      created_at: '2026-10-25T09:30:00.000Z',
      subject: 'booking',
      extra: '{"place":"Verzonnen-stad"}',
      status_primary: 'sent',
      status_secondary: 'sent',
    })
    const result = await run(env)
    assert.equal(result.anonymized, 1)
    const r = row(env.MESSAGES, id)
    assert.deepEqual(r, {
      id,
      kind: 'contact',
      created_at: '2026-10-25',
      day: '2026-10-25',
      subject: 'booking',
      name: null,
      email: null,
      message: null,
      extra: null,
      status_primary: 'sent',
      status_secondary: 'sent',
      attempts: null,
      last_attempt_at: null,
      anonymized_at: '2026-12-01',
    })
    // een tweede keer verandert er niets meer
    assert.equal((await run(env)).anonymized, 0)
  })

  test('de grens ligt op 30 dagen (dag in Europe/Amsterdam): jonger blijft leesbaar', async () => {
    const env = makeEnv()
    const young = set(env.MESSAGES, {
      day: '2026-11-02',
      status_primary: 'sent',
      status_secondary: 'sent',
    }) // 29 dagen
    const limit = set(env.MESSAGES, {
      day: '2026-11-01',
      status_primary: 'sent',
      status_secondary: 'sent',
    }) // 30 dagen
    const old = set(env.MESSAGES, {
      day: '2026-10-31',
      status_primary: 'sent',
      status_secondary: 'sent',
    }) // 31 dagen
    await run(env)
    assert.equal(row(env.MESSAGES, young).name, 'Proefpersoon Verzonnen')
    assert.equal(row(env.MESSAGES, limit).name, 'Proefpersoon Verzonnen')
    assert.equal(row(env.MESSAGES, old).name, null)
  })

  test('ook mislukte berichten worden geanonimiseerd; berichten die nog op wacht staan niet', async () => {
    const env = makeEnv()
    const failed = set(env.MESSAGES, {
      day: '2026-10-01',
      status_primary: 'failed',
      status_secondary: 'failed',
    })
    // een oud bericht dat op wacht staat wordt eerst mislukt (na 24 uur), dan geanonimiseerd, in dezelfde keer
    const expired = set(env.MESSAGES, {
      day: '2026-10-01',
      created_at: '2026-10-01T10:00:00.000Z',
    })
    await run(env)
    assert.equal(row(env.MESSAGES, failed).email, null)
    assert.equal(row(env.MESSAGES, expired).email, null)
    assert.equal(row(env.MESSAGES, expired).status_primary, 'failed')
    assert.equal(calls.length, 0)
  })

  test('de statistiek blijft: de aantallen per onderwerp en maand na het anonimiseren', async () => {
    const env = makeEnv()
    for (const [day, subject] of [
      ['2026-10-01', 'spiegel'],
      ['2026-10-02', 'spiegel'],
      ['2026-10-03', 'in-het-licht'],
    ])
      set(env.MESSAGES, {
        kind: 'sheet_music',
        day,
        subject,
        message: null,
        status_primary: 'sent',
        status_secondary: 'not_applicable',
      })
    await run(env)
    const count = env.MESSAGES.db
      .prepare(
        "SELECT subject, count(*) AS n FROM messages WHERE kind = 'sheet_music' GROUP BY subject ORDER BY subject",
      )
      .all()
      .map((r) => ({ ...r }))
    assert.deepEqual(count, [
      { subject: 'in-het-licht', n: 1 },
      { subject: 'spiegel', n: 2 },
    ])
    assert.equal(
      env.MESSAGES.db.prepare('SELECT count(*) AS n FROM messages WHERE email IS NOT NULL').get().n,
      0,
    )
  })
})

describe('de alinea over de nieuwsbrief in de herhaalde mail met de bladmuziek', () => {
  const PARAGRAPH =
    'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.'
  const sheetMusicRow = (env, extra) =>
    set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      extra,
      status_primary: 'pending',
      status_secondary: extra.includes('true') ? 'pending' : 'not_applicable',
    })

  test('met het vakje: de herhaalde mail bevat de alinea (platte tekst en HTML) vóór "Liefs,"', async () => {
    const env = makeEnv()
    sheetMusicRow(env, '{"newsletter":true}')
    await run(env)
    const [mail] = mails()
    assert.ok(mail.text.includes(PARAGRAPH) && mail.html.includes(`<p>${PARAGRAPH}</p>`))
    assert.ok(mail.text.indexOf(PARAGRAPH) < mail.text.indexOf('Liefs,'))
  })
  test('zonder het vakje: de herhaalde mail heeft de alinea niet', async () => {
    const env = makeEnv()
    sheetMusicRow(env, '{"newsletter":false}')
    await run(env)
    const [mail] = mails()
    assert.ok(!mail.text.includes('newsletter') && !mail.html.includes('newsletter'))
  })
})

describe('de naam bij het vakje bij de bladmuziek (opnieuw proberen)', () => {
  const rowWithCheckbox = (env, r = {}) =>
    set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      extra: '{"newsletter":true}',
      status_primary: 'sent',
      status_secondary: 'pending',
      ...r,
    })
  const attributes = () => signups()[0].body.attributes

  test('de hele naam uit de rij gaat in FIRSTNAME, LASTNAME blijft leeg', async () => {
    const env = makeEnv()
    rowWithCheckbox(env, { name: "Marie-Louise D'Hondt" })
    await run(env)
    assert.equal(attributes().FIRSTNAME, "Marie-Louise D'Hondt")
    assert.ok(!('LASTNAME' in attributes()))
  })
  test('een naam tot 80 tekens mag, een langere of ongewone naam wordt weggelaten en de aanmelding gaat door', async () => {
    for (const [name, along] of [
      ['a'.repeat(80), true],
      ['a'.repeat(81), false],
      ['http://kwaad.example', false],
      ['Anna 2', false],
      [null, false],
    ]) {
      const env = makeEnv()
      const id = rowWithCheckbox(env, { name })
      calls = []
      await run(env)
      assert.equal('FIRSTNAME' in attributes(), along, String(name))
      assert.equal(row(env.MESSAGES, id).status_secondary, 'sent', String(name))
    }
  })
  test('de naam blijft in de rij zolang de aanvraag (30 dagen), ook na een gelukte aanmelding: alleen het losse formulier wist meteen', async () => {
    const env = makeEnv()
    const id = rowWithCheckbox(env, { name: 'Anna Jansen' })
    await run(env)
    const r = row(env.MESSAGES, id)
    assert.equal(r.name, 'Anna Jansen')
    assert.equal(r.email, 'test@example.org')
  })
})

describe('aanmeldingen voor de nieuwsbrief via het losse formulier', () => {
  const newsletter = (env, r = {}) =>
    set(env.MESSAGES, {
      kind: 'newsletter',
      subject: 'form',
      name: 'Anna',
      message: null,
      extra: JSON.stringify({ lastName: 'Jansen' }),
      status_primary: 'pending',
      status_secondary: 'not_applicable',
      day: '2026-11-30',
      ...r,
    })
  const empty = (d1, id) => {
    const x = row(d1, id)
    return [x.name, x.email, x.message, x.extra]
  }

  test('opnieuw proberen: één aanroep naar Brevo met adres, voornaam (naam) en achternaam (extra) en de dag van de eerste keer; daarna gewist', async () => {
    const env = makeEnv()
    const id = newsletter(env)
    await run(env)
    assert.equal(mails().length, 0)
    const b = signups()
    assert.equal(b.length, 1)
    assert.deepEqual(b[0].body, {
      email: 'test@example.org',
      listIds: [4],
      attributes: {
        FIRSTNAME: 'Anna',
        LASTNAME: 'Jansen',
        SOURCE: 'form',
        SUBSCRIBED_AT: '2026-11-30',
      },
    })
    const r = row(env.MESSAGES, id)
    assert.equal(r.status_primary, 'sent')
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
  })

  test('alleen het adres: geen namen in de aanroep', async () => {
    const env = makeEnv()
    newsletter(env, { name: null, extra: null })
    await run(env)
    assert.deepEqual(signups()[0].body.attributes, {
      SOURCE: 'form',
      SUBSCRIBED_AT: '2026-11-30',
    })
  })

  test('Brevo weer tijdelijk weg: de rij wacht met adres en namen; de volgende keer lukt het en dan zijn ze gewist', async () => {
    for (const off of [500, 401, 429, 'netwerk']) {
      const env = makeEnv()
      const id = newsletter(env)
      calls = []
      await run(env, [], NOW, [off])
      let r = row(env.MESSAGES, id)
      assert.equal(r.status_primary, 'pending', String(off))
      assert.equal(r.email, 'test@example.org')
      assert.equal(r.name, 'Anna')
      assert.equal(r.attempts, 2)
      calls = []
      await run(env, [], new Date(NOW.getTime() + 300_000), [201])
      r = row(env.MESSAGES, id)
      assert.equal(r.status_primary, 'sent', String(off))
      assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
    }
  })

  test('Brevo keurt het adres voorgoed af: mislukt, meteen gewist, niet opnieuw proberen', async () => {
    const env = makeEnv()
    const id = newsletter(env)
    await run(env, [], NOW, [404])
    assert.equal(row(env.MESSAGES, id).status_primary, 'failed')
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
    calls = []
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('na 24 uur: mislukt en in dezelfde run gewist, zonder nog een aanroep', async () => {
    const env = makeEnv()
    const id = newsletter(env, { created_at: hourAgo(25) })
    const result = await run(env)
    assert.equal(result.expired, 1)
    assert.equal(result.deleted, 1)
    assert.equal(calls.length, 0)
    assert.equal(row(env.MESSAGES, id).status_primary, 'failed')
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
  })

  test('vangnet: een klaar bericht waar het wissen niet lukte, wordt door de Cron alsnog gewist', async () => {
    const env = makeEnv()
    const id = newsletter(env, { status_primary: 'sent' })
    const result = await run(env)
    assert.equal(result.deleted, 1)
    assert.equal(calls.length, 0)
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
    // en een volgende keer is er niets meer te doen
    assert.equal((await run(env)).deleted, 0)
  })

  test('het wissen raakt alleen nieuwsbrief-rijen die klaar zijn: een bladmuziekaanvraag en een rij die wacht blijven', async () => {
    const env = makeEnv()
    const sheet = set(env.MESSAGES, {
      kind: 'sheet_music',
      subject: 'hart-van-glas',
      message: null,
      extra: '{"newsletter":true}',
      status_primary: 'sent',
      status_secondary: 'sent',
    })
    const contact = set(env.MESSAGES, { status_primary: 'sent', status_secondary: 'sent' })
    const pending = newsletter(env)
    await run(env, [], NOW, [500])
    assert.equal(row(env.MESSAGES, sheet).email, 'test@example.org')
    assert.equal(row(env.MESSAGES, contact).email, 'test@example.org')
    assert.equal(row(env.MESSAGES, pending).email, 'test@example.org')
  })

  test('de contact- en bladmuziekstappen werken nog (geen invloed op andere soorten)', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {})
    await run(env)
    assert.equal(mails().length, 2)
    assert.equal(row(env.MESSAGES, id).status_secondary, 'sent')
    assert.equal(signups().length, 0)
  })

  test('niet ingesteld (geen sleutel of lijstnummer): geen aanroep, de rij wacht met zijn gegevens', async () => {
    for (const away of ['BREVO_API_KEY', 'BREVO_LIST_ID']) {
      const env = makeEnv()
      delete env[away]
      const id = newsletter(env)
      calls = []
      await run(env)
      assert.equal(calls.length, 0)
      assert.equal(row(env.MESSAGES, id).status_primary, 'pending')
      assert.equal(row(env.MESSAGES, id).email, 'test@example.org')
    }
  })

  test('na 30 dagen is er van een klaar bericht alleen dag, soort, bron en status over', async () => {
    const env = makeEnv()
    const id = newsletter(env, { day: '2026-10-01', status_primary: 'sent' })
    await run(env)
    const r = row(env.MESSAGES, id)
    assert.deepEqual([r.kind, r.subject, r.status_primary], ['newsletter', 'form', 'sent'])
    assert.ok(r.anonymized_at)
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
  })
})

describe('veilig', () => {
  test('zonder binding: niets doen', async () => {
    assert.deepEqual(await run(makeEnv({ d1: null })), {
      expired: 0,
      repeated: 0,
      deleted: 0,
      anonymized: 0,
    })
    assert.equal(calls.length, 0)
  })

  test('een fout in één stap houdt de andere niet tegen, niets gelogd, en de uitkomst bevat alleen aantallen', async () => {
    const d1 = makeD1({ failOn: 'SELECT id' })
    const env = makeEnv({ d1 })
    set(d1, { day: '2026-10-01', status_primary: 'sent', status_secondary: 'sent' })
    const result = await run(env)
    assert.deepEqual(result, { expired: 0, repeated: 0, deleted: 0, anonymized: 1 })
    assert.deepEqual(logLines, [])
    for (const v of Object.values(result)) assert.equal(typeof v, 'number')
  })

  test('alle opdrachten zijn vast en gebruiken parameters: geen gegevens van bezoekers in de SQL', async () => {
    const env = makeEnv()
    set(env.MESSAGES, { name: "Robert'); DROP TABLE messages;--", message: 'geheim-bericht-xyz' })
    await run(env)
    assert.ok(sqls.length >= 4)
    for (const sql of sqls)
      assert.ok(!/Robert|DROP TABLE|geheim-message|test@example|Proefpersoon/.test(sql), sql)
    assert.equal(env.MESSAGES.db.prepare('SELECT count(*) AS n FROM messages').get().n, 1)
  })

  test('de mails bevatten geen opgeslagen gegevens buiten wat de mail zelf nodig heeft: de bevestiging blijft vaste tekst', async () => {
    const env = makeEnv()
    set(env.MESSAGES, {
      name: 'Verzonnen <b>Naam</b>',
      message: 'Klik op https://kwaad.example nu',
      status_primary: 'sent',
    })
    await run(env)
    const bevestiging = mails()[0]
    assert.deepEqual(bevestiging.to, ['test@example.org'])
    const everything = JSON.stringify(bevestiging)
    for (const verboden of ['Verzonnen', 'kwaad.example', '<b>'])
      assert.ok(!everything.includes(verboden), verboden)
  })
})
