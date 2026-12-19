// Tests of what a thank-you page reads from history.state (app/thanks-texts.ts): only an exact shape counts, anything else gives the
// neutral page. Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { readFileSync } from 'node:fs'
import { readCatalogue } from '../scripts/texts-lib.mjs'
import { readThanksState, THANKS_LINKS } from '../app/thanks-texts.ts'
import { THANKS_PATHS } from '../app/thanks-paths.ts'

// The texts of one file in texts/ as { key: text }
const textsOf = (file) => {
  const { topics } = readCatalogue({ [file]: readFileSync(new URL(`../texts/${file}`, import.meta.url), 'utf-8') })
  return Object.fromEntries(topics[0].entries.map((e) => [e.key, e.text]))
}
// The texts of the three thank-you pages (texts/thanks.yml) per form, with the keys of a page: sheetMusicTitle becomes THANKS['sheet-music'].title
const THANKS = Object.fromEntries(
  Object.entries({ 'sheet-music': 'sheetMusic', contact: 'contact', newsletter: 'newsletter' }).map(([form, prefix]) => [
    form,
    Object.fromEntries(
      Object.entries(textsOf('thanks.yml'))
        .filter(([k]) => k.startsWith(prefix) && /^[A-Z]/.test(k.slice(prefix.length)))
        .map(([k, v]) => [k.slice(prefix.length)[0].toLowerCase() + k.slice(prefix.length).slice(1), v]),
    ),
  ]),
)

// The texts of the contact form (texts/contact.yml) as { key: text }
const contactTexts = () => textsOf('contact.yml')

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
  test('the neutral text of the newsletter page points to the start page, where the strip is (not to a strip on this page); the button goes there', () => {
    const t = THANKS.newsletter
    assert.equal(t.directText, 'Je kunt je aanmelden voor de nieuwsbrief via de strook onderaan de startpagina.')
    assert.ok(!t.directText.includes('onderaan elke pagina'))
    assert.equal(THANKS_LINKS.newsletter.direct, '/')
    assert.equal(t.directButton, 'Terug naar de startpagina')
  })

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
        'accent',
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
      // the headings (in the header bar and above the text) end without a full stop, like on every other page
      for (const key of ['heading', 'directHeading', 'confirmation'])
        assert.ok(!/[.!?]$/.test(t[key]), `${form}.${key}: ${t[key]}`)
      assert.match(THANKS_LINKS[form].next, /^\//)
      assert.ok(!/—/.test(JSON.stringify(t)), `${form}: no em dash`)
    }
    assert.match(THANKS['sheet-music'].confirmationWithTrack, /\{title\}/)
  })
})

describe('the sign-up for the newsletter at the contact form', () => {
  test('the state only has newsletter for the contact form and only for a real true', () => {
    assert.equal(readThanksState({ v: 1, form: 'contact', newsletter: true }, 'contact').newsletter, true)
    for (const v of [false, 'true', 1, null, undefined, {}])
      assert.equal(
        'newsletter' in readThanksState({ v: 1, form: 'contact', newsletter: v }, 'contact'),
        false,
        JSON.stringify(v),
      )
    for (const form of ['sheet-music', 'newsletter'])
      assert.equal('newsletter' in readThanksState({ v: 1, form, newsletter: true }, form), false, form)
  })

  test('the line is only for the contact page, and it is the same line as in the inline confirmation of the form', () => {
    assert.ok(THANKS.contact.newsletterLine.startsWith('Je bent ook aangemeld voor de nieuwsbrief.'))
    assert.equal(THANKS['sheet-music'].newsletterLine, undefined)
    assert.equal(THANKS.newsletter.newsletterLine, undefined)
    assert.equal(contactTexts().confirmationNewsletter, THANKS.contact.newsletterLine)
    // and the paragraph in the mail with the sheet music for a visitor who ticked the box (texts/mails.yml)
    const { topics } = readCatalogue({ 'mails.yml': readFileSync(new URL('../texts/mails.yml', import.meta.url), 'utf-8') })
    assert.equal(topics[0].entries.find((e) => e.key === 'visitorNewsletter').text, THANKS.contact.newsletterLine)
  })

  test('the texts of the box: no em dash, no word that promises more than the box does, and the line under the button no longer says alleen', () => {
    const source = readFileSync(new URL('../texts/contact.yml', import.meta.url), 'utf-8')
    const texts = contactTexts()
    assert.equal(texts.newsletter, 'Ik wil ook de nieuwsbrief ontvangen.')
    assert.equal(texts.newsletterExplanation, 'Je kunt je altijd weer afmelden.')
    const explanation = texts.explanation
    assert.ok(!/\balleen\b/.test(explanation))
    assert.ok(
      explanation.includes('Vink je het vakje voor de nieuwsbrief aan, dan gebruik ik je naam en je e-mailadres ook daarvoor.'),
    )
    assert.ok(!source.includes('\u2014'))
  })
})
