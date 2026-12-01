// Tests of what a thank-you page reads from history.state (app/thanks-texts.ts): only an exact shape counts, anything else gives the
// neutral page. Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { readThanksState, THANKS, THANKS_LINKS } from '../app/thanks-texts.ts'
import { THANKS_PATHS } from '../app/thanks-paths.ts'

describe('readThanksState', () => {
  test('a valid state for the same form is read', () => {
    assert.deepEqual(readThanksState({ v: 1, form: 'contact' }, 'contact'), {
      v: 1,
      form: 'contact',
      track: undefined,
      delayed: false,
    })
    assert.deepEqual(
      readThanksState(
        { v: 1, form: 'sheet-music', track: 'spiegel', delayed: true },
        'sheet-music',
      ),
      { v: 1, form: 'sheet-music', track: 'spiegel', delayed: true },
    )
  })

  test('nothing, another version, another form or a wrong type gives no state', () => {
    for (const value of [
      null,
      undefined,
      'x',
      3,
      [],
      {},
      { v: 2, form: 'contact' },
      { v: 1 },
      { v: 1, form: 'newsletter' },
    ])
      assert.equal(readThanksState(value, 'contact'), null, JSON.stringify(value))
  })

  test('a track is only kept if it looks like the name of a track; delayed only if it is true', () => {
    for (const track of ['<script>', 'Spiegel', 'a b', '../x', '', 'x'.repeat(81), 3, {}])
      assert.equal(
        readThanksState({ v: 1, form: 'sheet-music', track }, 'sheet-music').track,
        undefined,
        String(track),
      )
    assert.equal(
      readThanksState({ v: 1, form: 'sheet-music', delayed: 'true' }, 'sheet-music').delayed,
      false,
    )
  })
})

describe('the texts and the addresses', () => {
  test('every form has all texts, and the addresses are the three agreed ones with a slash', () => {
    assert.deepEqual(THANKS_PATHS, {
      'sheet-music': '/bladmuziek-aangevraagd/',
      contact: '/bericht-verzonden/',
      newsletter: '/nieuwsbrief-aangemeld/',
    })
    for (const form of Object.keys(THANKS_PATHS)) {
      const t = THANKS[form]
      for (const key of [
        'title',
        'description',
        'heading',
        'confirmation',
        'whatNow',
        'nextStep',
        'delayed',
        'directHeading',
        'directText',
        'directButton',
      ])
        assert.ok(t[key] && t[key].length > 3, `${form}.${key}`)
      // the heading in the header bar of a direct visit fits on one line on every width (at most 18 characters, design)
      assert.ok(t.directHeading.length <= 18, `${form}: ${t.directHeading}`)
      assert.match(THANKS_LINKS[form].next, /^\//)
      assert.ok(!/—/.test(JSON.stringify(t)), `${form}: no em dash`)
    }
    assert.match(THANKS['sheet-music'].confirmationWithTrack, /\{title\}/)
  })
})

describe('the neutral text of the newsletter page (direct visit)', () => {
  test('it points to the start page, where the strip is, and not to a strip on this page; the button goes to the start page', () => {
    const t = THANKS.newsletter
    assert.equal(t.directText, 'Je kunt je aanmelden voor de nieuwsbrief via de strook onderaan de startpagina.')
    assert.ok(!t.directText.includes('onderaan elke pagina'))
    assert.equal(THANKS_LINKS.newsletter.direct, '/')
    assert.equal(t.directButton, 'Terug naar de startpagina')
  })
})
