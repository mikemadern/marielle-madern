// Tests of the core of measuring (app/analytics/core.ts): the choice, the host check, the location that goes to GA4 and
// the deleting of cookies. Runs with `pnpm test:app` and in `pnpm generate`. Only made-up test data.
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

test('the measurement id is that of the property of the old site', () => {
  assert.equal(ANALYTICS_ID, 'G-BGT61CLPN3')
})

test('readConsent: a valid choice is read, a missing or broken one never counts as yes', () => {
  assert.deepEqual(readConsent(consentText('ja', NOW), NOW), { ga: 'ja', t: NOW })
  assert.deepEqual(readConsent(consentText('nee', NOW), NOW), { ga: 'nee', t: NOW })
  for (const bad of [null, undefined, '', 'ja', 'true', '{', '[]', 'null', '1', '{"ga":"ja"}']) {
    assert.equal(readConsent(bad, NOW), null, `no choice for ${JSON.stringify(bad)}`)
  }
})

test('readConsent: another version, unknown value, wrong type', () => {
  assert.equal(readConsent('{"v":3,"ga":"ja","t":' + NOW + '}', NOW), null)
  assert.equal(
    readConsent('{"v":1,"ga":"ja","t":' + NOW + '}', NOW),
    null,
    'a choice from before the banner (v1) does not count',
  )
  assert.equal(readConsent('{"v":2,"ga":"misschien","t":' + NOW + '}', NOW), null)
  assert.equal(readConsent('{"v":2,"ga":true,"t":' + NOW + '}', NOW), null)
  assert.equal(readConsent('{"v":2,"ga":"ja","t":"nu"}', NOW), null)
  assert.equal(readConsent('{"v":2,"ga":"ja","t":null}', NOW), null)
})

test('readConsent: expires after 12 months, invalid from the future', () => {
  const old = consentText('ja', NOW - CONSENT_VALID_MS + 1000)
  assert.equal(readConsent(old, NOW)?.ga, 'ja', 'just within the term')
  const expired = consentText('ja', NOW - CONSENT_VALID_MS - 1000)
  assert.equal(readConsent(expired, NOW), null, 'just outside: the banner asks again')
  assert.equal(
    readConsent(consentText('ja', NOW + 3 * 24 * 3600 * 1000), NOW),
    null,
    'from the future',
  )
})

test('consentText contains only the version, yes or no and a time (no id, no personal data)', () => {
  const o = JSON.parse(consentText('ja', NOW))
  assert.deepEqual(Object.keys(o).sort(), ['ga', 't', 'v'])
})

test('hostAllowed: exact, lower case, not part of a name, never workers.dev', () => {
  const list = 'mariellemadern.nl, www.mariellemadern.nl'
  assert.ok(hostAllowed('mariellemadern.nl', list))
  assert.ok(hostAllowed('WWW.MarielleMadern.nl', list))
  assert.ok(!hostAllowed('preview-pr-1-mariellemadern.account.workers.dev', list))
  assert.ok(
    !hostAllowed('new.mariellemadern.nl', list),
    'nothing is measured on another subdomain, such as the former test address new.',
  )
  assert.ok(!hostAllowed('mariellemadern.account.workers.dev', list))
  assert.ok(!hostAllowed('evilmariellemadern.nl', list))
  assert.ok(!hostAllowed('mariellemadern.nl.evil.com', list))
  assert.ok(!hostAllowed('', list))
  assert.ok(!hostAllowed('mariellemadern.nl', ''))
  assert.ok(hostAllowed('localhost', 'localhost'), 'for a trial build')
})

test('pageLocation: no hash, no query string except utm', () => {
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

test('pathOf: a hash or another utm is not a new page', () => {
  assert.equal(pathOf(pageLocation('https://mariellemadern.nl/contact/#x')), '/contact/')
  assert.equal(pathOf(pageLocation('https://mariellemadern.nl/contact/?utm_source=a')), '/contact/')
  assert.notEqual(
    pathOf('https://mariellemadern.nl/'),
    pathOf('https://mariellemadern.nl/contact/'),
  )
})

test('cleanReferrer: only origin and path', () => {
  assert.equal(
    cleanReferrer('https://www.google.com/search?q=geheim&x=1#y'),
    'https://www.google.com/search',
  )
  assert.equal(cleanReferrer(''), '')
  assert.equal(cleanReferrer('geen url'), '')
})

test('gaCookieNames: _ga and _ga_* and nothing else', () => {
  const cookies =
    '_ga=GA1.1.1.2; _ga_BGT61CLPN3=GS2.1.s1; _gid=x; ga=1; mm_ander=2; _gat_x=1;_ga_ZZZ=3'
  assert.deepEqual(gaCookieNames(cookies), ['_ga', '_ga_BGT61CLPN3', '_ga_ZZZ'])
  assert.deepEqual(gaCookieNames(''), [])
  assert.deepEqual(gaCookieNames('anders=1'), [])
})

test('domainCandidates: the host and every parent domain with two parts', () => {
  assert.deepEqual(domainCandidates('www.mariellemadern.nl'), [
    'www.mariellemadern.nl',
    'mariellemadern.nl',
  ])
  assert.deepEqual(domainCandidates('mariellemadern.nl'), ['mariellemadern.nl'])
  assert.deepEqual(domainCandidates('localhost'), [])
  assert.deepEqual(domainCandidates('127.0.0.1'), [])
})

test('deleteText: expired, path and optional domain', () => {
  assert.equal(deleteText('_ga'), '_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/')
  assert.ok(deleteText('_ga', 'mariellemadern.nl').endsWith('; domain=mariellemadern.nl'))
})
