// Tests van de aanmelding voor de nieuwsbrief bij Brevo (worker/brevo.mjs). Brevo is nagebootst: er gaat geen echte
// aanroep weg en er is geen echte sleutel. Alle adressen en sleutels zijn verzonnen.
// Draaien: pnpm test:worker
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { BREVO, brevoEnabled, listId, subscribe } from './brevo.mjs'

const ENV = { BREVO_API_KEY: 'proef-brevo-sleutel', BREVO_LIJST_ID: '4' }
const ADDRESS = 'test@example.org'
const DAY = '2026-11-24'

let calls
let logLines
let origineel

// Nagebootste Brevo: een uitkomst per aanroep, [status, body] of 'netwerk' (gooit) of 'timeout'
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
    if (off === 'netwerk') throw new Error('geen verbinding')
    if (off === 'timeout') throw new DOMException('time-out', 'TimeoutError')
    return new Response(off[1] === undefined ? null : JSON.stringify(off[1]), { status: off[0] })
  }
}
const signUp = (results, env = ENV, source = 'formulier') =>
  subscribe(env, { fetch: makeFetch(results) }, { email: ADDRESS, source, dag: DAY })

beforeEach(() => {
  calls = []
  logLines = []
  origineel = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, origineel))

describe('het lijstnummer en of de nieuwsbrief aan staat', () => {
  test('BREVO_LIJST_ID: een positief geheel getal, anders null', () => {
    assert.equal(listId({ BREVO_LIJST_ID: '4' }), 4)
    assert.equal(listId({ BREVO_LIJST_ID: ' 12 ' }), 12)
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
      assert.equal(listId({ BREVO_LIJST_ID: bad }), null, String(bad))
  })
  test('aan alleen met de sleutel én een geldig lijstnummer', () => {
    assert.equal(brevoEnabled(ENV), true)
    assert.equal(brevoEnabled({ BREVO_LIJST_ID: '4' }), false)
    assert.equal(brevoEnabled({ BREVO_API_KEY: 'x' }), false)
    assert.equal(brevoEnabled({ BREVO_API_KEY: 'x', BREVO_LIJST_ID: 'vier' }), false)
  })
  test('niet geconfigureerd: later, en geen enkele aanroep', async () => {
    for (const env of [
      {},
      { BREVO_LIJST_ID: '4' },
      { BREVO_API_KEY: 'x' },
      { ...ENV, BREVO_LIJST_ID: 'vier' },
    ])
      assert.equal(await signUp([], env), 'later')
    assert.equal(calls.length, 0)
  })
})

describe('een nieuw adres', () => {
  test('één POST met alleen het adres, de lijst en de twee attributen; de sleutel in de kop', async () => {
    assert.equal(await signUp([[201, { id: 21 }]], ENV, 'bladmuziek:hart-van-glas'), 'ok')
    assert.equal(calls.length, 1)
    const [a] = calls
    assert.equal(a.url, 'https://api.brevo.com/v3/contacts')
    assert.equal(a.url, BREVO)
    assert.equal(a.methode, 'POST')
    assert.equal(a.headers['api-key'], 'proef-brevo-sleutel')
    assert.equal(a.headers['content-type'], 'application/json')
    // precies deze velden: geen naam, geen IP-adres, geen blokkade of update-vlag
    assert.deepEqual(a.body, {
      email: ADDRESS,
      listIds: [4],
      attributes: { BRON: 'bladmuziek:hart-van-glas', AANGEMELD_OP: DAY },
    })
  })
  test('zonder opgegeven dag staat de dag van vandaag (Europe/Amsterdam) in AANGEMELD_OP', async () => {
    await subscribe(ENV, { fetch: makeFetch([]) }, { email: ADDRESS, source: 'formulier' })
    assert.match(calls[0].body.attributes.AANGEMELD_OP, /^\d{4}-\d{2}-\d{2}$/)
  })
  test('een lijstnummer uit de variabele gaat als getal mee', async () => {
    await signUp([], { ...ENV, BREVO_LIJST_ID: '17' })
    assert.deepEqual(calls[0].body.listIds, [17])
  })
})

