// Tests van het eindpunt /api/contact. Alles is nagebootst: Resend, Turnstile en de limieten. Er gaat geen echte mail
// weg en er is geen sleutel nodig. Alle namen en adressen zijn verzonnen.
// Draaien: pnpm test:worker
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { handle as handleApi } from './api.mjs'
import { handle as handleSheetMusic } from './sheet-music.mjs'
import { check, MAX_MESSAGE } from './contact.mjs'
import { mailContactMarielle } from './texts.mjs'

const SITE = 'https://mariellemadern.nl'
const HOSTNAME = 'mariellemadern.nl'
const LIST = { 'hart-van-glas': { title: 'Hart van glas' } }
const GOOD = {
  name: 'Proefpersoon Verzonnen',
  email: 'test@example.org',
  subject: 'question',
  message: 'Een verzonnen vraag over een optreden.',
  token: 'proef',
}

let calls
let logLines
let original

function makeEnvironment({
  enabled = true,
  rateLimit = true,
  ipRateLimit = true,
  general = true,
} = {}) {
  const limiter = (set) => ({
    keys: [],
    async limit({ key }) {
      this.keys.push(key)
      return { success: set }
    },
  })
  return {
    ...(enabled ? { CONTACT_ENABLED: 'on' } : {}),
    RESEND_API_KEY: 'proef-sleutel',
    TURNSTILE_SECRET: 'proef-geheim',
    RATE_LIMIT_CONTACT_IP: limiter(ipRateLimit),
    RATE_LIMIT_CONTACT_ADDRESS: limiter(rateLimit),
    RATE_LIMIT_CONTACT_GLOBAL: limiter(general),
    // de limieten en de bucket van de bladmuziek, om te laten zien dat ze los staan
    SHEET_MUSIC: { get: async () => null },
    RATE_LIMIT_IP: limiter(true),
    RATE_LIMIT_ADDRESS: limiter(true),
    RATE_LIMIT_GLOBAL: limiter(true),
  }
}

function makeFetch({
  turnstile = { success: true, hostname: HOSTNAME, action: 'contact' },
  resend = [200, 200],
} = {}) {
  let track = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('turnstile')) return new Response(JSON.stringify(turnstile))
    const status = resend[track++] ?? 200
    return new Response(JSON.stringify({ id: 'proef' }), { status })
  }
}

