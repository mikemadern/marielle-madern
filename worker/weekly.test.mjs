// Tests of the weekly mail with the number of sheet music requests (worker/weekly.mjs). The database is real SQLite (node:sqlite, like D1);
// Resend is simulated. All names and addresses are made up. Run: pnpm test:worker
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { SCHEMA, mark } from './storage.mjs'
import { addDays, amsterdamToUtc, dueSunday, requestList, sinceLabel, weeklyReport } from './weekly.mjs'

const LIST = {
  'hart-van-glas': { title: 'Hart van glas' },
  'wat-een-liefde': { title: 'Wat een liefde' },
  spiegel: { title: 'Spiegel' },
}
// Sunday 6 December 2026, 20:00 Amsterdam (winter time) and Sunday 5 July 2026, 20:00 (summer time)
const WINTER = new Date('2026-12-06T19:00:00Z')
const SUMMER = new Date('2026-07-05T18:00:00Z')
const minutes = (d, n) => new Date(d.getTime() + n * 60_000)

let mails
let console_calls
let originalConsole
let outcomes

function makeD1({ failOn = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      if (failOn && sql.includes(failOn)) throw new Error('database kapot')
      const command = db.prepare(sql)
      return {
        bind: (...args) => ({
          run: async () => ({ meta: { changes: Number(command.run(...args).changes) } }),
          all: async () => ({ results: command.all(...args).map((x) => ({ ...x })) }),
        }),
      }
    },
  }
}

function addRow(d1, r) {
  const row = {
    id: crypto.randomUUID(),
    kind: 'sheet_music',
    created_at: new Date(WINTER.getTime() - 3 * 86_400_000).toISOString(),
    day: '2026-12-03',
    subject: 'hart-van-glas',
    name: 'Proefpersoon Verzonnen',
    email: 'test@example.org',
    message: null,
    extra: null,
    status_primary: 'sent',
    status_secondary: 'not_applicable',
    attempts: 1,
    last_attempt_at: null,
    anonymized_at: null,
    ...r,
  }
  d1.db
    .prepare(
      `INSERT INTO messages (id, kind, created_at, day, subject, name, email, message, extra, status_primary, status_secondary, attempts, last_attempt_at, anonymized_at)
       VALUES (:id, :kind, :created_at, :day, :subject, :name, :email, :message, :extra, :status_primary, :status_secondary, :attempts, :last_attempt_at, :anonymized_at)`,
    )
    .run(row)
  return row
}

const markers = (d1) => d1.db.prepare("SELECT id, subject, status_primary, created_at, name, email FROM messages WHERE kind = 'weekly_report' ORDER BY created_at").all()

function deps() {
  return {
    list: LIST,
    fetch: async (url, init) => {
      const outcome = outcomes.shift() ?? 200
      mails.push({ url, headers: init.headers, body: JSON.parse(init.body), outcome })
      return new Response('{}', { status: outcome })
    },
  }
}

beforeEach(() => {
  mails = []
  outcomes = []
  console_calls = []
  originalConsole = { ...console }
  for (const k of ['log', 'warn', 'error', 'info', 'debug']) console[k] = (...a) => console_calls.push(a)
})
afterEach(() => Object.assign(console, originalConsole))

const env = (d1) => ({ MESSAGES: d1, RESEND_API_KEY: 'sleutel-voor-de-test' })

describe('when it is due (the Amsterdam clock, summer and winter time)', () => {
  test('from Sunday 20:00 and until Monday 06:00; not before and not after', () => {
    assert.equal(dueSunday(new Date('2026-12-06T18:59:00Z')), null, 'Sunday 19:59')
    assert.equal(dueSunday(WINTER), '2026-12-06', 'Sunday 20:00')
    assert.equal(dueSunday(minutes(WINTER, 3)), '2026-12-06')
    assert.equal(dueSunday(new Date('2026-12-06T22:59:00Z')), '2026-12-06', 'Sunday 23:59')
    assert.equal(dueSunday(new Date('2026-12-07T04:59:00Z')), '2026-12-06', 'Monday 05:59: still the Sunday before')
    assert.equal(dueSunday(new Date('2026-12-07T05:00:00Z')), null, 'Monday 06:00')
    assert.equal(dueSunday(new Date('2026-12-05T19:00:00Z')), null, 'Saturday 20:00')
  })

  test('the same 20:00 local time in summer time (two hours before UTC) and on the days of the change', () => {
    assert.equal(dueSunday(new Date('2026-07-05T17:59:00Z')), null)
    assert.equal(dueSunday(SUMMER), '2026-07-05')
    // 25 October 2026: the clocks go back at 03:00; 20:00 is then 19:00 UTC. 29 March 2026: forward; 20:00 is 18:00 UTC
    assert.equal(dueSunday(new Date('2026-10-25T18:59:00Z')), null)
    assert.equal(dueSunday(new Date('2026-10-25T19:00:00Z')), '2026-10-25')
    assert.equal(dueSunday(new Date('2026-03-29T17:59:00Z')), null)
    assert.equal(dueSunday(new Date('2026-03-29T18:00:00Z')), '2026-03-29')
  })

  test('the moment of a local time on a date, also across the change of the clock', () => {
    assert.equal(amsterdamToUtc('2026-12-06', 20).toISOString(), '2026-12-06T19:00:00.000Z')
    assert.equal(amsterdamToUtc('2026-07-05', 20).toISOString(), '2026-07-05T18:00:00.000Z')
    assert.equal(amsterdamToUtc('2026-10-25', 20).toISOString(), '2026-10-25T19:00:00.000Z')
    assert.equal(addDays('2026-12-31', 1), '2027-01-01')
    assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  })
})

