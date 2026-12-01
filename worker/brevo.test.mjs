// Tests of the newsletter sign-up at Brevo (worker/brevo.mjs). Brevo is simulated: no real
// call goes out and there is no real key. All addresses and keys are made up.
// Run: pnpm test:worker
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { BREVO, brevoEnabled, listId, subscribe } from './brevo.mjs'

const ENV = { BREVO_API_KEY: 'proef-brevo-sleutel', BREVO_LIST_ID: '4' }
const ADDRESS = 'test@example.org'
const DAY = '2026-11-24'

let calls
let logLines
let original

// Simulated Brevo: one outcome per call, [status, body] or 'netwerk' (throws) or 'timeout'
function makeFetch(results) {
  let n = 0
  return async (url, init) => {
    calls.push({
      url: String(url),
      methode: init.method,
      headers: init.headers,
      body: JSON.parse(init.body),
    })
    const off = results[n++] ?? [201, { id: 1 }]
    if (off === 'netwerk') throw new Error('no connection')
    if (off === 'timeout') throw new DOMException('time-out', 'TimeoutError')
    return new Response(off[1] === undefined ? null : JSON.stringify(off[1]), { status: off[0] })
  }
}
const signUp = (results, env = ENV, source = 'form') =>
  subscribe(env, { fetch: makeFetch(results) }, { email: ADDRESS, source, day: DAY })

beforeEach(() => {
  calls = []
  logLines = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('the list number and whether the newsletter is on', () => {
  test('BREVO_LIST_ID: a positive whole number, otherwise null', () => {
    assert.equal(listId({ BREVO_LIST_ID: '4' }), 4)
    assert.equal(listId({ BREVO_LIST_ID: ' 12 ' }), 12)
    for (const bad of [
      undefined,
      '',
      '0',
      '-1',
      '4.5',
      '4a',
      'vier',
      '04',
      '1e3',
      '99999999999',
      null,
    ])
      assert.equal(listId({ BREVO_LIST_ID: bad }), null, String(bad))
  })
  test('on only with the key and a valid list number', () => {
    assert.equal(brevoEnabled(ENV), true)
    assert.equal(brevoEnabled({ BREVO_LIST_ID: '4' }), false)
    assert.equal(brevoEnabled({ BREVO_API_KEY: 'x' }), false)
    assert.equal(brevoEnabled({ BREVO_API_KEY: 'x', BREVO_LIST_ID: 'vier' }), false)
  })
  test('not configured: delayed, and no call at all', async () => {
    for (const env of [
      {},
      { BREVO_LIST_ID: '4' },
      { BREVO_API_KEY: 'x' },
      { ...ENV, BREVO_LIST_ID: 'vier' },
    ])
      assert.equal(await signUp([], env), 'delayed')
    assert.equal(calls.length, 0)
  })
})

describe('a new address', () => {
  test('one POST with only the address, the list and the two attributes; the key in the header', async () => {
    assert.equal(await signUp([[201, { id: 21 }]], ENV, 'sheet-music:hart-van-glas'), 'ok')
    assert.equal(calls.length, 1)
    const [a] = calls
    assert.equal(a.url, 'https://api.brevo.com/v3/contacts')
    assert.equal(a.url, BREVO)
    assert.equal(a.methode, 'POST')
    assert.equal(a.headers['api-key'], 'proef-brevo-sleutel')
    assert.equal(a.headers['content-type'], 'application/json')
    // exactly these fields: no name, no IP address, no block or update flag
    assert.deepEqual(a.body, {
      email: ADDRESS,
      listIds: [4],
      attributes: { SOURCE: 'sheet-music:hart-van-glas', SUBSCRIBED_AT: DAY },
    })
  })
  test('without a given day the day of today (Europe/Amsterdam) is in SUBSCRIBED_AT', async () => {
    await subscribe(ENV, { fetch: makeFetch([]) }, { email: ADDRESS, source: 'form' })
    assert.match(calls[0].body.attributes.SUBSCRIBED_AT, /^\d{4}-\d{2}-\d{2}$/)
  })
  test('a list number from the variable goes along as a number', async () => {
    await signUp([], { ...ENV, BREVO_LIST_ID: '17' })
    assert.deepEqual(calls[0].body.listIds, [17])
  })
})

describe('an address that already exists', () => {
  test('400 duplicate_parameter: a PUT with only the list, so that source and date of the first time stay', async () => {
    const off = await signUp([
      [400, { code: 'duplicate_parameter', message: 'Contact already exist' }],
      [204],
    ])
    assert.equal(off, 'ok')
    assert.equal(calls.length, 2)
    const put = calls[1]
    assert.equal(put.methode, 'PUT')
    assert.equal(put.url, 'https://api.brevo.com/v3/contacts/test%40example.org')
    assert.equal(put.headers['api-key'], 'proef-brevo-sleutel')
    assert.deepEqual(put.body, { listIds: [4] })
  })
  test('the address is url-encoded in the path (plus sign, apostrophe, slash)', async () => {
    const address = "a+b/c'd@example.org"
    await subscribe(
      ENV,
      { fetch: makeFetch([[400, { code: 'duplicate_parameter' }], [204]]) },
      { email: address, source: 'form', day: DAY },
    )
    assert.equal(calls[1].url, `https://api.brevo.com/v3/contacts/${encodeURIComponent(address)}`)
    assert.ok(!calls[1].url.slice(BREVO.length + 1).includes('/'))
  })
  test('new and existing give the same outcome: ok (the visitor does not notice the difference)', async () => {
    assert.equal(await signUp([[201, { id: 1 }]]), 'ok')
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], [204]]), 'ok')
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], [200]]), 'ok')
  })
  test('emailBlacklisted is never sent: whoever has unsubscribed is not quietly put back', async () => {
    await signUp([[400, { code: 'duplicate_parameter' }], [204]])
    for (const a of calls) {
      assert.ok(!('emailBlacklisted' in a.body))
      assert.ok(!('updateEnabled' in a.body))
      assert.ok(!('unlinkListIds' in a.body))
    }
  })
  test('the PUT fails temporarily or for good: delayed or permanent', async () => {
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], [500]]), 'delayed')
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], 'netwerk']), 'delayed')
    assert.equal(
      await signUp([
        [400, { code: 'duplicate_parameter' }],
        [400, { code: 'invalid_parameter' }],
      ]),
      'permanent',
    )
  })
})