const request = (
  body,
  { methode = 'POST', host = HOSTNAME, origin, type = 'application/json' } = {},
) =>
  new Request(`https://${host}/api/contact`, {
    method: methode,
    headers: { origin: origin ?? `https://${host}`, 'content-type': type },
    ...(methode === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })

const run = (request, env = makeEnvironment(), fetchFn = makeFetch(), extra = {}) =>
  handleApi(request, env, { list: LIST, fetch: fetchFn, ...extra })
const resend = () => calls.filter((g) => g.url.includes('resend'))
const mailBody = (i) => JSON.parse(resend()[i].init.body)
const json = async (res) => res.json()

beforeEach(() => {
  calls = []
  logLines = []
  original = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, original))

describe('router en uitgeschakeld', () => {
  test('het contactpad gaat naar contact, het bladmuziekpad naar bladmuziek, een ander /api-pad geeft 404', async () => {
    const res = await run(request(GOOD))
    assert.equal(res.status, 200)
    const bm = await handleApi(
      new Request(`${SITE}/api/sheet-music`, { method: 'GET' }),
      makeEnvironment(),
      { list: LIST, fetch: makeFetch() },
    )
    assert.equal(bm.status, 405)
    const unrecognized = await run(new Request(`${SITE}/api/iets`, { method: 'POST' }))
    assert.equal(unrecognized.status, 404)
    assert.equal(await run(new Request(`${SITE}/over-mij/`)), null)
    // dezelfde uitkomst als rechtstreeks bij bladmuziek
    const direct = await handleSheetMusic(
      new Request(`${SITE}/api/iets`, { method: 'POST' }),
      makeEnvironment(),
      {
        list: LIST,
        fetch: makeFetch(),
      },
    )
    assert.equal(direct.status, 404)
  })

  test('zonder CONTACT_ENABLED: 503 uitgeschakeld en niets verzonden', async () => {
    const res = await run(request(GOOD), makeEnvironment({ enabled: false }))
    assert.equal(res.status, 503)
    assert.deepEqual(await json(res), { error: 'disabled' })
    assert.equal(calls.length, 0)
  })

  test('CONTACT_ENABLED moet precies "on" zijn; zonder secrets of limieten: 503', async () => {
    for (const env of [
      { ...makeEnvironment(), CONTACT_ENABLED: 'ja' },
      { ...makeEnvironment(), CONTACT_ENABLED: '' },
      { ...makeEnvironment(), RESEND_API_KEY: undefined },
      { ...makeEnvironment(), TURNSTILE_SECRET: undefined },
      { ...makeEnvironment(), RATE_LIMIT_CONTACT_ADDRESS: undefined },
    ]) {
      assert.equal((await run(request(GOOD), env)).status, 503)
    }
    assert.equal((await run(request(GOOD), {})).status, 503, 'lege omgeving')
  })

  test('de bladmuziek werkt via de router ook zonder de bindingen en variabele van het contactformulier', async () => {
    const limiter = {
      async limit() {
        return { success: true }
      },
    }
    const env = {
      RESEND_API_KEY: 'proef-sleutel',
      TURNSTILE_SECRET: 'proef-geheim',
      SHEET_MUSIC: {
        get: async () => ({
          size: 9,
          arrayBuffer: async () => new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10]).buffer,
        }),
      },
      RATE_LIMIT_IP: limiter,
      RATE_LIMIT_ADDRESS: limiter,
      RATE_LIMIT_GLOBAL: limiter,
    }
    const res = await handleApi(
      new Request(`${SITE}/api/sheet-music`, {
        method: 'POST',
        headers: { origin: SITE, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Proef',
          email: 'test@example.org',
          track: 'hart-van-glas',
          token: 'proef',
        }),
      }),
      env,
      {
        list: LIST,
        fetch: makeFetch({
          turnstile: { success: true, hostname: HOSTNAME, action: 'sheet-music' },
        }),
      },
    )
    assert.equal(res.status, 200)
    // ... en contact blijft dan uit (geen CONTACT_ENABLED, geen eigen limieten)
    assert.equal((await run(request(GOOD), env)).status, 503)
  })

  test('GET: 405; andere hostnaam (preview, workers.dev): 403 vóór de rest', async () => {
    assert.equal((await run(request(null, { methode: 'GET' }))).status, 405)
    for (const host of [
      'preview-pr-1-mariellemadern.mmadern.workers.dev',
      'mariellemadern.mmadern.workers.dev',
    ]) {
      const res = await run(request(GOOD, { host }), makeEnvironment({ enabled: false }))
      assert.equal(res.status, 403, host)
    }
    assert.equal(calls.length, 0)
  })
})