describe('een adres dat al bestaat', () => {
  test('400 duplicate_parameter: een PUT met alleen de lijst, zodat bron en datum van de eerste keer blijven', async () => {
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
  test('het adres staat url-gecodeerd in het pad (plusje, apostrof, schuine streep)', async () => {
    const address = "a+b/c'd@example.org"
    await subscribe(
      ENV,
      { fetch: makeFetch([[400, { code: 'duplicate_parameter' }], [204]]) },
      { email: address, source: 'formulier', dag: DAY },
    )
    assert.equal(calls[1].url, `https://api.brevo.com/v3/contacts/${encodeURIComponent(address)}`)
    assert.ok(!calls[1].url.slice(BREVO.length + 1).includes('/'))
  })
  test('nieuw en bestaand geven dezelfde uitkomst: ok (de bezoeker merkt het verschil niet)', async () => {
    assert.equal(await signUp([[201, { id: 1 }]]), 'ok')
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], [204]]), 'ok')
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], [200]]), 'ok')
  })
  test('emailBlacklisted wordt nooit meegestuurd: wie zich heeft uitgeschreven, wordt niet stilletjes teruggezet', async () => {
    await signUp([[400, { code: 'duplicate_parameter' }], [204]])
    for (const a of calls) {
      assert.ok(!('emailBlacklisted' in a.body))
      assert.ok(!('updateEnabled' in a.body))
      assert.ok(!('unlinkListIds' in a.body))
    }
  })
  test('de PUT mislukt tijdelijk of voorgoed: later of permanent', async () => {
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], [500]]), 'later')
    assert.equal(await signUp([[400, { code: 'duplicate_parameter' }], 'netwerk']), 'later')
    assert.equal(
      await signUp([
        [400, { code: 'duplicate_parameter' }],
        [400, { code: 'invalid_parameter' }],
      ]),
      'permanent',
    )
  })
})