describe('an attribute that does not exist in Brevo yet', () => {
  test('400 invalid_parameter: once more without attributes (a sign-up is never held back)', async () => {
    const off = await signUp([
      [400, { code: 'invalid_parameter', message: 'Invalid attribute' }],
      [201, { id: 3 }],
    ])
    assert.equal(off, 'ok')
    assert.equal(calls.length, 2)
    assert.ok('attributes' in calls[0].body)
    assert.deepEqual(calls[1].body, { email: ADDRESS, listIds: [4] })
  })
  test('a missing attribute and the address already exists: the address gets on the list then too', async () => {
    const off = await signUp([
      [400, { code: 'invalid_parameter' }],
      [400, { code: 'duplicate_parameter' }],
      [204],
    ])
    assert.equal(off, 'ok')
    assert.deepEqual(
      calls.map((a) => a.methode),
      ['POST', 'POST', 'PUT'],
    )
  })
  test('an invalid address also gives invalid_parameter, also without attributes: permanent, after exactly two calls', async () => {
    const off = await signUp([
      [400, { code: 'invalid_parameter' }],
      [400, { code: 'invalid_parameter' }],
    ])
    assert.equal(off, 'permanent')
    assert.equal(calls.length, 2)
  })
})

describe('if Brevo does not answer properly', () => {
  test('no connection, timeout, 429, 5xx, 401 and 403: delayed (trying again can succeed)', async () => {
    for (const off of [
      'netwerk',
      'timeout',
      [429, { code: 'too_many_requests' }],
      [500],
      [502],
      [503],
      [401, { code: 'unauthorized' }],
      [403],
    ])
      assert.equal(await signUp([off]), 'delayed', JSON.stringify(off))
  })
  test('another 400, 404 or 422: permanent (trying again does not help)', async () => {
    for (const off of [[400, { code: 'missing_parameter' }], [400], [404], [422]])
      assert.equal(await signUp([off]), 'permanent', JSON.stringify(off))
  })
  test('an answer without JSON or with nonsense: no exception', async () => {
    const f = async () => new Response('geen json', { status: 400 })
    assert.equal(
      await subscribe(ENV, { fetch: f }, { email: ADDRESS, source: 'form', day: DAY }),
      'permanent',
    )
  })
  test('every call has a timeout (signal), so that the visitor does not wait too long', async () => {
    let signal
    const f = async (url, init) => {
      signal = init.signal
      return new Response('{}', { status: 201 })
    }
    await subscribe(ENV, { fetch: f }, { email: ADDRESS, source: 'form', day: DAY })
    assert.ok(signal instanceof AbortSignal)
  })
})

describe('privacy', () => {
  test('the key is only in the header of the call, never in the body, the outcome or what is logged', async () => {
    for (const off of [[201], [500], 'netwerk', [400, { code: 'duplicate_parameter' }]]) {
      calls = []
      const result = await signUp([off, [204]])
      assert.ok(['ok', 'delayed', 'permanent'].includes(result))
      for (const a of calls) {
        assert.ok(!JSON.stringify(a.body).includes('proef-brevo-sleutel'))
        assert.ok(!a.url.includes('proef-brevo-sleutel'))
      }
    }
    assert.deepEqual(logLines, [])
  })
  test('only e-mail, list and the two attributes: no name, no IP address, no number outside SOURCE', async () => {
    await signUp([], ENV, 'sheet-music:spiegel')
    assert.deepEqual(Object.keys(calls[0].body).sort(), ['attributes', 'email', 'listIds'])
    assert.deepEqual(Object.keys(calls[0].body.attributes).sort(), ['SOURCE', 'SUBSCRIBED_AT'])
  })
})