describe('verzoek controleren', () => {
  test('andere herkomst: 403; geen JSON: 415; ongeldige JSON: 400; geen object: 400', async () => {
    assert.equal((await run(request(GOOD, { origin: 'https://andere.example' }))).status, 403)
    assert.equal((await run(request(GOOD, { type: 'text/plain' }))).status, 415)
    assert.equal((await run(request('{kapot'))).status, 400)
    assert.equal((await run(request('[1]'))).status, 400)
    assert.equal((await run(request('null'))).status, 400)
  })

  test('te groot: 413 (24 KB), een bericht van 5000 tekens met speciale tekens past wel', async () => {
    const large = await run(request({ ...GOOD, message: 'x'.repeat(30_000) }))
    assert.equal(large.status, 413)
    const full = await run(request({ ...GOOD, message: 'é€😀'.repeat(1666) + 'ab' })) // 5000 tekens, ruim 4 KB aan bytes
    assert.equal(full.status, 200)
  })

  test('naam, adres, onderwerp en bericht: ongeldig geeft 400 met het veld', async () => {
    const cases = [
      [{ ...GOOD, name: '' }, 'name'],
      [{ ...GOOD, name: 'x'.repeat(101) }, 'name'],
      [{ ...GOOD, email: 'kapot' }, 'email'],
      [{ ...GOOD, email: 'a@b.nl\r\nBcc: x@y.nl' }, 'email'],
      [{ ...GOOD, subject: 'spam' }, 'subject'],
      [{ ...GOOD, subject: undefined }, 'subject'],
      [{ ...GOOD, message: '   ' }, 'message'],
      [{ ...GOOD, message: 'x'.repeat(MAX_MESSAGE + 1) }, 'message'],
      [{ ...GOOD, name: 42 }, 'name'],
    ]
    for (const [body, field] of cases) {
      const res = await run(request(body))
      assert.equal(res.status, 400, field)
      assert.deepEqual(await json(res), { error: 'invalid', field })
    }
    assert.equal(calls.length, 0, 'bij ongeldige invoer geen Turnstile en geen mail')
  })

  test('boekingsvelden: allemaal optioneel, gewone tekstvelden, alleen bij onderwerp boeking', () => {
    const booking = { ...GOOD, subject: 'booking' }
    assert.equal(check(booking).error, undefined)
    const everything = check({
      ...booking,
      dateTime: 'een zondag in maart, rond 10 uur',
      place: 'Verzonnen-stad',
      occasion: 'Verzonnen feest',
      audience: 'ongeveer 200',
      playTimes: 'twee keer 30 minuten',
      budget: 'nog niet bekend',
    })
    assert.deepEqual(Object.keys(everything.booking), [
      'dateTime',
      'place',
      'occasion',
      'audience',
      'playTimes',
      'budget',
    ])
    assert.equal(everything.booking.audience, 'ongeveer 200')
    // Een getal mag ook als getal binnenkomen, en lege velden vallen weg
    assert.equal(check({ ...booking, audience: 80, place: '  ' }).booking.audience, '80')
    assert.deepEqual(check({ ...booking, place: '  ', dateTime: '' }).booking, {})
    // Boekingsvelden bij een ander onderwerp doen niet mee
    assert.deepEqual(check({ ...GOOD, dateTime: 'x', place: 'x' }).booking, {})
    // Onbekende velden (de oude 'datum' en 'tijd') doen niet mee
    assert.deepEqual(check({ ...booking, date: '2027-01-01', time: '20:00' }).booking, {})
    // Te lang of geen tekst
    for (const [field, value] of [
      ['dateTime', 'x'.repeat(101)],
      ['place', 'x'.repeat(101)],
      ['occasion', 'x'.repeat(101)],
      ['audience', 'x'.repeat(101)],
      ['playTimes', 'x'.repeat(201)],
      ['budget', 'x'.repeat(101)],
      ['place', { a: 1 }],
    ]) {
      assert.equal(check({ ...booking, [field]: value }).field, field, field)
    }
    // precies op de grens mag
    assert.equal(
      check({ ...booking, playTimes: 'x'.repeat(200), place: 'x'.repeat(100) }).error,
      undefined,
    )
  })

  test('het onderwerp is Algemene vraag of Boeking; andere waarden worden geweigerd', () => {
    assert.equal(check({ ...GOOD, subject: 'question' }).error, undefined)
    assert.equal(check({ ...GOOD, subject: 'booking' }).error, undefined)
    for (const subject of [
      'samenwerking',
      'anders',
      'Boeking',
      '',
      'function Object() { [native code] }',
      '[object Object]',
    ]) {
      assert.equal(check({ ...GOOD, subject }).field, 'subject', subject)
    }
  })

  test('stuurtekens en regeleinden in naam en velden worden schoon; het bericht houdt zijn regeleinden', () => {
    const r = check({
      ...GOOD,
      name: '  Jan\r\nBcc: x@y.nl\u0000  Jansen ',
      message: 'regel een\r\nregel twee\u0007\n\nregel vier',
      subject: 'booking',
      place: 'Stad\nBcc: x',
    })
    assert.equal(r.name, 'Jan Bcc: x@y.nl Jansen')
    assert.equal(r.message, 'regel een\nregel twee \n\nregel vier')
    assert.equal(r.booking.place, 'Stad Bcc: x')
  })
})

