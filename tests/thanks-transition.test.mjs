// Tests of the step from a form page to its thank-you page (app/utils/thanks-transition.ts): the page is hidden (class is-swapping) only
// during the swap, and is always shown again; the heading gets the focus after the page is shown.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'

const g = globalThis
let classes
let events
let heading

beforeEach(() => {
  classes = new Set()
  events = []
  heading = { focus: (o) => events.push(['focus', o, classes.has('is-swapping')]) }
  g.document = {
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    querySelector: (q) => (q === '.thanks h1' ? heading : null),
  }
  g.nextTick = async () => {}
  g.requestAnimationFrame = (fn) => fn()
})
afterEach(() => {
  for (const k of ['document', 'navigateTo', 'nextTick', 'requestAnimationFrame']) delete g[k]
})

const { goToThanksPage } = await import('../app/utils/thanks-transition.ts')

describe('goToThanksPage', () => {
  test('hidden while navigating, shown again before the focus goes to the heading, gives true', async () => {
    g.navigateTo = async (to) => {
      events.push(['navigate', to, classes.has('is-swapping')])
      return undefined
    }
    const state = { v: 1, form: 'contact', delayed: false }
    assert.equal(await goToThanksPage('/bericht-verzonden/', state), true)
    assert.deepEqual(events[0], ['navigate', { path: '/bericht-verzonden/', state }, true])
    assert.deepEqual(events[1], ['focus', { preventScroll: true }, false])
    assert.equal(classes.has('is-swapping'), false)
  })

  test('a failed navigation or an error: false (inline confirmation) and the page is shown again, without focus on the heading', async () => {
    for (const nav of [async () => new Error('aborted'), async () => Promise.reject(new Error('x'))]) {
      g.navigateTo = nav
      events.length = 0
      assert.equal(await goToThanksPage('/bericht-verzonden/', { v: 1, form: 'contact' }), false)
      assert.equal(classes.has('is-swapping'), false)
      assert.deepEqual(events, [])
    }
  })

  test('a navigation that hangs: the page is shown again after 3 seconds', async () => {
    const realSetTimeout = g.setTimeout
    const timers = []
    g.setTimeout = (fn, ms) => (timers.push([fn, ms]), timers.length)
    try {
      g.navigateTo = () => new Promise(() => {})
      void goToThanksPage('/bericht-verzonden/', { v: 1, form: 'contact' })
      assert.equal(classes.has('is-swapping'), true)
      assert.equal(timers[0][1], 3000)
      timers[0][0]()
      assert.equal(classes.has('is-swapping'), false)
    } finally {
      g.setTimeout = realSetTimeout
    }
  })
})