describe('een attribuut dat in Brevo nog niet bestaat', () => {
  test('400 invalid_parameter: één keer opnieuw zonder attributen (een aanmelding wordt nooit tegengehouden)', async () => {
    const off = await signUp([
      [400, { code: 'invalid_parameter', message: 'Invalid attribute' }],
      [201, { id: 3 }],
    ])
    assert.equal(off, 'ok')
    assert.equal(calls.length, 2)
    assert.ok('attributes' in calls[0].body)
    assert.deepEqual(calls[1].body, { email: ADDRESS, listIds: [4] })
  })
  test('ontbrekend attribuut en het adres bestaat al: ook dan komt het adres op de lijst', async () => {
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
  test('een ongeldig adres geeft ook invalid_parameter, ook zonder attributen: permanent, na precies twee aanroepen', async () => {
    const off = await signUp([
      [400, { code: 'invalid_parameter' }],
      [400, { code: 'invalid_parameter' }],
    ])
    assert.equal(off, 'permanent')
    assert.equal(calls.length, 2)
  })
})

describe('als Brevo niet goed antwoordt', () => {
  test('geen verbinding, time-out, 429, 5xx, 401 en 403: later (opnieuw proberen kan slagen)', async () => {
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
      assert.equal(await signUp([off]), 'later', JSON.stringify(off))
  })
  test('een andere 400, 404 of 422: permanent (opnieuw proberen helpt niet)', async () => {
    for (const off of [[400, { code: 'missing_parameter' }], [400], [404], [422]])
      assert.equal(await signUp([off]), 'permanent', JSON.stringify(off))
  })
  test('een antwoord zonder JSON of met onzin: geen uitzondering', async () => {
    const f = async () => new Response('geen json', { status: 400 })
    assert.equal(
      await subscribe(ENV, { fetch: f }, { email: ADDRESS, source: 'formulier', dag: DAY }),
      'permanent',
    )
  })
  test('elke aanroep heeft een time-out (signal), zodat de bezoeker niet te lang wacht', async () => {
    let signal
    const f = async (url, init) => {
      signal = init.signal
      return new Response('{}', { status: 201 })
    }
    await subscribe(ENV, { fetch: f }, { email: ADDRESS, source: 'formulier', dag: DAY })
    assert.ok(signal instanceof AbortSignal)
  })
})

describe('privacy', () => {
  test('de sleutel staat alleen in de kop van de aanroep, nooit in de body, de uitslag of wat er gelogd wordt', async () => {
    for (const off of [[201], [500], 'netwerk', [400, { code: 'duplicate_parameter' }]]) {
      calls = []
      const result = await signUp([off, [204]])
      assert.ok(['ok', 'later', 'permanent'].includes(result))
      for (const a of calls) {
        assert.ok(!JSON.stringify(a.body).includes('proef-brevo-sleutel'))
        assert.ok(!a.url.includes('proef-brevo-sleutel'))
      }
    }
    assert.deepEqual(logLines, [])
  })
  test('alleen e-mail, lijst en de twee attributen: geen naam, geen IP-adres, geen nummer buiten BRON', async () => {
    await signUp([], ENV, 'bladmuziek:spiegel')
    assert.deepEqual(Object.keys(calls[0].body).sort(), ['attributes', 'email', 'listIds'])
    assert.deepEqual(Object.keys(calls[0].body.attributes).sort(), ['AANGEMELD_OP', 'BRON'])
  })
})

describe('voornaam en achternaam (optioneel)', () => {
  const withNames = (results, extra = {}, env = ENV) =>
    subscribe(
      env,
      { fetch: makeFetch(results) },
      { email: ADDRESS, source: 'formulier', dag: DAY, ...extra },
    )

  test('FIRSTNAME en LASTNAME gaan mee naast BRON en AANGEMELD_OP', async () => {
    assert.equal(await withNames([], { voornaam: 'Marie-Louise', achternaam: "D'Hondt" }), 'ok')
    assert.deepEqual(calls[0].body.attributes, {
      FIRSTNAME: 'Marie-Louise',
      LASTNAME: "D'Hondt",
      BRON: 'formulier',
      AANGEMELD_OP: DAY,
    })
  })
  test('alleen wat door veiligeNaam komt: de rest wordt weggelaten, nooit afgewezen', async () => {
    assert.equal(
      await withNames([], { voornaam: 'http://kwaad.example', achternaam: 'Jansen' }),
      'ok',
    )
    assert.deepEqual(calls[0].body.attributes, {
      LASTNAME: 'Jansen',
      BRON: 'formulier',
      AANGEMELD_OP: DAY,
    })
    calls = []
    assert.equal(await withNames([], { voornaam: 42, achternaam: null }), 'ok')
    assert.deepEqual(calls[0].body.attributes, { BRON: 'formulier', AANGEMELD_OP: DAY })
  })
  test('grenzen: 60 tekens voor een voor- of achternaam, 80 voor een volledige naam in FIRSTNAME (voornaamMax)', async () => {
    await withNames([], { voornaam: 'a'.repeat(61), achternaam: 'b'.repeat(61) })
    assert.deepEqual(Object.keys(calls[0].body.attributes).sort(), ['AANGEMELD_OP', 'BRON'])
    calls = []
    await withNames([], { voornaam: 'a'.repeat(80), firstnameMax: 80 })
    assert.equal(calls[0].body.attributes.FIRSTNAME.length, 80)
    calls = []
    await withNames([], { voornaam: 'a'.repeat(81), firstnameMax: 80 })
    assert.equal(calls[0].body.attributes.FIRSTNAME, undefined)
  })
  test('een volledige naam gaat in FIRSTNAME en LASTNAME blijft leeg (er wordt nooit gesplitst)', async () => {
    await withNames([], { voornaam: 'Anna van der Berg-Jansen', firstnameMax: 80 })
    const a = calls[0].body.attributes
    assert.equal(a.FIRSTNAME, 'Anna van der Berg-Jansen')
    assert.ok(!('LASTNAME' in a))
  })
  test('een ontbrekend eigen attribuut kost de naam niet: eerst zonder BRON en AANGEMELD_OP, dan zonder attributen', async () => {
    const off = await withNames(
      [[400, { code: 'invalid_parameter' }], [400, { code: 'invalid_parameter' }], [201]],
      { voornaam: 'Anna', achternaam: 'Jansen' },
    )
    assert.equal(off, 'ok')
    assert.equal(calls.length, 3)
    assert.deepEqual(calls[1].body.attributes, { FIRSTNAME: 'Anna', LASTNAME: 'Jansen' })
    assert.equal(calls[2].body.attributes, undefined)
  })
  test('de tweede stap lukt: de namen staan erin, de aanmelding is ok na twee aanroepen', async () => {
    const off = await withNames([[400, { code: 'invalid_parameter' }], [201]], { voornaam: 'Anna' })
    assert.equal(off, 'ok')
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].body.attributes, { FIRSTNAME: 'Anna' })
  })
  test('een ongeldig adres met namen: drie aanroepen en dan permanent', async () => {
    const off = await withNames(
      [
        [400, { code: 'invalid_parameter' }],
        [400, { code: 'invalid_parameter' }],
        [400, { code: 'invalid_parameter' }],
      ],
      { voornaam: 'Anna' },
    )
    assert.equal(off, 'permanent')
    assert.equal(calls.length, 3)
  })
  test('een bestaand adres: de PUT heeft alleen de lijst, ook met namen (de naam van de eerste keer blijft)', async () => {
    await withNames([[400, { code: 'duplicate_parameter' }], [204]], {
      voornaam: 'Anna',
      achternaam: 'Jansen',
    })
    assert.deepEqual(calls[1].body, { listIds: [4] })
  })
  test('de namen komen niet in een url, een log of de uitslag', async () => {
    const off = await withNames([[500]], { voornaam: 'Proefnaam', achternaam: 'Verzonnen' })
    assert.equal(off, 'later')
    for (const a of calls) assert.ok(!a.url.includes('Proefnaam') && !a.url.includes('Verzonnen'))
    assert.deepEqual(logLines, [])
  })
})
