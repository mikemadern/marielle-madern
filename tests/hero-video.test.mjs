// Tests of the rule for starting the header video again when the page is back (app/utils/hero-video.ts). Run: pnpm test:app
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shouldResumeHero } from '../app/utils/hero-video.ts'

const base = { started: true, userPaused: false, lessMotion: false, paused: true, hidden: false }

test('a video that the browser paused is started again when the page is back', () => {
  assert.equal(shouldResumeHero(base), true)
})

test('not when it was never started, the visitor paused it, reduced motion is on, it is playing, or the page is hidden', () => {
  for (const change of [
    { started: false },
    { userPaused: true },
    { lessMotion: true },
    { paused: false },
    { hidden: true },
  ])
    assert.equal(shouldResumeHero({ ...base, ...change }), false, JSON.stringify(change))
})
