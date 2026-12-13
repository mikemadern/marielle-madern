// Tests of the catalogue of the texts (scripts/texts-lib.mjs): reading, the checks, the module that is made, and where texts are used.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { cardLineProblem } from '../app/utils/artists.ts'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { checkCatalogue, findUsage, generateFiles, generateModule, generateWorkerFile, overviewMarkdown, partsOf, placeholdersOf, readCatalogue, textProblems, topicName } from '../scripts/texts-lib.mjs'

const yaml = `# About the file.

# The title.
title: Een titel
# A folded text over two lines.
folded: >-
  Eerste deel
  tweede deel.
# With a link.
privacy: Lees de [privacyverklaring](/privacy/).
# With a value from the code.
thanks: Dank je wel, {name}. Tot {when}.
`

describe('readCatalogue', () => {
  test('keys, texts, the comment of each key and the comment of the file', () => {
    const { topics, errors } = readCatalogue({ 'sheet-music.yml': yaml })
    assert.deepEqual(errors, [])
    const t = topics[0]
    assert.equal(t.name, 'sheetMusic')
    assert.equal(t.intro, 'About the file.')
    assert.deepEqual(t.entries.map((e) => [e.key, e.comment]), [
      ['title', 'The title.'],
      ['folded', 'A folded text over two lines.'],
      ['privacy', 'With a link.'],
      ['thanks', 'With a value from the code.'],
    ])
    assert.equal(t.entries[1].text, 'Eerste deel tweede deel.')
  })

  test('a key that is not camelCase, a key twice, a nested key, a number and broken yaml are errors', () => {
    assert.match(readCatalogue({ 'a.yml': 'Bad_key: tekst' }).errors[0], /camelCase/)
    assert.match(readCatalogue({ 'a.yml': 'one: a\none: b' }).errors.join(' '), /twice|duplicate|Map keys must be unique/i)
    assert.match(readCatalogue({ 'a.yml': 'group:\n  inner: tekst' }).errors[0], /not a text/)
    assert.match(readCatalogue({ 'a.yml': 'count: 3' }).errors[0], /not a text/)
    assert.ok(readCatalogue({ 'a.yml': 'one: [unclosed' }).errors.length)
  })

  test('words.yml is not a topic', () => {
    assert.deepEqual(readCatalogue({ 'words.yml': 'must:\n  - God' }).topics, [])
  })

  test('topicName turns sheet-music into sheetMusic', () => {
    assert.equal(topicName('sheet-music.yml'), 'sheetMusic')
    assert.equal(topicName('cookie.yml'), 'cookie')
  })
})

describe('textProblems', () => {
  test('a right text has no problems', () => {
    assert.deepEqual(textProblems('Dank je wel. Lees de [privacyverklaring](/privacy/) of **let op**.'), [])
    assert.deepEqual(textProblems('Dank je wel, {name}.'), [])
  })

  test('each wrong thing is reported', () => {
    const wrong = {
      'the text is empty': '   ',
      'long dash': 'Een tekst — met streep',
      'TE BEVESTIGEN': 'Nog TE BEVESTIGEN 3',
      HTML: 'Een <b>vette</b> tekst',
      "'|'": 'een | twee',
      "'@'": 'Mail naam@voorbeeld.example',
      'loose': 'Een { losse accolade',
      'double space': 'Twee  spaties',
      'space before a punctuation mark': 'Klopt niet .',
      'starts or ends with a space': 'Eindspatie ',
      'must start with': 'Zie [hier](www.voorbeeld.example)',
      'is not closed': 'Een **vette tekst',
    }
    for (const [needle, text] of Object.entries(wrong)) assert.ok(textProblems(text).some((p) => p.includes(needle)), `${needle}: ${text}`)
  })

  test('a euro sign with a normal space after it is reported (the euro rule)', () => {
    assert.ok(textProblems('Kost € 5').length)
    assert.deepEqual(textProblems('Kost € 5'), [])
  })
})