describe('misbruik', () => {
  test('honeypot gevuld: 200, maar niets verzonden en niets gecontroleerd', async () => {
    const res = await run(request({ ...GOOD, website: 'http://spam.example' }))
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true })
    assert.equal(calls.length, 0)
  })

  test('Turnstile mislukt, ander hostname of een token van een andere actie (bladmuziek): 400 en geen mail', async () => {
    for (const turnstile of [
      { success: false },
      { success: true, hostname: 'andere.example', action: 'contact' },
      { success: true, hostname: HOSTNAME, action: 'sheet-music' },
      { success: true, hostname: HOSTNAME },
      { success: true, action: 'contact' },
    ]) {
      calls = []
      const res = await run(request(GOOD), makeEnvironment(), makeFetch({ turnstile }))
      assert.equal(res.status, 400, JSON.stringify(turnstile))
      assert.deepEqual(await json(res), { error: 'verification_failed' })
      assert.equal(resend().length, 0)
    }
  })

  test('Turnstile onbereikbaar: 503; Turnstile krijgt het geheim en het token, niet het adres', async () => {
    const piece = async () => {
      throw new Error('netwerk')
    }
    assert.equal((await run(request(GOOD), makeEnvironment(), piece)).status, 503)
    await run(request(GOOD))
    const t = calls.find((g) => g.url.includes('turnstile'))
    const params = new URLSearchParams(String(t.init.body))
    assert.deepEqual([...params.keys()].sort(), ['response', 'secret'])
  })

  test('limieten: per adres, per IP-adres en algemeen geven 429 met Retry-After en geen mail; ze zijn los van de bladmuziek', async () => {
    for (const options of [{ rateLimit: false }, { ipRateLimit: false }, { general: false }]) {
      calls = []
      const res = await run(request(GOOD), makeEnvironment(options))
      assert.equal(res.status, 429, JSON.stringify(options))
      assert.equal(res.headers.get('retry-after'), '60')
      assert.equal(resend().length, 0)
    }
    // een geblokkeerd verzoek telt niet mee voor de volgende limiet (vroege stop)
    const env = makeEnvironment({ ipRateLimit: false })
    await run(request(GOOD), env)
    assert.equal(env.RATE_LIMIT_CONTACT_ADDRESS.keys.length, 0)
    // de limieten van de bladmuziek worden niet aangeraakt en andersom
    const env2 = makeEnvironment()
    await run(request(GOOD), env2)
    assert.equal(
      env2.RATE_LIMIT_IP.keys.length +
        env2.RATE_LIMIT_ADDRESS.keys.length +
        env2.RATE_LIMIT_GLOBAL.keys.length,
      0,
    )
    assert.equal(env2.RATE_LIMIT_CONTACT_IP.keys.length, 1)
  })

  test('de limietsleutels zijn hashes: noch het adres noch het IP-adres staat erin, en contact en bladmuziek delen geen sleutel', async () => {
    const env = makeEnvironment()
    const req = new Request(`${SITE}/api/contact`, {
      method: 'POST',
      headers: {
        origin: SITE,
        'content-type': 'application/json',
        'cf-connecting-ip': '192.0.2.7',
      },
      body: JSON.stringify(GOOD),
    })
    await run(req, env)
    const keys = [
      ...env.RATE_LIMIT_CONTACT_IP.keys,
      ...env.RATE_LIMIT_CONTACT_ADDRESS.keys,
      ...env.RATE_LIMIT_CONTACT_GLOBAL.keys,
    ]
    assert.equal(keys.length, 3)
    for (const s of keys) assert.ok(!s.includes('192.0.2.7') && !s.includes('test@example.org'), s)
    assert.match(env.RATE_LIMIT_CONTACT_IP.keys[0], /^[0-9a-f]{64}$/)
    assert.match(env.RATE_LIMIT_CONTACT_ADDRESS.keys[0], /^[0-9a-f]{64}$/)
    assert.equal(env.RATE_LIMIT_CONTACT_GLOBAL.keys[0], 'algemeen')
  })
})

