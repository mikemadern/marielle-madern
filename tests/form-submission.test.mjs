// Tests of the step after a successful sending in app/composables/useFormSubmission.ts: the form goes to its thank-you page when
// afterSuccess gives true, and shows the inline confirmation as before when it gives false, throws, or is not there.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { nextTick, ref } from 'vue'

globalThis.ref = ref
globalThis.nextTick = nextTick
const { useFormSubmission } = await import('../app/composables/useFormSubmission.ts')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const options = (extra = {}) => ({
  path: '/api/contact',
  turnstile: { getToken: async () => 'token', newToken() {}, cleanUp() {} },
  valField: ref(null),
  website: ref(''),
  bevestiging: ref(null),
  validate: () => true,
  toFirstError: async () => {},
  body: () => ({}),
  serverFieldError: () => false,
  ...extra,
})
const answer = (status, body) => async () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('after a successful sending', () => {
  test('afterSuccess gives true: the form moved, no inline confirmation, and it gets whether the mail comes later', async () => {
    globalThis.fetch = answer(200, { ok: true, delayed: true })
    const seen = []
    const form = useFormSubmission(options({ afterSuccess: (r) => (seen.push(r), true) }))
    await form.send()
    assert.deepEqual(seen, [{ delayed: true, newsletterSubscribed: false }])
    assert.equal(form.done.value, false)
    assert.equal(form.busy.value, false)
  })

  test('newsletterSubscribed: only a real true in the answer counts, it goes to afterSuccess and is kept for the inline confirmation', async () => {
    for (const [body, expected] of [
      [{ ok: true, newsletterSubscribed: true }, true],
      [{ ok: true, newsletterSubscribed: false }, false],
      [{ ok: true }, false],
      [{ ok: true, newsletterSubscribed: 'true' }, false],
      [{ ok: true, delayed: true, newsletterSubscribed: true }, true],
    ]) {
      globalThis.fetch = answer(200, body)
      const seen = []
      const form = useFormSubmission(options({ afterSuccess: (r) => (seen.push(r), false) }))
      await form.send()
      assert.equal(seen[0].newsletterSubscribed, expected, JSON.stringify(body))
      assert.equal(form.newsletterSubscribed.value, expected)
      assert.equal(form.done.value, true, 'the inline confirmation is shown when the page does not move')
    }
  })

  test('false, an error, or no afterSuccess: the inline confirmation as before', async () => {
    for (const afterSuccess of [
      () => false,
      () => Promise.resolve(false),
      () => {
        throw new Error('x')
      },
      () => Promise.reject(new Error('x')),
      undefined,
    ]) {
      globalThis.fetch = answer(200, { ok: true })
      const form = useFormSubmission(options({ afterSuccess }))
      await form.send()
      assert.equal(form.done.value, true)
      assert.equal(form.delayed.value, false)
    }
  })

  test('a failed sending never calls afterSuccess', async () => {
    for (const [status, body] of [
      [400, { error: 'invalid', field: 'email' }],
      [429, {}],
      [503, {}],
      [502, {}],
    ]) {
      globalThis.fetch = answer(status, body)
      let called = false
      const form = useFormSubmission(options({ afterSuccess: () => ((called = true), true) }))
      await form.send()
      assert.equal(called, false, String(status))
      assert.equal(form.done.value, false)
    }
  })
})