describe('partsOf and placeholdersOf', () => {
  test('a text with a link and bold becomes parts, a plain text stays one string', () => {
    assert.deepEqual(partsOf('Lees de [privacyverklaring](/privacy/) en **let op**.'), [
      'Lees de ',
      { link: 'privacyverklaring', href: '/privacy/' },
      ' en ',
      { bold: 'let op' },
      '.',
    ])
    assert.deepEqual(partsOf('Gewoon'), ['Gewoon'])
  })

  test('placeholders in order of first use, without doubles', () => {
    assert.deepEqual(placeholdersOf('{b} en {a} en {b}'), ['b', 'a'])
  })
})

describe('generateModule', () => {
  const { topics } = readCatalogue({ 'cookie.yml': yaml })
  const code = generateModule(topics)

  test('a plain text is a string, a link text a list of parts, a placeholder text a typed function', () => {
    assert.match(code, /title: "Een titel",/)
    assert.match(code, /folded: "Eerste deel tweede deel\.",/)
    assert.match(code, /privacy: \["Lees de ", \{ link: "privacyverklaring", href: "\/privacy\/" \}, "\."\] as const,/)
    assert.match(code, /thanks: \(\{ name, when \}: \{ name: string; when: string \}\) => "Dank je wel, " \+ name \+ "\. Tot " \+ when \+ "\.",/)
    assert.match(code, /export const cookie = \{/)
  })

  test('a placeholder inside a link gives a function that returns parts', () => {
    const { topics: t } = readCatalogue({ 'a.yml': 'mailMe: Mail me op [{mail}](mailto:{mail}).\n' })
    assert.deepEqual(textProblems('Mail me op [{mail}](mailto:{mail}).'), [])
    const js = generateModule(t).replace(/export type[^\n]*\n/, '').replace(/ as (const|readonly RichPart\[\])/g, '').replace(/: \{ [^}]*\}\) =>/g, ') =>').replace('export const', 'const') + '\nreturn a'
    assert.deepEqual(new Function(js)().mailMe({ mail: 'x@y.example' }), ['Mail me op ', { link: 'x@y.example', href: 'mailto:x@y.example' }, '.'])
  })

  test('the made function gives the text with the values filled in', () => {
    const js = code.replace(/export type[^\n]*\n/, '').replace(/ as const/g, '').replace(/: \{ [^}]*\}\) =>/g, ') =>').replace('export const', 'const') + '\nreturn cookie'
    const cookie = new Function(js)()
    assert.equal(cookie.thanks({ name: 'Anna', when: 'morgen' }), 'Dank je wel, Anna. Tot morgen.')
  })

  test('quotes and backslashes in a text are escaped', () => {
    const { topics: t } = readCatalogue({ 'a.yml': 'q: "Zij zei \\"hoi\\" en \\\\ ging"' })
    assert.match(generateModule(t), /q: "Zij zei \\"hoi\\" en \\\\ ging",/)
  })
})

describe('generateFiles', () => {
  const { topics } = readCatalogue({ 'cookie.yml': 'one: Een\n', 'sheet-music.yml': 'two: Twee\n' })
  const files = generateFiles(topics)

  test('one module per topic, and one file that gives them on, so that a page only loads the topics it uses', () => {
    assert.deepEqual(Object.keys(files).sort(), ['texts-generated/cookie.ts', 'texts-generated/sheet-music.ts', 'texts.generated.ts'])
    assert.match(files['texts.generated.ts'], /export \{ cookie \} from '\.\/texts-generated\/cookie'/)
    assert.match(files['texts.generated.ts'], /export \{ sheetMusic \} from '\.\/texts-generated\/sheet-music'/)
    assert.match(files['texts-generated/cookie.ts'], /export const cookie = \{\n {2}one: "Een",\n\} as const/)
    assert.ok(!files['texts-generated/cookie.ts'].includes('two:'))
  })
})

