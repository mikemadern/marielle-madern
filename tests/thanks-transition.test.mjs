// Tests of the step from a form page to its thank-you page (app/utils/thanks-transition.ts): the visitor is only sent to the page when
// its chunk and data are here; the content is hidden (class is-swapping) only during the swap and always shown again; the heading gets
// the focus after the page is shown; when the page is not ready the form shows its own confirmation (false).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'

const g = globalThis
let classes
let events
let heading
let n = 0
const path = () => `/bericht-verzonden-${++n}/`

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
  g.useRouter = () => ({ resolve: () => ({ matched: [{ components: { default: async () => ({}) } }] }) })
  g.chunk = (fn) => (g.useRouter = () => ({ resolve: () => ({ matched: [{ components: { default: fn } }] }) }))
  g.preloadPayload = async () => {}
  g.navigateTo = async () => undefined
})
afterEach(() => {
  for (const k of ['document', 'nextTick', 'requestAnimationFrame', 'useRouter', 'chunk', 'preloadPayload', 'navigateTo'])
    delete g[k]
})

const { goToThanksPage, prepareThanksPage } = await import('../app/utils/thanks-transition.ts')
const state = { v: 1, form: 'contact', delayed: false }

describe('prepareThanksPage', () => {
  test('fetches the chunk and the payload once per page, however often it is called', async () => {
    const calls = []
    g.chunk(async () => calls.push('chunk'))
    g.preloadPayload = async (p) => calls.push(['payload', p])
    const p = path()
    assert.equal(await prepareThanksPage(p), true)
    assert.equal(await prepareThanksPage(p), true)
    assert.deepEqual(calls, ['chunk', ['payload', p]])
  })

  test('a page that does not exist gives false', async () => {
    g.useRouter = () => ({ resolve: () => ({ matched: [] }) })
    assert.equal(await prepareThanksPage(path()), false)
  })

  test('a failure gives false and is not kept: the next time it tries again', async () => {
    let fail = true
    g.preloadPayload = async () => {
      if (fail) throw new Error('offline')
    }
    const p = path()
    assert.equal(await prepareThanksPage(p), false)
    fail = false
    assert.equal(await prepareThanksPage(p), true)
  })
})

describe('goToThanksPage', () => {
  test('ready: hidden while navigating, shown again before the focus goes to the heading, gives true', async () => {
    const p = path()
    g.navigateTo = async (to) => {
      events.push(['navigate', to, classes.has('is-swapping')])
      return undefined
    }
    assert.equal(await goToThanksPage(p, state), true)
    assert.deepEqual(events[0], ['navigate', { path: p, state }, true])
    assert.deepEqual(events[1], ['focus', { preventScroll: true }, false])
    assert.equal(classes.has('is-swapping'), false)
  })

  test('the chunk or the payload is not here (it failed): no navigation, nothing hidden, false', async () => {
    const p = path()
    g.chunk(async () => {
      throw new Error('chunk failed')
    })
    g.navigateTo = async () => events.push(['navigate'])
    assert.equal(await goToThanksPage(p, state), false)
    assert.deepEqual(events, [])
    assert.equal(classes.size, 0)
  })

  test('the chunk is too slow (more than 2 seconds): no navigation, nothing hidden, false', async () => {
    const p = path()
    g.chunk(() => new Promise(() => {}))
    g.navigateTo = async () => events.push(['navigate'])
    const realSetTimeout = g.setTimeout
    const timers = []
    g.setTimeout = (fn, ms) => (timers.push([fn, ms]), timers.length)
    try {
      const result = goToThanksPage(p, state)
      assert.equal(timers[0][1], 2000)
      timers[0][0]()
      assert.equal(await result, false)
      assert.deepEqual(events, [])
      assert.equal(classes.size, 0)
    } finally {
      g.setTimeout = realSetTimeout
    }
  })

  test('a failed navigation or an error: false (inline confirmation) and the page is shown again, without focus on the heading', async () => {
    for (const nav of [async () => new Error('aborted'), async () => Promise.reject(new Error('x'))]) {
      g.navigateTo = nav
      events.length = 0
      assert.equal(await goToThanksPage(path(), state), false)
      assert.equal(classes.has('is-swapping'), false)
      assert.deepEqual(events, [])
    }
  })

  test('a navigation that hangs: the page is shown again after 10 seconds', async () => {
    const p = path()
    await prepareThanksPage(p)
    const realSetTimeout = g.setTimeout
    const timers = []
    g.setTimeout = (fn, ms) => (timers.push([fn, ms]), timers.length)
    try {
      g.navigateTo = () => new Promise(() => {})
      void goToThanksPage(p, state)
      await new Promise((r) => process.nextTick(r))
      assert.equal(classes.has('is-swapping'), true)
      const safety = timers.find(([, ms]) => ms === 10000)
      assert.ok(safety)
      safety[0]()
      assert.equal(classes.has('is-swapping'), false)
    } finally {
      g.setTimeout = realSetTimeout
    }
  })
})