describe('the texts', () => {
  test('the line since when: the year only when it is not the year of the mail', () => {
    assert.equal(sinceLabel('2026-12-06', WINTER), 'zondag 6 december, 20:00')
    assert.equal(sinceLabel('2026-11-29', WINTER), 'zondag 29 november, 20:00')
    assert.equal(sinceLabel('2026-12-27', new Date('2027-01-03T19:30:00Z')), 'zondag 27 december 2026, 20:00')
  })

  test('the list: the highest first, alphabetical with the same number, a number stays a digit', () => {
    const rows = [{ subject: 'wat-een-liefde', n: 3 }, { subject: 'hart-van-glas', n: 4 }, { subject: 'spiegel', n: 3 }, { subject: 'onbekend-nummer', n: 1 }]
    assert.equal(requestList(rows, LIST), 'Hart van glas 4, Spiegel 3, Wat een liefde 3, onbekend-nummer 1')
  })
})

describe('the weekly mail', () => {
  test('several tracks: total, list and period in the mail; only to Mariëlle; the Idempotency-Key is the week', async () => {
    const d1 = makeD1()
    for (let i = 0; i < 4; i++) addRow(d1, { subject: 'hart-van-glas' })
    for (let i = 0; i < 3; i++) addRow(d1, { subject: 'wat-een-liefde' })
    assert.equal(await weeklyReport(env(d1), deps(), WINTER), 'sent')
    assert.equal(mails.length, 1)
    const m = mails[0]
    assert.deepEqual(m.body.to, ['hallo@mariellemadern.nl'])
    assert.equal(m.body.subject, 'Bladmuziek deze week: 7 keer aangevraagd')
    assert.equal(
      m.body.text,
      'Deze week is er 7 keer bladmuziek aangevraagd: Hart van glas 4, Wat een liefde 3.\n\nHet gaat om de aanvragen sinds zondag 29 november, 20:00.\n\nIn deze mail staan geen namen of e-mailadressen van aanvragers.',
    )
    assert.equal(m.headers['idempotency-key'], 'weekly-2026-12-06')
    assert.deepEqual(markers(d1).map((r) => [r.id, r.status_primary]), [['weekly-2026-12-06', 'sent']])
  })

  test('one request: "één keer" in the subject and the text', async () => {
    const d1 = makeD1()
    addRow(d1, { subject: 'hart-van-glas' })
    await weeklyReport(env(d1), deps(), WINTER)
    assert.equal(mails[0].body.subject, 'Bladmuziek deze week: één keer aangevraagd')
    assert.ok(mails[0].body.text.startsWith('Deze week is er één keer bladmuziek aangevraagd: Hart van glas 1.'))
  })

  test('nothing requested: no mail, but a marker "skipped"; a second run does nothing', async () => {
    const d1 = makeD1()
    assert.equal(await weeklyReport(env(d1), deps(), WINTER), 'skipped')
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 5)), 'done')
    assert.equal(mails.length, 0)
    assert.deepEqual(markers(d1).map((r) => r.status_primary), ['skipped'])
  })

  test('not due: nothing happens, no marker, no mail', async () => {
    const d1 = makeD1()
    addRow(d1)
    assert.equal(await weeklyReport(env(d1), deps(), new Date('2026-12-06T18:59:00Z')), 'not-due')
    assert.equal(await weeklyReport(env(d1), deps(), new Date('2026-12-07T05:00:00Z')), 'not-due')
    assert.equal(mails.length, 0)
    assert.equal(markers(d1).length, 0)
  })

  test('twice at the same time or in the next run: one mail (marker), and Resend gets the same key', async () => {
    const d1 = makeD1()
    addRow(d1)
    assert.equal(await weeklyReport(env(d1), deps(), WINTER), 'sent')
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 5)), 'done')
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 600)), 'not-due')
    assert.equal(mails.length, 1)
  })

  test('only a request that was sent counts: not pending or failed ones, not a contact message or a newsletter sign-up', async () => {
    const d1 = makeD1()
    addRow(d1, { subject: 'hart-van-glas' })
    addRow(d1, { subject: 'hart-van-glas', status_primary: 'pending' })
    addRow(d1, { subject: 'hart-van-glas', status_primary: 'failed' })
    addRow(d1, { kind: 'contact', subject: 'question' })
    addRow(d1, { kind: 'newsletter', subject: 'footer' })
    await weeklyReport(env(d1), deps(), WINTER)
    assert.match(mails[0].body.text, /één keer bladmuziek aangevraagd: Hart van glas 1\./)
  })

  test('the first mail: since the Sunday before 20:00; a request just before that is not counted', async () => {
    const d1 = makeD1()
    const before = amsterdamToUtc('2026-11-29', 20)
    addRow(d1, { subject: 'spiegel', created_at: minutes(before, -1).toISOString() })
    addRow(d1, { subject: 'hart-van-glas', created_at: minutes(before, 1).toISOString() })
    await weeklyReport(env(d1), deps(), WINTER)
    assert.match(mails[0].body.text, /één keer bladmuziek aangevraagd: Hart van glas 1\./)
    assert.match(mails[0].body.text, /sinds zondag 29 november, 20:00/)
  })

  test('every request falls in exactly one mail: one just before the run counts in this mail, one just after in the next', async () => {
    const d1 = makeD1()
    const run = minutes(WINTER, 3)
    addRow(d1, { subject: 'hart-van-glas', created_at: minutes(WINTER, 1).toISOString() })
    addRow(d1, { subject: 'spiegel', created_at: minutes(run, 1).toISOString() })
    await weeklyReport(env(d1), deps(), run)
    assert.match(mails[0].body.text, /één keer bladmuziek aangevraagd: Hart van glas 1\./)
    const next = new Date(WINTER.getTime() + 7 * 86_400_000 + 2 * 60_000)
    addRow(d1, { subject: 'wat-een-liefde', created_at: minutes(next, -60).toISOString() })
    assert.equal(await weeklyReport(env(d1), deps(), next), 'sent')
    assert.match(mails[1].body.text, /: Spiegel 1, Wat een liefde 1\./)
    assert.match(mails[1].body.text, /sinds zondag 6 december, 20:00/)
    assert.equal(mails[1].headers['idempotency-key'], 'weekly-2026-12-13')
  })

  // A request that fails for a moment stays pending, is tried again later (worker/maintenance.mjs) and only then becomes sent: the
  // moment of that last attempt decides in which mail it counts (mark() sets last_attempt_at like the real flow does)
  describe('a request that is sent later than it came in', () => {
    const NEXT = new Date(WINTER.getTime() + 7 * 86_400_000 + 5 * 60_000) // Sunday 13 December 20:05
    const sunday = (d) => minutes(d, 5)

    test('failed for a moment, sent within 24 hours: counted in the mail of the week in which it was sent, once, and not lost', async () => {
      const d1 = makeD1()
      addRow(d1, { subject: 'spiegel', created_at: minutes(WINTER, -2 * 24 * 60).toISOString() }) // another request, sent before the first run
      const late = addRow(d1, { subject: 'hart-van-glas', status_primary: 'pending', attempts: 1, created_at: minutes(WINTER, -60).toISOString() })
      assert.equal(await weeklyReport(env(d1), deps(), sunday(WINTER)), 'sent')
      assert.match(mails[0].body.text, /één keer bladmuziek aangevraagd: Spiegel 1\./) // still pending: not in this mail
      await mark(env(d1), late.id, 'primary', 'ok', minutes(WINTER, 6 * 60)) // maintenance sends it on Monday 01:00
      assert.equal(await weeklyReport(env(d1), deps(), NEXT), 'sent')
      assert.match(mails[1].body.text, /één keer bladmuziek aangevraagd: Hart van glas 1\./)
      const third = new Date(NEXT.getTime() + 7 * 86_400_000)
      assert.equal(await weeklyReport(env(d1), deps(), third), 'skipped') // not counted again
      assert.equal(mails.length, 2)
    })

    test('came in one week, sent in the next: counted in the next mail only (across the week boundary)', async () => {
      const d1 = makeD1()
      const late = addRow(d1, { subject: 'wat-een-liefde', status_primary: 'pending', attempts: 1, created_at: minutes(WINTER, -3 * 24 * 60).toISOString() })
      await mark(env(d1), late.id, 'primary', 'ok', minutes(WINTER, 24 * 60)) // sent on Monday 20:00, after the run of Sunday
      assert.equal(await weeklyReport(env(d1), deps(), sunday(WINTER)), 'skipped') // no mail, so no loss: the marker only closes the window
      assert.equal(mails.length, 0)
      assert.equal(await weeklyReport(env(d1), deps(), NEXT), 'sent')
      assert.match(mails[0].body.text, /één keer bladmuziek aangevraagd: Wat een liefde 1\./)
    })

    test('a request that fails for good never counts, also not when it came in in the window', async () => {
      const d1 = makeD1()
      const bad = addRow(d1, { subject: 'spiegel', status_primary: 'pending', attempts: 1, created_at: minutes(WINTER, -60).toISOString() })
      addRow(d1, { subject: 'hart-van-glas', created_at: minutes(WINTER, -120).toISOString(), last_attempt_at: minutes(WINTER, -120).toISOString() })
      await mark(env(d1), bad.id, 'primary', 'permanent', minutes(WINTER, 2 * 60)) // permanent error after the run
      await weeklyReport(env(d1), deps(), sunday(WINTER))
      assert.equal(await weeklyReport(env(d1), deps(), NEXT), 'skipped')
      assert.deepEqual(mails.map((m) => /: (.*)\./.exec(m.body.text)?.[1]), ['Hart van glas 1'])
    })

    test('a double run in the same evening: one mail; a request sent between the two runs counts in the next week, once', async () => {
      const d1 = makeD1()
      addRow(d1, { subject: 'spiegel', created_at: minutes(WINTER, -300).toISOString(), last_attempt_at: minutes(WINTER, -300).toISOString() })
      const late = addRow(d1, { subject: 'hart-van-glas', status_primary: 'pending', attempts: 1, created_at: minutes(WINTER, -60).toISOString() })
      assert.equal(await weeklyReport(env(d1), deps(), sunday(WINTER)), 'sent')
      await mark(env(d1), late.id, 'primary', 'ok', minutes(WINTER, 8)) // sent after the run
      assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 10)), 'done')
      assert.equal(mails.length, 1)
      assert.equal(await weeklyReport(env(d1), deps(), NEXT), 'sent')
      assert.match(mails[1].body.text, /één keer bladmuziek aangevraagd: Hart van glas 1\./)
    })

    test('a row without the moment of the last attempt falls back to the day it came in', async () => {
      const d1 = makeD1()
      addRow(d1, { subject: 'spiegel', created_at: minutes(WINTER, -60).toISOString(), last_attempt_at: null })
      await weeklyReport(env(d1), deps(), sunday(WINTER))
      assert.match(mails[0].body.text, /Spiegel 1\./)
    })
  })

  test('across the change of the year the line has the year of the week before', async () => {
    const d1 = makeD1()
    const last = amsterdamToUtc('2026-12-27', 20)
    d1.db.prepare("INSERT INTO messages (id, kind, created_at, day, subject, status_primary, status_secondary) VALUES ('weekly-2026-12-27', 'weekly_report', ?1, '2026-12-27', '2026-12-27', 'sent', 'not_applicable')").run(last.toISOString())
    addRow(d1, { subject: 'spiegel', created_at: minutes(last, 60 * 24).toISOString() })
    const now = amsterdamToUtc('2027-01-03', 20)
    assert.equal(await weeklyReport(env(d1), deps(), now), 'sent')
    assert.match(mails[0].body.text, /sinds zondag 27 december 2026, 20:00\./)
  })

  test('a marker that is anonymized (only a day left) is ignored: the Sunday before is the start', async () => {
    const d1 = makeD1()
    d1.db.prepare("INSERT INTO messages (id, kind, created_at, day, subject, status_primary, status_secondary) VALUES ('weekly-2026-10-04', 'weekly_report', '2026-10-04', '2026-10-04', '2026-10-04', 'sent', 'not_applicable')").run()
    addRow(d1, { subject: 'spiegel' })
    await weeklyReport(env(d1), deps(), WINTER)
    assert.match(mails[0].body.text, /sinds zondag 29 november, 20:00\./)
  })

  test('a temporary error: no marker, the next run tries again and sends once; after Monday 06:00 the week is dropped', async () => {
    const d1 = makeD1()
    addRow(d1)
    outcomes.push(500, 429)
    assert.equal(await weeklyReport(env(d1), deps(), WINTER), 'retry')
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 5)), 'retry')
    assert.equal(markers(d1).length, 0)
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 10)), 'sent')
    assert.equal(mails.length, 3)
    assert.ok(mails.every((m) => m.headers['idempotency-key'] === 'weekly-2026-12-06'))
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 15)), 'done')

    const d2 = makeD1()
    addRow(d2)
    outcomes.push(500)
    assert.equal(await weeklyReport(env(d2), deps(), new Date('2026-12-07T04:55:00Z')), 'retry')
    assert.equal(await weeklyReport(env(d2), deps(), new Date('2026-12-07T05:00:00Z')), 'not-due')
    assert.equal(markers(d2).length, 0)
  })

  test('a permanent error: the week is marked failed and is not tried again; the next mail counts those requests too', async () => {
    const d1 = makeD1()
    d1.db.prepare("INSERT INTO messages (id, kind, created_at, day, subject, status_primary, status_secondary) VALUES ('weekly-2026-11-29', 'weekly_report', '2026-11-29T19:03:00.000Z', '2026-11-29', '2026-11-29', 'sent', 'not_applicable')").run()
    addRow(d1, { subject: 'spiegel' })
    outcomes.push(422)
    assert.equal(await weeklyReport(env(d1), deps(), WINTER), 'failed')
    assert.equal(await weeklyReport(env(d1), deps(), minutes(WINTER, 5)), 'done')
    assert.deepEqual(markers(d1).map((r) => r.status_primary), ['sent', 'failed'])
    const next = new Date(WINTER.getTime() + 7 * 86_400_000)
    assert.equal(await weeklyReport(env(d1), deps(), next), 'sent')
    assert.match(mails[1].body.text, /: Spiegel 1\./)
    assert.match(mails[1].body.text, /sinds zondag 29 november, 20:00\./)
  })

  test('a marker of more than 28 days ago is ignored too', async () => {
    const d1 = makeD1()
    d1.db.prepare("INSERT INTO messages (id, kind, created_at, day, subject, status_primary, status_secondary) VALUES ('weekly-2026-10-25', 'weekly_report', '2026-10-25T19:03:00.000Z', '2026-10-25', '2026-10-25', 'sent', 'not_applicable')").run()
    addRow(d1, { subject: 'spiegel', created_at: '2026-11-10T10:00:00.000Z' })
    addRow(d1, { subject: 'hart-van-glas' })
    await weeklyReport(env(d1), deps(), WINTER)
    assert.match(mails[0].body.text, /één keer bladmuziek aangevraagd: Hart van glas 1\./)
  })

  test('works in summer time at 20:00 local', async () => {
    const d1 = makeD1()
    addRow(d1, { created_at: new Date(SUMMER.getTime() - 86_400_000).toISOString() })
    assert.equal(await weeklyReport(env(d1), deps(), new Date('2026-07-05T17:59:00Z')), 'not-due')
    assert.equal(await weeklyReport(env(d1), deps(), SUMMER), 'sent')
  })

  test('no personal data in the mail, the marker or the logs', async () => {
    const d1 = makeD1()
    addRow(d1, { name: 'Anna Verzonnen', email: 'anna.verzonnen@example.org' })
    addRow(d1, { kind: 'contact', subject: 'question', name: 'Piet Verzonnen', email: 'piet@example.org', message: 'Een verzonnen vraag.' })
    await weeklyReport(env(d1), deps(), WINTER)
    const everything = JSON.stringify([mails[0].body, markers(d1)])
    for (const secret of ['Anna', 'anna.verzonnen', 'Piet', 'piet@', 'verzonnen vraag', 'sleutel-voor-de-test']) assert.ok(!everything.includes(secret), secret)
    assert.deepEqual(markers(d1).map((r) => [r.name, r.email]), [[null, null]])
    assert.deepEqual(console_calls, [])
  })

  test('without the database it does nothing; a broken database gives "error" and never an exception', async () => {
    assert.equal(await weeklyReport({ RESEND_API_KEY: 'x' }, deps(), WINTER), 'off')
    assert.equal(await weeklyReport(env(makeD1({ failOn: 'SELECT id FROM messages' })), deps(), WINTER), 'error')
    assert.equal(await weeklyReport(env(makeD1({ failOn: 'GROUP BY' })), deps(), WINTER), 'error')
    assert.equal(mails.length, 0)
  })
})
