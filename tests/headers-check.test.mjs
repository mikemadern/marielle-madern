// Tests of the check of public/_headers (scripts/headers-check.mjs): noindex only at the thank-you pages, never at the real domain
// or a whole host name (the test address new.mariellemadern.nl is gone since the go-live). Run: pnpm test:app
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { headerProblems, NOINDEX_PAGES, NOINDEX_PATTERNS } from '../scripts/headers-check.mjs'

const GOOD = `/*
  X-Content-Type-Options: nosniff

/bladmuziek-aangevraagd/
  X-Robots-Tag: noindex, nofollow
/bericht-verzonden/
  X-Robots-Tag: noindex, nofollow
/nieuwsbrief-aangemeld/
  X-Robots-Tag: noindex, nofollow
`

test('the real file public/_headers passes', () => {
  const text = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  assert.deepEqual(headerProblems(text), [])
})

test('since the go-live no whole host name gets noindex', () => {
  assert.deepEqual(headerProblems(GOOD), [])
  assert.deepEqual(NOINDEX_PATTERNS, [])
})

test('noindex at /*, the real domain, www, the former test address, a wildcard of the domain or workers.dev fails', () => {
  for (const pattern of [
    '/*',
    'https://new.mariellemadern.nl/*',
    'https://:version.:subdomain.workers.dev/*',
    'https://mariellemadern.nl/*',
    'https://www.mariellemadern.nl/*',
    'https://:sub.mariellemadern.nl/*',
    'https://*.mariellemadern.nl/*',
    'https://newx.mariellemadern.nl/*',
  ]) {
    const problems = headerProblems(`${GOOD}\n${pattern}\n  X-Robots-Tag: noindex, nofollow\n`)
    assert.equal(problems.length, 1, pattern)
    assert.match(problems[0], /never to the rest of the real domain/)
  }
})

test('a missing rule or another value fails', () => {
  const without = GOOD.replace('/bladmuziek-aangevraagd/\n  X-Robots-Tag: noindex, nofollow\n', '')
  assert.match(headerProblems(without)[0], /\/bladmuziek-aangevraagd\/.*is missing/)
  const other = GOOD.replace(
    '/bladmuziek-aangevraagd/\n  X-Robots-Tag: noindex, nofollow',
    '/bladmuziek-aangevraagd/\n  X-Robots-Tag: none',
  )
  assert.match(headerProblems(other)[0], /must have exactly/)
  // The agreed value is 'noindex, nofollow': only 'noindex' is not enough
  const alleenNoindex = GOOD.replace(
    '/bladmuziek-aangevraagd/\n  X-Robots-Tag: noindex, nofollow',
    '/bladmuziek-aangevraagd/\n  X-Robots-Tag: noindex',
  )
  assert.match(
    headerProblems(alleenNoindex)[0],
    /must have exactly 'X-Robots-Tag: noindex, nofollow'/,
  )
  assert.equal(headerProblems('/*\n  X-Content-Type-Options: nosniff\n').length, 3)
})

test('the thank-you pages have noindex in their own rule, and no other page does', () => {
  assert.deepEqual(NOINDEX_PAGES, [
    '/bladmuziek-aangevraagd/',
    '/bericht-verzonden/',
    '/nieuwsbrief-aangemeld/',
  ])
  // a missing rule of a thank-you page fails
  const without = GOOD.replace('/bericht-verzonden/\n  X-Robots-Tag: noindex, nofollow\n', '')
  assert.match(headerProblems(without)[0], /\/bericht-verzonden\/.*is missing/)
  // the value must be exactly 'noindex, nofollow' there too
  const other = GOOD.replace(
    '/bericht-verzonden/\n  X-Robots-Tag: noindex, nofollow',
    '/bericht-verzonden/\n  X-Robots-Tag: noindex',
  )
  assert.match(headerProblems(other)[0], /must have exactly/)
  // another page with noindex (also a page that looks like one of them) is an error
  for (const pattern of [
    '/over-mij/',
    '/bericht-verzonden',
    '/bericht-verzonden/*',
    '/contact/bericht-verzonden/',
  ]) {
    const problems = headerProblems(`${GOOD}\n${pattern}\n  X-Robots-Tag: noindex, nofollow\n`)
    assert.equal(problems.length, 1, pattern)
  }
})