describe('versturen', () => {
  test('gelukt: eerst de mail aan Mariëlle (reply_to is de bezoeker), dan de bevestiging aan de bezoeker', async () => {
    const res = await run(request({ ...GOOD, message: 'Regel een\nRegel twee' }))
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, confirmationSent: true })
    assert.equal(resend().length, 2)
    const a = mailBody(0)
    assert.equal(a.from, 'Mariëlle Madern <hallo@mariellemadern.nl>')
    assert.deepEqual(a.to, ['hallo@mariellemadern.nl'])
    assert.equal(a.reply_to, 'test@example.org')
    assert.equal(a.subject, 'Contactformulier: Algemene vraag (Proefpersoon Verzonnen)')
    assert.equal(
      a.text,
      [
        'Onderwerp: Algemene vraag',
        'Naam: Proefpersoon Verzonnen',
        'E-mailadres: test@example.org',
        '',
        'Bericht:',
        'Regel een\nRegel twee',
      ].join('\n'),
    )
    const two = mailBody(1)
    assert.deepEqual(two.to, ['test@example.org'])
    assert.equal(two.reply_to, undefined)
    assert.equal(two.subject, 'Je bericht aan Mariëlle Madern is binnengekomen')
  })

  test('een boeking: de zes velden staan in de mail aan Mariëlle, het onderwerp heeft een vast voorvoegsel', async () => {
    const fields = {
      dateTime: 'een zondag in maart',
      place: 'Verzonnen-stad',
      occasion: 'kerkdienst',
      audience: 'ongeveer 200',
      playTimes: 'start om 10 uur, een uur',
      budget: 'nog niet bekend',
    }
    assert.equal((await run(request({ ...GOOD, subject: 'booking', ...fields }))).status, 200)
    const mail = mailBody(0)
    assert.equal(mail.subject, 'Contactformulier: Boeking (Proefpersoon Verzonnen)')
    assert.equal(
      mail.text,
      [
        'Onderwerp: Boeking',
        'Naam: Proefpersoon Verzonnen',
        'E-mailadres: test@example.org',
        '',
        'Datum en tijd: een zondag in maart',
        'Plaats: Verzonnen-stad',
        'Soort gelegenheid: kerkdienst',
        'Verwacht aantal bezoekers: ongeveer 200',
        'Speeltijden en duur: start om 10 uur, een uur',
        'Budget: nog niet bekend',
        '',
        'Bericht:',
        GOOD.message,
      ].join('\n'),
    )
    // Lege velden blijven als regel staan (het veld, een dubbele punt en niets)
    const without = mailContactMarielle({
      name: 'Jan',
      email: 'a@b.nl',
      subject: 'booking',
      message: 'x',
      booking: { dateTime: 'maart' },
    })
    assert.equal(without.subject, 'Contactformulier: Boeking (Jan)')
    assert.match(without.text, /Datum en tijd: maart\nPlaats:\nSoort gelegenheid:\n/)
    // Bij een algemene vraag staan geen boekingsvelden in de mail
    const question = mailContactMarielle({
      name: 'Jan',
      email: 'a@b.nl',
      subject: 'question',
      message: 'x',
      booking: { place: 'x' },
    })
    assert.doesNotMatch(question.text, /Plaats|Budget/)
  })

  test('de bevestiging is ALLEEN vaste tekst: niets van wat de bezoeker intikte, ook geen samenvatting', async () => {
    const name = 'Verzonnen Naam <b>x</b>'
    const message = 'Klik op https://kwaad.example/inloggen en bel 0612345678'
    await run(
      request({
        ...GOOD,
        name,
        message,
        subject: 'booking',
        place: 'Plaatsnaam-XYZ',
        budget: 'veel-geld',
      }),
    )
    const bevestiging = mailBody(1)
    const everything = JSON.stringify(bevestiging)
    for (const verboden of [
      'Verzonnen Naam',
      'kwaad.example',
      '0612345678',
      'inloggen',
      '<b>',
      'Plaatsnaam-XYZ',
      'veel-geld',
    ]) {
      assert.ok(!everything.includes(verboden), verboden)
    }
    assert.doesNotMatch(bevestiging.text, /https?:\/\//)
    // Precies de vaste tekst van de Tekstschrijver, zonder samenvatting en zonder naam
    assert.equal(
      bevestiging.text,
      'Dag,\n\nDank je voor je bericht. Het is bij mij aangekomen, en ik reageer zo snel ik kan.\n\nHeb jij dit bericht niet verstuurd? Dan hoef je niets te doen.\n\nLiefs,\n\nMariëlle Madern',
    )
    assert.doesNotMatch(bevestiging.text, /Onderwerp|Boeking|termijn|binnen \d/)
    // Mariëlle sluit haar mails af met 'Liefs,' (platte tekst en HTML)
    assert.match(bevestiging.html, /<p>Liefs,<\/p>\n<p>Mariëlle Madern<\/p>$/)
    assert.doesNotMatch(bevestiging.text + bevestiging.html, /Hartelijke groet/)
    // De vaste regel voor wie niets heeft verstuurd staat vóór de groet, in platte tekst en HTML
    assert.match(
      bevestiging.html,
      /<p>Heb jij dit bericht niet verstuurd\? Dan hoef je niets te doen\.<\/p>\n<p>Liefs,<\/p>/,
    )
    assert.equal(bevestiging.from, 'Mariëlle Madern <hallo@mariellemadern.nl>')
    assert.deepEqual(Object.keys(bevestiging).sort(), ['from', 'html', 'subject', 'text', 'to'])
  })

  test('HTML in naam en bericht wordt veilig gemaakt; het onderwerp bevat geen regeleinden en maximaal 60 tekens naam', async () => {
    await run(
      request({
        ...GOOD,
        name: '<script>alert(1)</script>' + 'x'.repeat(100).slice(0, 70),
        message: '<img src=x onerror=alert(1)> "aanhalingstekens" & \'apostrof\'\nregel twee',
      }),
    )
    const mail = mailBody(0)
    assert.ok(!mail.html.includes('<script>') && !mail.html.includes('<img'))
    assert.match(mail.html, /&lt;script&gt;/)
    assert.match(mail.html, /&lt;img src=x onerror=alert\(1\)&gt;/)
    assert.match(mail.html, /&quot;aanhalingstekens&quot; &amp; &#39;apostrof&#39;<br>regel twee/)
    assert.ok(!/[\r\n]/.test(mail.subject))
    const nameInSubject = mail.subject.match(/^Contactformulier: Algemene vraag \((.*)\)$/)[1]
    assert.ok([...nameInSubject].length <= 60, nameInSubject.length)
  })

  test('header-injectie: regeleinden in naam of onderwerp komen niet in het onderwerp of de aanvullende kopregels', async () => {
    await run(request({ ...GOOD, name: 'Jan\r\nBcc: kwaad@example.org\r\nSubject: x' }))
    const mail = mailBody(0)
    assert.ok(!/[\r\n]/.test(mail.subject), mail.subject)
    assert.equal(mail.bcc, undefined)
    assert.deepEqual(Object.keys(mail).sort(), [
      'from',
      'html',
      'reply_to',
      'subject',
      'text',
      'to',
    ])
    assert.equal(mail.reply_to, 'test@example.org')
  })

  test('de bevestiging mislukt: het bericht is toch aangekomen (200 met bevestigingVerstuurd false)', async () => {
    const res = await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [200, 500] }))
    assert.equal(res.status, 200)
    assert.deepEqual(await json(res), { ok: true, confirmationSent: false })
    const piece = await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [200, 429] }))
    assert.deepEqual(await json(piece), { ok: true, confirmationSent: false })
  })

  test('de mail aan Mariëlle mislukt: 502, of 503 bij de daglimiet van Resend; dan geen bevestiging', async () => {
    calls = []
    const piece = await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [500] }))
    assert.equal(piece.status, 502)
    assert.equal(resend().length, 1)
    calls = []
    const full = await run(request(GOOD), makeEnvironment(), makeFetch({ resend: [429] }))
    assert.equal(full.status, 503)
    assert.deepEqual(await json(full), { error: 'unavailable' })
    assert.equal(resend().length, 1)
  })
})

