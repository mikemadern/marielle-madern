// Tests of the check of public/_headers (scripts/headers-check.mjs): noindex only at the test address new.mariellemadern.nl and at
// workers.dev, never at the real domain. Run: pnpm test:app
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { headerProblems, NOINDEX_PATTERNS } from '../scripts/headers-check.mjs'

const GOOD = `/*
  X-Content-Type-Options: nosniff

https://:version.:subdomain.workers.dev/*
  X-Robots-Tag: noindex, nofollow

https://new.mariellemadern.nl/*
  X-Robots-Tag: noindex, nofollow
`

test('the real file public/_headers passes', () => {
  const text = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  assert.deepEqual(headerProblems(text), [])
})

test('noindex at workers.dev and at new.mariellemadern.nl is right', () => {
  assert.deepEqual(headerProblems(GOOD), [])
  assert.deepEqual(NOINDEX_PATTERNS, [
    'https://:version.:subdomain.workers.dev/*',
    'https://new.mariellemadern.nl/*',
  ])
})

test('noindex at /*, the real domain, www or a wildcard of the domain fails', () => {
  for (const pattern of [
    '/*',
    'https://mariellemadern.nl/*',
    'https://www.mariellemadern.nl/*',
    'https://:sub.mariellemadern.nl/*',
    'https://*.mariellemadern.nl/*',
    'https://newx.mariellemadern.nl/*',
  ]) {
    const problems = headerProblems(`${GOOD}\n${pattern}\n  X-Robots-Tag: noindex, nofollow\n`)
    assert.equal(problems.length, 1, pattern)
    assert.match(problems[0], /never to the real domain/)
  }
})

test('a missing rule or another value fails', () => {
  const withoutNew = GOOD.replace(
    'https://new.mariellemadern.nl/*\n  X-Robots-Tag: noindex, nofollow\n',
    '',
  )
  assert.match(headerProblems(withoutNew)[0], /new\.mariellemadern\.nl.*is missing/)
  const other = GOOD.replace(
    'https://:version.:subdomain.workers.dev/*\n  X-Robots-Tag: noindex, nofollow',
    'https://:version.:subdomain.workers.dev/*\n  X-Robots-Tag: none',
  )
  assert.match(headerProblems(other)[0], /must have exactly/)
  // De afgesproken waarde is 'noindex, nofollow': alleen 'noindex' is niet genoeg
  const alleenNoindex = GOOD.replace(
    'https://new.mariellemadern.nl/*\n  X-Robots-Tag: noindex, nofollow',
    'https://new.mariellemadern.nl/*\n  X-Robots-Tag: noindex',
  )
  assert.match(
    headerProblems(alleenNoindex)[0],
    /must have exactly 'X-Robots-Tag: noindex, nofollow'/,
  )
  assert.equal(headerProblems('/*\n  X-Content-Type-Options: nosniff\n').length, 2)
})