describe('first name and last name (optional)', () => {
  const withNames = (results, extra = {}, env = ENV) =>
    subscribe(
      env,
      { fetch: makeFetch(results) },
      { email: ADDRESS, source: 'form', day: DAY, ...extra },
    )

  test('FIRSTNAME and LASTNAME go along next to SOURCE and SUBSCRIBED_AT', async () => {
    assert.equal(await withNames([], { firstName: 'Marie-Louise', lastName: "D'Hondt" }), 'ok')
    assert.deepEqual(calls[0].body.attributes, {
      FIRSTNAME: 'Marie-Louise',
      LASTNAME: "D'Hondt",
      SOURCE: 'form',
      SUBSCRIBED_AT: DAY,
    })
  })
  test('only what passes safeName: the rest is left out, never rejected', async () => {
    assert.equal(
      await withNames([], { firstName: 'http://kwaad.example', lastName: 'Jansen' }),
      'ok',
    )
    assert.deepEqual(calls[0].body.attributes, {
      LASTNAME: 'Jansen',
      SOURCE: 'form',
      SUBSCRIBED_AT: DAY,
    })
    calls = []
    assert.equal(await withNames([], { firstName: 42, lastName: null }), 'ok')
    assert.deepEqual(calls[0].body.attributes, { SOURCE: 'form', SUBSCRIBED_AT: DAY })
  })
  test('limits: 60 characters for a first or last name, 80 for a full name in FIRSTNAME (firstnameMax)', async () => {
    await withNames([], { firstName: 'a'.repeat(61), lastName: 'b'.repeat(61) })
    assert.deepEqual(Object.keys(calls[0].body.attributes).sort(), ['SOURCE', 'SUBSCRIBED_AT'])
    calls = []
    await withNames([], { firstName: 'a'.repeat(80), firstnameMax: 80 })
    assert.equal(calls[0].body.attributes.FIRSTNAME.length, 80)
    calls = []
    await withNames([], { firstName: 'a'.repeat(81), firstnameMax: 80 })
    assert.equal(calls[0].body.attributes.FIRSTNAME, undefined)
  })
  test('a full name goes in FIRSTNAME and LASTNAME stays empty (it is never split)', async () => {
    await withNames([], { firstName: 'Anna van der Berg-Jansen', firstnameMax: 80 })
    const a = calls[0].body.attributes
    assert.equal(a.FIRSTNAME, 'Anna van der Berg-Jansen')
    assert.ok(!('LASTNAME' in a))
  })
  test('a missing attribute of our own does not cost the name: first without SOURCE and SUBSCRIBED_AT, then without attributes', async () => {
    const off = await withNames(
      [[400, { code: 'invalid_parameter' }], [400, { code: 'invalid_parameter' }], [201]],
      { firstName: 'Anna', lastName: 'Jansen' },
    )
    assert.equal(off, 'ok')
    assert.equal(calls.length, 3)
    assert.deepEqual(calls[1].body.attributes, { FIRSTNAME: 'Anna', LASTNAME: 'Jansen' })
    assert.equal(calls[2].body.attributes, undefined)
  })
  test('the second step succeeds: the names are in it, the sign-up is ok after two calls', async () => {
    const off = await withNames([[400, { code: 'invalid_parameter' }], [201]], {
      firstName: 'Anna',
    })
    assert.equal(off, 'ok')
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].body.attributes, { FIRSTNAME: 'Anna' })
  })
  test('an invalid address with names: three calls and then permanent', async () => {
    const off = await withNames(
      [
        [400, { code: 'invalid_parameter' }],
        [400, { code: 'invalid_parameter' }],
        [400, { code: 'invalid_parameter' }],
      ],
      { firstName: 'Anna' },
    )
    assert.equal(off, 'permanent')
    assert.equal(calls.length, 3)
  })
  test('an existing address: the PUT has only the list, also with names (the name of the first time stays)', async () => {
    await withNames([[400, { code: 'duplicate_parameter' }], [204]], {
      firstName: 'Anna',
      lastName: 'Jansen',
    })
    assert.deepEqual(calls[1].body, { listIds: [4] })
  })
  test('the names do not end up in a url, a log or the outcome', async () => {
    const off = await withNames([[500]], { firstName: 'Proefnaam', lastName: 'Verzonnen' })
    assert.equal(off, 'delayed')
    for (const a of calls) assert.ok(!a.url.includes('Proefnaam') && !a.url.includes('Verzonnen'))
    assert.deepEqual(logLines, [])
  })
})
