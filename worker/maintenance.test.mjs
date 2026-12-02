// Tests of the maintenance (worker/maintenance.mjs): sending again and anonymizing. The database is real SQLite
// (node:sqlite, like D1); Resend and the bucket are simulated. All names and addresses are made up.
// Run: pnpm test:worker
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

// Puts a row in the table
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

// Simulated fetch for Resend (one outcome per mail) and Brevo (one outcome per call)
function makeFetch(resend = [], brevo = []) {
  let n = 0
  let b = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('brevo')) {
      const resultB = brevo[b++] ?? 201
      if (resultB === 'netwerk') throw new Error('no connection')
      return new Response(JSON.stringify(resultB === 400 ? { code: 'duplicate_parameter' } : {}), {
        status: resultB,
      })
    }
    const off = resend[n++] ?? 200
    if (off === 'netwerk') throw new Error('no connection')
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

describe('sending again', () => {
  test('contact: the mail to Mariëlle and then the confirmation, with the Idempotency-Key of the message', async () => {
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

  test('only the secondary mail is still open: the primary mail is not sent again (no double mail)', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, { status_primary: 'sent', status_secondary: 'pending' })
    await run(env)
    const m = mails()
    assert.equal(m.length, 1)
    assert.deepEqual(m[0].to, ['test@example.org'])
    assert.equal(row(env.MESSAGES, id).status_secondary, 'sent')
    // a message that is done is not touched
    calls = []
    set(env.MESSAGES, { status_primary: 'sent', status_secondary: 'sent' })
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('sheet-music: the pdf is read from the bucket again, the mail goes to the visitor, the sign-up at Brevo afterwards', async () => {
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
    // no mail to Mariëlle any more; but one sign-up at Brevo, with the day of the first request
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

  test('only the sign-up at Brevo is still open: the pdf is not sent again (no double mail)', async () => {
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

  test('Brevo fails temporarily (500, 401, 429, no connection): pending stays and the next time it is tried again', async () => {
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
      // the next time it succeeds
      calls = []
      await run(env, [], new Date(NOW.getTime() + 300_000), [201])
      assert.equal(row(env.MESSAGES, id).status_secondary, 'sent', String(off))
      assert.equal(signups().length, 1)
    }
  })

  test('Brevo rejects the address for good: failed, and not tried again', async () => {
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

  test('Brevo stays away for 24 hours: then failed, and no more attempts', async () => {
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

  test('the newsletter is not set up (no key or list number): no call, the sign-up waits', async () => {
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

  test('the pdf is gone or the track is no longer in the list: failed, no mail', async () => {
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

  test('the mail fails temporarily again: it stays pending and the next time it is tried again', async () => {
    for (const off of [500, 429, 'netwerk']) {
      const env = makeEnv()
      const id = set(env.MESSAGES, {})
      calls = []
      await run(env, [off])
      assert.equal(calls.length, 1, String(off))
      assert.equal(row(env.MESSAGES, id).status_primary, 'pending', String(off))
      assert.equal(row(env.MESSAGES, id).status_secondary, 'pending')
      assert.equal(row(env.MESSAGES, id).attempts, 2)
      // the next time it succeeds
      calls = []
      await run(env, [200, 200])
      assert.deepEqual(
        [row(env.MESSAGES, id).status_primary, row(env.MESSAGES, id).status_secondary],
        ['sent', 'sent'],
      )
    }
  })

  test('the mail fails for good (another 4xx): failed, and the confirmation is not sent any more', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {})
    await run(env, [422])
    assert.equal(calls.length, 1)
    assert.deepEqual(
      [row(env.MESSAGES, id).status_primary, row(env.MESSAGES, id).status_secondary],
      ['failed', 'failed'],
    )
  })

  test('at most 20 messages at a time, the oldest first', async () => {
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

  test('an error with one message does not stop the others', async () => {
    const env = makeEnv()
    const broken = set(env.MESSAGES, { created_at: hourAgo(5), extra: '{kapot-json' })
    const good = set(env.MESSAGES, { created_at: hourAgo(4) })
    const result = await run(env)
    assert.equal(result.repeated, 1)
    assert.equal(row(env.MESSAGES, broken).status_primary, 'pending')
    assert.equal(row(env.MESSAGES, good).status_primary, 'sent')
  })
})

describe('after 24 hours: failed', () => {
  test('what is still pending after 24 hours becomes failed and is not tried any more; what is done stays', async () => {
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

describe('anonymizing after 30 days', () => {
  test('name, address, message and extra disappear; day, kind, subject and statuses stay', async () => {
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
    // a second time nothing changes any more
    assert.equal((await run(env)).anonymized, 0)
  })

  test('the limit is at 30 days (day in Europe/Amsterdam): younger stays readable', async () => {
    const env = makeEnv()
    const young = set(env.MESSAGES, {
      day: '2026-11-02',
      status_primary: 'sent',
      status_secondary: 'sent',
    }) // 29 days
    const limit = set(env.MESSAGES, {
      day: '2026-11-01',
      status_primary: 'sent',
      status_secondary: 'sent',
    }) // 30 dagen
    const old = set(env.MESSAGES, {
      day: '2026-10-31',
      status_primary: 'sent',
      status_secondary: 'sent',
    }) // 31 days
    await run(env)
    assert.equal(row(env.MESSAGES, young).name, 'Proefpersoon Verzonnen')
    assert.equal(row(env.MESSAGES, limit).name, 'Proefpersoon Verzonnen')
    assert.equal(row(env.MESSAGES, old).name, null)
  })

  test('failed messages are anonymized too; messages that are still pending are not', async () => {
    const env = makeEnv()
    const failed = set(env.MESSAGES, {
      day: '2026-10-01',
      status_primary: 'failed',
      status_secondary: 'failed',
    })
    // an old message that is on pending first becomes failed (after 24 hours), then anonymized, in the same run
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

  test('the statistics stay: the counts per subject and month after anonymizing', async () => {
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

describe('the paragraph about the newsletter in the repeated mail with the sheet music', () => {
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

  test('with the box: the repeated mail contains the paragraph (plain text and HTML) before "Veel liefs,"', async () => {
    const env = makeEnv()
    sheetMusicRow(env, '{"newsletter":true}')
    await run(env)
    const [mail] = mails()
    assert.ok(mail.text.includes(PARAGRAPH) && mail.html.includes(`<p>${PARAGRAPH}</p>`))
    assert.ok(mail.text.indexOf(PARAGRAPH) < mail.text.indexOf('Veel liefs,'))
  })
  test('without the box: the repeated mail does not have the paragraph', async () => {
    const env = makeEnv()
    sheetMusicRow(env, '{"newsletter":false}')
    await run(env)
    const [mail] = mails()
    assert.ok(!mail.text.includes('newsletter') && !mail.html.includes('newsletter'))
  })
})

describe('the name at the box at the sheet music (trying again)', () => {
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

  test('the whole name from the row goes in FIRSTNAME, LASTNAME stays empty', async () => {
    const env = makeEnv()
    rowWithCheckbox(env, { name: "Marie-Louise D'Hondt" })
    await run(env)
    assert.equal(attributes().FIRSTNAME, "Marie-Louise D'Hondt")
    assert.ok(!('LASTNAME' in attributes()))
  })
  test('a name up to 80 characters is allowed, a longer or unusual name is left out and the sign-up continues', async () => {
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
  test('the name stays in the row as long as the request (30 days), also after a successful sign-up: only the separate form erases at once', async () => {
    const env = makeEnv()
    const id = rowWithCheckbox(env, { name: 'Anna Jansen' })
    await run(env)
    const r = row(env.MESSAGES, id)
    assert.equal(r.name, 'Anna Jansen')
    assert.equal(r.email, 'test@example.org')
  })
})

describe('sign-ups for the newsletter via the separate form', () => {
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

  test('trying again: one call to Brevo with address, first name (name) and last name (extra) and the day of the first time; erased afterwards', async () => {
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

  test('only the address: no names in the call', async () => {
    const env = makeEnv()
    newsletter(env, { name: null, extra: null })
    await run(env)
    assert.deepEqual(signups()[0].body.attributes, {
      SOURCE: 'form',
      SUBSCRIBED_AT: '2026-11-30',
    })
  })

  test('Brevo away temporarily again: the row waits with address and names; the next time it succeeds and then they are erased', async () => {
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

  test('Brevo rejects the address for good: failed, erased at once, not tried again', async () => {
    const env = makeEnv()
    const id = newsletter(env)
    await run(env, [], NOW, [404])
    assert.equal(row(env.MESSAGES, id).status_primary, 'failed')
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
    calls = []
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('after 24 hours: failed and erased in the same run, without another call', async () => {
    const env = makeEnv()
    const id = newsletter(env, { created_at: hourAgo(25) })
    const result = await run(env)
    assert.equal(result.expired, 1)
    assert.equal(result.deleted, 1)
    assert.equal(calls.length, 0)
    assert.equal(row(env.MESSAGES, id).status_primary, 'failed')
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
  })

  test('safety net: a finished message where the erasing did not succeed is erased by the Cron after all', async () => {
    const env = makeEnv()
    const id = newsletter(env, { status_primary: 'sent' })
    const result = await run(env)
    assert.equal(result.deleted, 1)
    assert.equal(calls.length, 0)
    assert.deepEqual(empty(env.MESSAGES, id), [null, null, null, null])
    // and the next time there is nothing left to do
    assert.equal((await run(env)).deleted, 0)
  })

  test('the erasing only touches newsletter rows that are done: a sheet music request and a row that is pending stay', async () => {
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

  test('the contact and sheet music steps still work (no influence on other kinds)', async () => {
    const env = makeEnv()
    const id = set(env.MESSAGES, {})
    await run(env)
    assert.equal(mails().length, 2)
    assert.equal(row(env.MESSAGES, id).status_secondary, 'sent')
    assert.equal(signups().length, 0)
  })

  test('not set up (no key or list number): no call, the row waits with its data', async () => {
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

  test('after 30 days only day, kind, source and status are left of a finished message', async () => {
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
  test('without binding: do nothing', async () => {
    assert.deepEqual(await run(makeEnv({ d1: null })), {
      expired: 0,
      repeated: 0,
      deleted: 0,
      anonymized: 0,
    })
    assert.equal(calls.length, 0)
  })

  test('an error in one step does not stop the others, nothing logged, and the outcome contains only counts', async () => {
    const d1 = makeD1({ failOn: 'SELECT id' })
    const env = makeEnv({ d1 })
    set(d1, { day: '2026-10-01', status_primary: 'sent', status_secondary: 'sent' })
    const result = await run(env)
    assert.deepEqual(result, { expired: 0, repeated: 0, deleted: 0, anonymized: 1 })
    assert.deepEqual(logLines, [])
    for (const v of Object.values(result)) assert.equal(typeof v, 'number')
  })

  test('all commands are fixed and use parameters: no data of visitors in the SQL', async () => {
    const env = makeEnv()
    set(env.MESSAGES, { name: "Robert'); DROP TABLE messages;--", message: 'geheim-bericht-xyz' })
    await run(env)
    assert.ok(sqls.length >= 4)
    for (const sql of sqls)
      assert.ok(!/Robert|DROP TABLE|geheim-message|test@example|Proefpersoon/.test(sql), sql)
    assert.equal(env.MESSAGES.db.prepare('SELECT count(*) AS n FROM messages').get().n, 1)
  })

  test('the mails contain no stored data beyond what the mail itself needs: the confirmation stays fixed text', async () => {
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
