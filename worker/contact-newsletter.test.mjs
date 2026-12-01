// Tests of the box for the newsletter at the contact form (field `newsletter` of POST /api/contact): the sign-up at Brevo, the row
// for a new attempt, the mail to Mariëlle with its extra line and the repeat by the Cron. The database is real SQLite
// (node:sqlite, like D1); Resend, Brevo, Turnstile and the limits are simulated. All names and addresses are made up.
// Run: pnpm test:worker
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { handle } from './api.mjs'
import { check } from './contact.mjs'
import { maintenance } from './maintenance.mjs'
import { SCHEMA } from './storage.mjs'
import { mailContactMarielle, NEWSLETTER_LINE_MARIELLE } from './texts.mjs'

const HOSTNAME = 'mariellemadern.nl'
const NOW = new Date('2026-12-01T12:00:00Z')
const GOOD = {
  name: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  subject: 'question',
  message: 'Een verzonnen vraag over een optreden.',
  token: 'proef',
}
const WITH_BOX = { ...GOOD, newsletter: true }

let calls
let logLines
let original

function makeD1() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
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
const rows = (d1) =>
  d1.db
    .prepare('SELECT * FROM messages ORDER BY created_at, kind')
    .all()
    .map((r) => ({ ...r }))
const byKind = (d1, kind) => rows(d1).filter((r) => r.kind === kind)

function makeEnvironment({ d1 = makeD1(), brevo = true } = {}) {
  const limiter = { async limit() { return { success: true } } }
  return {
    CONTACT_ENABLED: 'on',
    RESEND_API_KEY: 'proef-sleutel',
    TURNSTILE_SECRET: 'proef-geheim',
    ...(brevo ? { BREVO_API_KEY: 'proef-brevo-sleutel', BREVO_LIST_ID: '4' } : {}),
    RATE_LIMIT_CONTACT_IP: limiter,
    RATE_LIMIT_CONTACT_ADDRESS: limiter,
    RATE_LIMIT_CONTACT_GLOBAL: limiter,
    ...(d1 ? { MESSAGES: d1 } : {}),
  }
}

// Turnstile, Resend (one outcome per mail) and Brevo (one outcome per call; a number is a status, 'netwerk' throws)
function makeFetch({ resend = [200, 200], brevo = [201] } = {}) {
  let r = 0
  let b = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('turnstile'))
      return new Response(JSON.stringify({ success: true, hostname: HOSTNAME, action: 'contact' }))
    if (String(url).includes('brevo')) {
      const s = brevo[b++] ?? 201
      if (s === 'netwerk') throw new Error('no connection')
      return new Response(JSON.stringify(s >= 400 ? { code: 'other' } : { id: 1 }), { status: s })
    }
    const s = resend[r++] ?? 200
    if (s === 'netwerk') throw new Error('no connection')
    return new Response(JSON.stringify({ id: 'proef' }), { status: s })
  }
}

