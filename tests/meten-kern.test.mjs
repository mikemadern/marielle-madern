// Tests van de kern van het meten (app/utils/meten-kern.ts): de keuze, de hostcontrole, de locatie die naar GA4 gaat en
// het wissen van cookies. Draait met `pnpm test:app` en in `pnpm generate`. Alleen verzonnen testgegevens.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  KEUZE_GELDIG_MS,
  METEN_ID,
  domeinKandidaten,
  gaCookieNamen,
  hostToegestaan,
  keuzeTekst,
  leesKeuze,
  padVan,
  paginaLocatie,
  schoneVerwijzer,
  wisTekst,
} from '../app/meten/kern.ts'

const NU = Date.UTC(2026, 10, 29, 12, 0, 0)

test('het meetid is dat van de property van de oude site', () => {
  assert.equal(METEN_ID, 'G-BGT61CLPN3')
})

test('leesKeuze: een geldige keuze wordt gelezen, een ontbrekende of kapotte nooit als ja', () => {
  assert.deepEqual(leesKeuze(keuzeTekst('ja', NU), NU), { ga: 'ja', t: NU })
  assert.deepEqual(leesKeuze(keuzeTekst('nee', NU), NU), { ga: 'nee', t: NU })
  for (const slecht of [null, undefined, '', 'ja', 'true', '{', '[]', 'null', '1', '{"ga":"ja"}']) {
    assert.equal(leesKeuze(slecht, NU), null, `geen keuze bij ${JSON.stringify(slecht)}`)
  }
})

test('leesKeuze: andere versie, onbekende waarde, verkeerd type', () => {
  assert.equal(leesKeuze('{"v":3,"ga":"ja","t":' + NU + '}', NU), null)
  assert.equal(
    leesKeuze('{"v":1,"ga":"ja","t":' + NU + '}', NU),
    null,
    'een keuze van vóór de banner (v1) geldt niet',
  )
  assert.equal(leesKeuze('{"v":2,"ga":"misschien","t":' + NU + '}', NU), null)
  assert.equal(leesKeuze('{"v":2,"ga":true,"t":' + NU + '}', NU), null)
  assert.equal(leesKeuze('{"v":2,"ga":"ja","t":"nu"}', NU), null)
  assert.equal(leesKeuze('{"v":2,"ga":"ja","t":null}', NU), null)
})

test('leesKeuze: na 12 maanden verlopen, uit de toekomst ongeldig', () => {
  const oud = keuzeTekst('ja', NU - KEUZE_GELDIG_MS + 1000)
  assert.equal(leesKeuze(oud, NU)?.ga, 'ja', 'net binnen de termijn')
  const verlopen = keuzeTekst('ja', NU - KEUZE_GELDIG_MS - 1000)
  assert.equal(leesKeuze(verlopen, NU), null, 'net erbuiten: de banner vraagt opnieuw')
  assert.equal(leesKeuze(keuzeTekst('ja', NU + 3 * 24 * 3600 * 1000), NU), null, 'uit de toekomst')
})

test('keuzeTekst bevat alleen de versie, ja of nee en een tijdstip (geen id, geen persoonsgegeven)', () => {
  const o = JSON.parse(keuzeTekst('ja', NU))
  assert.deepEqual(Object.keys(o).sort(), ['ga', 't', 'v'])
})

test('hostToegestaan: exact, kleine letters, geen deel van een naam, nooit workers.dev', () => {
  const lijst = 'mariellemadern.nl, www.mariellemadern.nl'
  assert.ok(hostToegestaan('mariellemadern.nl', lijst))
  assert.ok(hostToegestaan('WWW.MarielleMadern.nl', lijst))
  assert.ok(!hostToegestaan('preview-pr-1-mariellemadern.account.workers.dev', lijst))
  assert.ok(!hostToegestaan('mariellemadern.account.workers.dev', lijst))
  assert.ok(!hostToegestaan('evilmariellemadern.nl', lijst))
  assert.ok(!hostToegestaan('mariellemadern.nl.evil.com', lijst))
  assert.ok(!hostToegestaan('', lijst))
  assert.ok(!hostToegestaan('mariellemadern.nl', ''))
  assert.ok(hostToegestaan('localhost', 'localhost'), 'voor een proefbouw')
})

test('paginaLocatie: geen hash, geen querystring behalve utm', () => {
  assert.equal(
    paginaLocatie('https://mariellemadern.nl/contact/'),
    'https://mariellemadern.nl/contact/',
  )
  assert.equal(
    paginaLocatie('https://mariellemadern.nl/over-de-muziek/spiegel/#bladmuziek'),
    'https://mariellemadern.nl/over-de-muziek/spiegel/',
  )
  assert.equal(
    paginaLocatie(
      'https://mariellemadern.nl/contact/?naam=Test&mail=test%40voorbeeld.nl&bericht=hoi',
    ),
    'https://mariellemadern.nl/contact/',
  )
  assert.equal(
    paginaLocatie(
      'https://mariellemadern.nl/?utm_source=nieuwsbrief&utm_medium=mail&fbclid=abc&email=x%40y.nl#top',
    ),
    'https://mariellemadern.nl/?utm_source=nieuwsbrief&utm_medium=mail',
  )
  assert.equal(
    paginaLocatie('https://mariellemadern.nl/?utm_source='),
    'https://mariellemadern.nl/',
  )
  assert.ok(
    paginaLocatie('https://mariellemadern.nl/?utm_campaign=' + 'a'.repeat(500)).length < 200,
  )
})

test('padVan: een hash of een andere utm is geen nieuwe pagina', () => {
  assert.equal(padVan(paginaLocatie('https://mariellemadern.nl/contact/#x')), '/contact/')
  assert.equal(
    padVan(paginaLocatie('https://mariellemadern.nl/contact/?utm_source=a')),
    '/contact/',
  )
  assert.notEqual(
    padVan('https://mariellemadern.nl/'),
    padVan('https://mariellemadern.nl/contact/'),
  )
})

test('schoneVerwijzer: alleen oorsprong en pad', () => {
  assert.equal(
    schoneVerwijzer('https://www.google.com/search?q=geheim&x=1#y'),
    'https://www.google.com/search',
  )
  assert.equal(schoneVerwijzer(''), '')
  assert.equal(schoneVerwijzer('geen url'), '')
})

test('gaCookieNamen: _ga en _ga_* en niets anders', () => {
  const cookies =
    '_ga=GA1.1.1.2; _ga_BGT61CLPN3=GS2.1.s1; _gid=x; ga=1; mm_ander=2; _gat_x=1;_ga_ZZZ=3'
  assert.deepEqual(gaCookieNamen(cookies), ['_ga', '_ga_BGT61CLPN3', '_ga_ZZZ'])
  assert.deepEqual(gaCookieNamen(''), [])
  assert.deepEqual(gaCookieNamen('anders=1'), [])
})

test('domeinKandidaten: de host en elk bovenliggend domein met twee delen', () => {
  assert.deepEqual(domeinKandidaten('www.mariellemadern.nl'), [
    'www.mariellemadern.nl',
    'mariellemadern.nl',
  ])
  assert.deepEqual(domeinKandidaten('mariellemadern.nl'), ['mariellemadern.nl'])
  assert.deepEqual(domeinKandidaten('localhost'), [])
  assert.deepEqual(domeinKandidaten('127.0.0.1'), [])
})

test('wisTekst: verlopen, pad en optioneel domein', () => {
  assert.equal(wisTekst('_ga'), '_ga=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/')
  assert.ok(wisTekst('_ga', 'mariellemadern.nl').endsWith('; domain=mariellemadern.nl'))
})
