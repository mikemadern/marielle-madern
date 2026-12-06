// Tests of the rule for a link to the current page (app/utils/same-page-link.ts).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isSamePageClick, scrollBehaviorFor } from '../app/utils/same-page-link.ts'

const click = (extra = {}) => ({
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
})

describe('isSamePageClick', () => {
  test('a plain click on the link to the current page counts, with or without the slash at the end', () => {
    assert.equal(isSamePageClick(click(), '/privacy/', '/privacy/'), true)
    assert.equal(isSamePageClick(click(), '/privacy', '/privacy/'), true)
    assert.equal(isSamePageClick(click(), '/privacy/', '/privacy'), true)
  })

  test('a click that the router already handled (preventDefault) still counts: that is the normal plain click', () => {
    assert.equal(isSamePageClick(click({ defaultPrevented: true }), '/privacy/', '/privacy/'), true)
  })

  test('a link to another page does not count', () => {
    assert.equal(isSamePageClick(click(), '/contact/', '/privacy/'), false)
    assert.equal(isSamePageClick(click(), '/', '/privacy/'), false)
    assert.equal(isSamePageClick(click(), '/privacy/extra/', '/privacy/'), false)
  })

  test('a click with a key held or with another button is left alone', () => {
    for (const extra of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      assert.equal(isSamePageClick(click(extra), '/privacy/', '/privacy/'), false)
    }
  })
})

describe('scrollBehaviorFor', () => {
  test('smooth, but at once when the visitor asks for reduced motion', () => {
    assert.equal(scrollBehaviorFor(false), 'smooth')
    assert.equal(scrollBehaviorFor(true), 'auto')
  })
})
