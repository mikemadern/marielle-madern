// Tests of the rule for smooth scrolling (app/utils/scroll-behavior.ts).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { scrollPosition } from '../app/utils/scroll-behavior.ts'

const page = (path, hash = '') => ({ path, hash })

describe('scrollPosition', () => {
  test('a jump to an anchor on the same page stays as it is (smooth through the CSS)', () => {
    const position = { el: '#sheet-music', top: 32, behavior: 'auto' }
    assert.deepEqual(
      scrollPosition(
        position,
        page('/over-de-muziek/spiegel/', '#sheet-music'),
        page('/over-de-muziek/spiegel/'),
        null,
      ),
      position,
    )
  })

  test('a new page, the back button and the top of a page are instant', () => {
    const anchor = { el: '#sheet-music', top: 0, behavior: 'auto' }
    assert.equal(scrollPosition(anchor, page('/b/', '#x'), page('/a/'), null).behavior, 'instant')
    const saved = { left: 0, top: 400 }
    assert.equal(scrollPosition(saved, page('/a/'), page('/b/'), saved).behavior, 'instant')
    assert.deepEqual(scrollPosition({ left: 0, top: 0 }, page('/a/'), page('/a/', '#x'), null), {
      left: 0,
      top: 0,
      behavior: 'instant',
    })
    // the same page after the back button: the saved position is instant too
    assert.equal(
      scrollPosition(anchor, page('/a/', '#x'), page('/a/'), { top: 1 }).behavior,
      'instant',
    )
  })

  test('the skip link: only the browser scrolls, the router does not scroll again', () => {
    const position = { el: '#main-content', top: 0, behavior: 'auto' }
    assert.equal(scrollPosition(position, page('/a/', '#main-content'), page('/a/'), null), false)
  })

  test('no scroll stays no scroll', () => {
    assert.equal(scrollPosition(false, page('/a/'), page('/b/'), null), false)
    assert.equal(scrollPosition(undefined, page('/a/'), page('/b/'), null), undefined)
  })
})