const post = (body, env = makeEnvironment(), options = {}) =>
  handle(
    new Request(`https://${HOSTNAME}/api/contact`, {
      method: 'POST',
      headers: { origin: `https://${HOSTNAME}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env,
    { list: {}, fetch: makeFetch(options) },
  )
const resend = () => calls.filter((g) => g.url.includes('resend'))
const brevoCalls = () => calls.filter((g) => g.url.includes('brevo'))
const mailBody = (i) => JSON.parse(resend()[i].init.body)
const json = async (res) => res.json()

beforeEach(() => {
  calls = []
  logLines = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('the field', () => {
  test('only a real true counts; anything else is no, never an error', () => {
    assert.equal(check({ ...GOOD, newsletter: true }).newsletter, true)
    for (const v of [false, 'true', 'on', 1, 'ja', null, undefined, [], {}])
      assert.equal(check({ ...GOOD, newsletter: v }).newsletter, false, JSON.stringify(v))
    assert.equal(check(GOOD).newsletter, false)
  })
})

describe('without the box nothing changes', () => {
  test('no call to Brevo, no row for the newsletter, no new field in the answer, the mail exactly as before', async () => {
    const d1 = makeD1()
    const res = await post(GOOD, makeEnvironment({ d1 }))
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true })
    assert.equal(brevoCalls().length, 0)
    assert.equal(byKind(d1, 'newsletter').length, 0)
    assert.equal(byKind(d1, 'contact')[0].extra, null)
    const expected = mailContactMarielle({ ...GOOD, booking: {} })
    assert.equal(mailBody(0).text, expected.text)
    assert.equal(mailBody(0).html, expected.html)
    assert.ok(!mailBody(0).text.includes('Nieuwsbrief'))
  })

  test('the box set to false: the same', async () => {
    const res = await post({ ...GOOD, newsletter: false })
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true })
    assert.equal(brevoCalls().length, 0)
  })
})

describe('with the box', () => {
  test('Brevo accepts: one call with the address, the list, the whole name in FIRSTNAME, source contact; newsletterSubscribed true', async () => {
    const d1 = makeD1()
    const res = await post(WITH_BOX, makeEnvironment({ d1 }))
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true, newsletterSubscribed: true })
    const b = brevoCalls()
    assert.equal(b.length, 1)
    assert.equal(b[0].url, 'https://api.brevo.com/v3/contacts')
    const body = JSON.parse(b[0].init.body)
    assert.equal(body.email, GOOD.email)
    assert.deepEqual(body.listIds, [4])
    assert.equal(body.attributes.FIRSTNAME, GOOD.name)
    assert.equal(body.attributes.LASTNAME, undefined)
    assert.equal(body.attributes.SOURCE, 'contact')
    assert.match(body.attributes.SUBSCRIBED_AT, /^\d{4}-\d{2}-\d{2}$/)
    assert.equal(b[0].init.headers['api-key'], 'proef-brevo-sleutel')
  })

  test('the contact row keeps only the flag; the newsletter row is done and has no address or name left', async () => {
    const d1 = makeD1()
    await post(WITH_BOX, makeEnvironment({ d1 }))
    const [c] = byKind(d1, 'contact')
    assert.deepEqual(JSON.parse(c.extra), { newsletter: true })
    assert.equal(c.email, GOOD.email)
    const [n] = byKind(d1, 'newsletter')
    assert.equal(n.subject, 'contact')
    assert.equal(n.status_primary, 'sent')
    assert.equal(n.name, null)
    assert.equal(n.email, null)
    assert.equal(n.extra, null)
  })

  test('the mail to Mariëlle has the extra line; the confirmation to the visitor is unchanged', async () => {
    await post(WITH_BOX)
    const text = mailBody(0).text
    assert.equal(NEWSLETTER_LINE_MARIELLE, 'Nieuwsbrief aangevinkt: ja')
    assert.ok(text.includes(NEWSLETTER_LINE_MARIELLE))
    assert.ok(mailBody(0).html.includes(`<p>${NEWSLETTER_LINE_MARIELLE}</p>`))
    assert.equal(text.split('\n')[2], 'E-mailadres: test@example.org')
    assert.equal(text.split('\n')[3], NEWSLETTER_LINE_MARIELLE)
    // the confirmation is fixed text, with or without the box
    const withBox = mailBody(1)
    calls = []
    await post(GOOD)
    assert.deepEqual(mailBody(1).text, withBox.text)
    assert.ok(!withBox.text.includes('nieuwsbrief'))
  })

  test('a booking with the box: the six fields and the flag in the row, both in the mail', async () => {
    const d1 = makeD1()
    await post(
      { ...WITH_BOX, subject: 'booking', place: 'Een verzonnen zaal', budget: 'nog niet bekend' },
      makeEnvironment({ d1 }),
    )
    assert.deepEqual(JSON.parse(byKind(d1, 'contact')[0].extra), {
      place: 'Een verzonnen zaal',
      budget: 'nog niet bekend',
      newsletter: true,
    })
    assert.ok(mailBody(0).text.includes('Plaats: Een verzonnen zaal'))
    assert.ok(mailBody(0).text.includes(NEWSLETTER_LINE_MARIELLE))
  })

  test('a name of 61 to 80 characters goes along (one name in FIRSTNAME), a name that is not normal is left out and blocks nothing', async () => {
    const long = `${'A'.repeat(1)}${'b'.repeat(70)}`
    await post({ ...WITH_BOX, name: long })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.FIRSTNAME, long)
    calls = []
    const res = await post({ ...WITH_BOX, name: 'Ik ben 123 (link)' })
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true, newsletterSubscribed: true })
    assert.equal(JSON.parse(brevoCalls()[0].init.body).attributes.FIRSTNAME, undefined)
  })
})

describe('when Brevo does not accept at once', () => {
  test('Brevo away (500, no connection): the message is sent, the answer says false, the row waits with name and address', async () => {
    for (const off of [500, 'netwerk', 429, 401]) {
      calls = []
      const d1 = makeD1()
      const res = await post(WITH_BOX, makeEnvironment({ d1 }), { brevo: [off, off, off] })
      assert.equal(res.status, 200, String(off))
      assert.deepEqual(await json(res), { ok: true, confirmationSent: true, newsletterSubscribed: false })
      assert.equal(resend().length, 2, 'both mails are sent')
      const [n] = byKind(d1, 'newsletter')
      assert.equal(n.status_primary, 'pending')
      assert.equal(n.name, GOOD.name)
      assert.equal(n.email, GOOD.email)
    }
  })

  test('Brevo refuses for good: the message is sent, the answer says false, the row is failed and erased', async () => {
    const d1 = makeD1()
    const res = await post(WITH_BOX, makeEnvironment({ d1 }), { brevo: [404] })
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true, newsletterSubscribed: false })
    const [n] = byKind(d1, 'newsletter')
    assert.equal(n.status_primary, 'failed')
    assert.equal(n.email, null)
    assert.equal(n.name, null)
  })

  test('the newsletter is not set up (no key or list): the message is sent, no call, no row, false', async () => {
    const d1 = makeD1()
    const res = await post(WITH_BOX, makeEnvironment({ d1, brevo: false }))
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true, newsletterSubscribed: false })
    assert.equal(brevoCalls().length, 0)
    assert.equal(byKind(d1, 'newsletter').length, 0)
  })

  test('without a database and with Brevo away: the message is sent, false (nothing to repeat later)', async () => {
    const res = await post(WITH_BOX, makeEnvironment({ d1: null }), { brevo: [500, 500] })
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true, newsletterSubscribed: false })
  })
})

describe('only a message that is accepted signs anyone up', () => {
  test('the mail to Mariëlle fails for good (502): no sign-up, no row', async () => {
    const d1 = makeD1()
    const res = await post(WITH_BOX, makeEnvironment({ d1 }), { resend: [400] })
    assert.equal(res.status, 502)
    assert.equal(brevoCalls().length, 0)
    assert.equal(byKind(d1, 'newsletter').length, 0)
  })

  test('the mail is delayed but stored (200 delayed): the message is accepted, so the sign-up goes ahead', async () => {
    const d1 = makeD1()
    const res = await post(WITH_BOX, makeEnvironment({ d1 }), { resend: [500] })
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), {
      ok: true,
      delayed: true,
      confirmationSent: false,
      newsletterSubscribed: true,
    })
    assert.equal(brevoCalls().length, 1)
  })

  test('invalid fields, a failed Turnstile and the honeypot: no sign-up', async () => {
    assert.equal((await post({ ...WITH_BOX, email: 'geen' })).status, 400)
    assert.equal((await post({ ...WITH_BOX, token: '' })).status, 400)
    const res = await post({ ...WITH_BOX, website: 'x' })
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true })
    assert.equal(brevoCalls().length, 0)
  })
})

describe('privacy', () => {
  test('no name, address or key in an answer or in what the Worker logs', async () => {
    const res = await post(WITH_BOX, makeEnvironment(), { brevo: [500, 500, 500] })
    const text = JSON.stringify(await json(res)) + logLines.join('\n')
    for (const secret of [GOOD.name, GOOD.email, 'proef-brevo-sleutel', 'proef-sleutel'])
      assert.ok(!text.includes(secret), secret)
  })
})

describe('the Cron', () => {
  const insert = (d1, r) =>
    d1.db
      .prepare(
        `INSERT INTO messages (id, kind, created_at, day, subject, name, email, message, extra, status_primary, status_secondary)
         VALUES (?1, ?2, ?3, '2026-12-01', ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .run(
        r.id,
        r.kind,
        new Date(NOW.getTime() - 3_600_000).toISOString(),
        r.subject,
        r.name ?? null,
        r.email ?? null,
        r.message ?? null,
        r.extra ? JSON.stringify(r.extra) : null,
        r.primary ?? 'pending',
        r.secondary ?? 'not_applicable',
      )
  const runCron = (d1, options) => maintenance(makeEnvironment({ d1 }), { list: {}, fetch: makeFetch(options) }, NOW)

  test('the repeated mail to Mariëlle has the extra line when the flag is in the row, and not without it', async () => {
    const d1 = makeD1()
    insert(d1, { id: 'a', kind: 'contact', subject: 'question', name: GOOD.name, email: GOOD.email, message: GOOD.message, extra: { newsletter: true }, secondary: 'pending' })
    await runCron(d1)
    assert.ok(mailBody(0).text.includes(NEWSLETTER_LINE_MARIELLE))
    calls = []
    const d2 = makeD1()
    insert(d2, { id: 'b', kind: 'contact', subject: 'question', name: GOOD.name, email: GOOD.email, message: GOOD.message, secondary: 'pending' })
    await runCron(d2)
    assert.ok(!mailBody(0).text.includes('Nieuwsbrief'))
  })

  test('a waiting sign-up from the contact form is repeated with source contact and the whole name, and erased when done', async () => {
    const d1 = makeD1()
    const long = `A${'b'.repeat(70)}`
    insert(d1, { id: 'n', kind: 'newsletter', subject: 'contact', name: long, email: GOOD.email })
    await runCron(d1)
    const body = JSON.parse(brevoCalls()[0].init.body)
    assert.equal(body.attributes.SOURCE, 'contact')
    assert.equal(body.attributes.FIRSTNAME, long)
    assert.equal(body.attributes.SUBSCRIBED_AT, '2026-12-01')
    const [n] = byKind(d1, 'newsletter')
    assert.equal(n.status_primary, 'sent')
    assert.equal(n.email, null)
    assert.equal(n.name, null)
  })

  test('Brevo still away: the row waits with its data for the next time', async () => {
    const d1 = makeD1()
    insert(d1, { id: 'n', kind: 'newsletter', subject: 'contact', name: GOOD.name, email: GOOD.email })
    await runCron(d1, { brevo: [500, 500, 500] })
    const [n] = byKind(d1, 'newsletter')
    assert.equal(n.status_primary, 'pending')
    assert.equal(n.email, GOOD.email)
  })
})
