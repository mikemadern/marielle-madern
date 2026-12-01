// Tests van de kern van het meten (app/utils/meten-kern.ts): de keuze, de hostcontrole, de locatie die naar GA4 gaat en
// het wissen van cookies. Draait met `pnpm test:app` en in `pnpm generate`. Alleen verzonnen testgegevens.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CONSENT_VALID_MS,
  ANALYTICS_ID,
  domainCandidates,
  gaCookieNames,
  hostAllowed,
  consentText,
  readConsent,
  pathOf,
  pageLocation,
  cleanReferrer,
  deleteText,
} from '../app/analytics/core.ts'

const NOW = Date.UTC(2026, 10, 29, 12, 0, 0)

test('het meetid is dat van de property van de oude site', () => {
  assert.equal(ANALYTICS_ID, 'G-BGT61CLPN3')
})

test('leesKeuze: een geldige keuze wordt gelezen, een ontbrekende of kapotte nooit als ja', () => {
  assert.deepEqual(readConsent(consentText('ja', NOW), NOW), { ga: 'ja', t: NOW })
  assert.deepEqual(readConsent(consentText('nee', NOW), NOW), { ga: 'nee', t: NOW })
  for (const bad of [null, undefined, '', 'ja', 'true', '{', '[]', 'null', '1', '{"ga":"ja"}']) {
    assert.equal(readConsent(bad, NOW), null, `geen keuze bij ${JSON.stringify(bad)}`)
  }
})

test('leesKeuze: andere versie, onbekende waarde, verkeerd type', () => {
  assert.equal(readConsent('{"v":3,"ga":"ja","t":' + NOW + '}', NOW), null)
  assert.equal(
    readConsent('{"v":1,"ga":"ja","t":' + NOW + '}', NOW),
    null,
    'een keuze van vóór de banner (v1) geldt niet',
  )
  assert.equal(readConsent('{"v":2,"ga":"misschien","t":' + NOW + '}', NOW), null)
  assert.equal(readConsent('{"v":2,"ga":true,"t":' + NOW + '}', NOW), null)
  assert.equal(readConsent('{"v":2,"ga":"ja","t":"nu"}', NOW), null)
  assert.equal(readConsent('{"v":2,"ga":"ja","t":null}', NOW), null)
})

test('leesKeuze: na 12 maanden verlopen, uit de toekomst ongeldig', () => {
  const old = consentText('ja', NOW - CONSENT_VALID_MS + 1000)
  assert.equal(readConsent(old, NOW)?.ga, 'ja', 'net binnen de termijn')
  const expired = consentText('ja', NOW - CONSENT_VALID_MS - 1000)
  assert.equal(readConsent(expired, NOW), null, 'net erbuiten: de banner vraagt opnieuw')
  assert.equal(
    readConsent(consentText('ja', NOW + 3 * 24 * 3600 * 1000), NOW),
    null,
    'uit de toekomst',
  )
})

test('keuzeTekst bevat alleen de versie, ja of nee en een tijdstip (geen id, geen persoonsgegeven)', () => {
  const o = JSON.parse(consentText('ja', NOW))
  assert.deepEqual(Object.keys(o).sort(), ['ga', 't', 'v'])
})

test('hostToegestaan: exact, kleine letters, geen deel van een naam, nooit workers.dev', () => {
  const list = 'mariellemadern.nl, www.mariellemadern.nl'
  assert.ok(hostAllowed('mariellemadern.nl', list))
  assert.ok(hostAllowed('WWW.MarielleMadern.nl', list))
  assert.ok(!hostAllowed('preview-pr-1-mariellemadern.account.workers.dev', list))
  assert.ok(
    !hostAllowed('new.mariellemadern.nl', list),
    'nothing is measured on the test address new.',
  )
  assert.ok(!hostAllowed('mariellemadern.account.workers.dev', list))
  assert.ok(!hostAllowed('evilmariellemadern.nl', list))
  assert.ok(!hostAllowed('mariellemadern.nl.evil.com', list))
  assert.ok(!hostAllowed('', list))
  assert.ok(!hostAllowed('mariellemadern.nl', ''))
  assert.ok(hostAllowed('localhost', 'localhost'), 'voor een proefbouw')
})

test('paginaLocatie: geen hash, geen querystring behalve utm', () => {
  assert.equal(
    pageLocation('https://mariellemadern.nl/contact/'),
    'https://mariellemadern.nl/contact/',
  )
  assert.equal(
    pageLocation('https://mariellemadern.nl/over-de-muziek/spiegel/#bladmuziek'),
    'https://mariellemadern.nl/over-de-muziek/spiegel/',
  )
  assert.equal(
    pageLocation(
      'https://mariellemadern.nl/contact/?naam=Test&mail=test%40voorbeeld.nl&bericht=hoi',
    ),
    'https://mariellemadern.nl/contact/',
  )
  assert.equal(
    pageLocation(
      'https://mariellemadern.nl/?utm_source=nieuwsbrief&utm_medium=mail&fbclid=abc&email=x%40y.nl#top',
    ),
    'https://mariellemadern.nl/?utm_source=nieuwsbrief&utm_medium=mail',
  )
  assert.equal(pageLocation('https://mariellemadern.nl/?utm_source='), 'https://mariellemadern.nl/')
  assert.ok(pageLocation('https://mariellemadern.nl/?utm_campaign=' + 'a'.repeat(500)).length < 200)
})

test('padVan: een hash of een andere utm is geen nieuwe pagina', () => {
  assert.equal(pathOf(pageLocation('https://mariellemadern.nl/contact/#x')), '/contact/')
  assert.equal(pathOf(pageLocation('https://mariellemadern.nl/contact/?utm_source=a')), '/contact/')
  assert.notEqual(
    pathOf('https://mariellemadern.nl/'),
    pathOf('https://mariellemadern.nl/contact/'),
  )
})

test('schoneVerwijzer: alleen oorsprong en pad', () => {
  assert.equal(
    cleanReferrer('https://www.google.com/search?q=geheim&x=1#y'),
    'https://www.google.com/search',
  )
  assert.equal(cleanReferrer(''), '')
  assert.equal(cleanReferrer('geen url'), '')
})

test('gaCookieNamen: _ga en _ga_* en niets anders', () => {
  const cookies =
    '_ga=GA1.1.1.2; _ga_BGT61CLPN3=GS2.1.s1; _gid=x; ga=1; mm_ander=2; _gat_x=1;_ga_ZZZ=3'
  assert.deepEqual(gaCookieNames(cookies), ['_ga', '_ga_BGT61CLPN3', '_ga_ZZZ'])
  assert.deepEqual(gaCookieNames(''), [])
  assert.deepEqual(gaCookieNames('anders=1'), [])
})

test('domeinKandidaten: de host en elk bovenliggend domein met twee delen', () => {
  assert.deepEqual(domainCandidates('www.mariellemadern.nl'), [
    'www.mariellemadern.nl',
    'mariellemadern.nl',
  ])
  assert.deepEqual(domainCandidates('mariellemadern.nl'), ['mariellemadern.nl'])
  assert.deepEqual(domainCandidates('localhost'), [])
  assert.deepEqual(domainCandidates('127.0.0.1'), [])
})

test('wisTekst: verlopen, pad en optioneel domein', () => {
  assert.equal(deleteText('_ga'), '_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/')
  assert.ok(deleteText('_ga', 'mariellemadern.nl').endsWith('; domain=mariellemadern.nl'))
})
