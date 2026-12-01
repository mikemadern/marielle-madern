// The line about the newsletter after the contact form is only shown when the box was ticked and Brevo accepted the sign-up.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { newsletterLineShown } from '../app/utils/contact-newsletter.ts'

describe('newsletterLineShown', () => {
  test('only ticked and accepted', () => {
    assert.equal(newsletterLineShown(true, true), true)
    assert.equal(newsletterLineShown(true, false), false)
    assert.equal(newsletterLineShown(false, false), false)
  })

  test('an answer with newsletterSubscribed true without the box shows nothing (a simulated or wrong answer)', () => {
    assert.equal(newsletterLineShown(false, true), false)
    for (const odd of ['true', 1, null, undefined]) assert.equal(newsletterLineShown(odd, true), false)
    for (const odd of ['true', 1, null, undefined]) assert.equal(newsletterLineShown(true, odd), false)
  })

  test('the contact form uses it for the state of the thank-you page and for the inline confirmation, not the answer alone', () => {
    const source = readFileSync(new URL('../app/components/ContactForm.vue', import.meta.url), 'utf-8')
    assert.ok(source.includes('newsletterLineShown(newsletter.value, newsletterSubscribed)'))
    assert.ok(source.includes('v-if="newsletterLineShown(newsletter, newsletterSubscribed)"'))
    assert.ok(!/\.\.\.\(newsletterSubscribed \?/.test(source))
    assert.ok(!source.includes('v-if="newsletterSubscribed"'))
  })
})