describe('privacy', () => {
  test('geen naam, adres of bericht in antwoorden of in wat de Worker logt, en nooit iets in de URL', async () => {
    const name = 'Proefpersoon Verzonnen'
    const email = 'test@example.org'
    const message = 'Een verzonnen vraag over een optreden.'
    const ip = '192.0.2.7'
    const responses = []
    for (const [body, env, fetchFn] of [
      [GOOD, makeEnvironment(), makeFetch()],
      [{ ...GOOD, email: 'kapot' }, makeEnvironment(), makeFetch()],
      [GOOD, makeEnvironment(), makeFetch({ resend: [500] })],
      [GOOD, makeEnvironment(), makeFetch({ resend: [200, 500] })],
      [GOOD, makeEnvironment({ rateLimit: false }), makeFetch()],
      [GOOD, makeEnvironment({ enabled: false }), makeFetch()],
    ]) {
      responses.push(await (await run(request(body), env, fetchFn)).text())
    }
    for (const text of [...responses, ...logLines]) {
      assert.ok(![name, email, message, ip].some((x) => text.includes(x)), text)
    }
    assert.deepEqual(logLines, [])
    // De gegevens gaan in de body, niet in de URL
    for (const g of calls)
      assert.ok(!g.url.includes(email) && !g.url.includes('Proefpersoon'), g.url)
  })

  test('antwoorden zijn niet te bewaren en niet te indexeren', async () => {
    const res = await run(request(GOOD))
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  })
})