describe('generateWorkerFile', () => {
  const { topics } = readCatalogue({ 'mails.yml': 'hi: Hoi {name},\nbye: Veel liefs,\nmailMe: Mail me op [{mail}](mailto:{mail}).\n' })
  const code = generateWorkerFile(topics)

  test('plain JavaScript (no types) with the same placeholders, for the Worker', () => {
    assert.ok(!code.includes(': string') && !code.includes(' as const') && !code.includes('import type'))
    const mails = new Function(code.replace('export const', 'const') + '\nreturn mails')()
    assert.equal(mails.hi({ name: 'Anna' }), 'Hoi Anna,')
    assert.equal(mails.bye, 'Veel liefs,')
    assert.deepEqual(mails.mailMe({ mail: 'x@y.example' }), ['Mail me op ', { link: 'x@y.example', href: 'mailto:x@y.example' }, '.'])
  })
})

describe('checkCatalogue (the words list)', () => {
  const { topics } = readCatalogue({ 'a.yml': 'one: Marielle en god en Mariëlle en God en liefs\n' })
  const words = 'must:\n  - Mariëlle\n  - God\n  - Liefs\nforbidden:\n  - Marielle\n'

  test('a forbidden word and a word in another capital form are warnings, not errors', () => {
    const { errors, warnings } = checkCatalogue(topics, words)
    assert.deepEqual(errors, [])
    assert.ok(warnings.some((w) => w.includes('"Marielle", which must not occur')))
    assert.ok(warnings.some((w) => w.includes('"god", which must be written "God"')))
    assert.ok(warnings.some((w) => w.includes('"liefs", which must be written "Liefs"')))
  })

  test('without a words list there are no warnings', () => {
    assert.deepEqual(checkCatalogue(topics, undefined).warnings, [])
  })
})

describe('findUsage and the overview', () => {
  const { topics } = readCatalogue({ 'cookie.yml': 'one: Een\ntwo: Twee\nthree: Drie\n' })
  const files = {
    'app/components/A.vue': "import { cookie as T } from '~/texts.generated'\n{{ T.one }} {{ T.nothere }}",
    'app/components/B.vue': "import { cookie } from '~/texts.generated'\nconst x = cookie.two",
    'app/components/C.vue': "const T = { one: 1 }\nT.one",
  }
  const { used, missing } = findUsage(topics, files)

  test('uses are found with an alias and without; a key that does not exist is reported with the file', () => {
    assert.deepEqual([...used.cookie.one], ['app/components/A.vue'])
    assert.deepEqual([...used.cookie.two], ['app/components/B.vue'])
    assert.equal(used.cookie.three, undefined)
    assert.deepEqual(missing, [{ path: 'app/components/A.vue', topic: 'cookie', key: 'nothere' }])
  })

  test('a file that does not import the texts does not count', () => {
    assert.equal(Object.values(used.cookie).flatMap((s) => [...s]).includes('app/components/C.vue'), false)
  })

  test('the overview lists the keys with their text and where they are used', () => {
    const md = overviewMarkdown(topics, used)
    assert.match(md, /\| `one` \| Een \| {2}\| app\/components\/A\.vue \|/)
    assert.match(md, /\| `three` \| Drie \| {2}\| not used \|/)
  })
})

// Some texts are written twice on purpose, because one place must not load the topic of the other (the footer is on every page and must not
// load the cookie texts). Here is what must stay equal.
describe('texts that are in two files on purpose', () => {
  const texts = (file) => {
    const { topics } = readCatalogue({ [file]: readFileSync(new URL(`../texts/${file}`, import.meta.url), 'utf-8') })
    return Object.fromEntries(topics[0].entries.map((e) => [e.key, e.text]))
  }

  test('the credit under the title on the track page says the same as the card line of a collaboration (app/utils/artists.ts)', () => {
    const credit = texts('track.yml').coArtist.replace('{coArtist}', 'Voorbeeld Naam')
    assert.equal(cardLineProblem(credit, 'Voorbeeld Naam'), undefined)
  })

  test('the button for the cookie settings in the footer is the one of the cookie card', () => {
    assert.equal(texts('site.yml').cookieSettings, texts('cookie.yml').footerButton)
  })
})
