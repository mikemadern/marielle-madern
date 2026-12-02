// Tests of the logic of the header video (app/utils/hero-video.ts): the button follows what really happens, a tap on a video that does not play starts
// it, resuming, the retry and the label.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  GESTURE_EVENTS,
  heroLabel,
  needsReload,
  RETRY_AFTER_MS,
  shouldResumeHero,
  shouldRetryStart,
  tapAction,
  VIDEO_SRC,
} from '../app/utils/hero-video.ts'

const base = { started: true, userPaused: false, lessMotion: false, playing: false, hidden: false }

describe('tapAction and the label', () => {
  test('a tap pauses a video that really plays and starts one that does not, also one that was asked to play (paused false)', () => {
    assert.equal(tapAction(true), 'pause')
    assert.equal(tapAction(false), 'play')
  })

  test('the label follows playing', () => {
    assert.equal(heroLabel(true), 'Pauzeer achtergrondvideo')
    assert.equal(heroLabel(false), 'Speel achtergrondvideo af')
  })
})

describe('shouldResumeHero', () => {
  test('it starts again when the page is back and the video does not really play', () => {
    assert.equal(shouldResumeHero(base), true)
  })

  test('not when the visitor paused it, with reduced motion, when it was never started, when the page is hidden or when it plays', () => {
    for (const change of [{ userPaused: true }, { lessMotion: true }, { started: false }, { hidden: true }, { playing: true }])
      assert.equal(shouldResumeHero({ ...base, ...change }), false, JSON.stringify(change))
  })
})

describe('needsReload', () => {
  test('only a video without data that has failed, stalled or has no source', () => {
    const v = { readyState: 0, networkState: 2, failed: false, stalled: false }
    assert.equal(needsReload(v), false, 'still loading')
    assert.equal(needsReload({ ...v, failed: true }), true)
    assert.equal(needsReload({ ...v, stalled: true }), true)
    assert.equal(needsReload({ ...v, networkState: 3 }), true)
    assert.equal(needsReload({ ...v, readyState: 4, failed: true }), false, 'with data it plays')
  })
})

describe('shouldRetryStart', () => {
  const s = { playing: false, userPaused: false, hidden: false, retried: false }
  test('once, when nothing plays', () => {
    assert.equal(shouldRetryStart(s), true)
    for (const change of [{ playing: true }, { userPaused: true }, { hidden: true }, { retried: true }])
      assert.equal(shouldRetryStart({ ...s, ...change }), false, JSON.stringify(change))
    assert.ok(RETRY_AFTER_MS >= 3000 && RETRY_AFTER_MS <= 10000)
  })
})

describe('the touch that retries a refused autoplay', () => {
  test('only events that count as a user action', () => {
    assert.deepEqual([...GESTURE_EVENTS].sort(), ['click', 'keydown', 'pointerup', 'touchend'])
  })
})

describe('the component', () => {
  const source = readFileSync(new URL('../app/components/HeroVideo.vue', import.meta.url), 'utf-8')
  test('the video is in the HTML with real attributes and without a source; the state follows playing and not play', () => {
    const tag = source.match(/<video[\s\S]*?\/>/)[0]
    for (const a of ['muted', 'loop', 'playsinline']) assert.ok(new RegExp(`\\s${a}\\s`).test(tag), a)
    assert.ok(tag.includes('preload="none"'))
    assert.ok(!tag.includes('<source') && !source.includes('<source src'))
    assert.ok(!/\bsrc=/.test(tag), 'the file is only asked for when it is started')
    assert.ok(tag.includes('@playing="plays = true'))
    assert.ok(!/@play="/.test(tag))
    assert.equal(VIDEO_SRC, '/video/hero.mp4')
  })

  test('a refused play() is not swallowed', () => {
    assert.ok(source.includes("NotAllowedError"))
    assert.ok(!/play\(\)\.catch\(\(\) => \{\}\)/.test(source))
  })
})
