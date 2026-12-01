// Tests of the rename tools (scripts/rename): name translation, build normalisation, comparison, and the Worker recorder.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { classDifferences, classNamesOf, selectorClasses } from '../scripts/rename/class-names.mjs'
import {
  compareBuilds,
  makeContentTranslators,
  makeCssTranslators,
  makeIdTranslators,
  makeTranslator,
  makeWorkerTranslators,
} from '../scripts/rename/compare.mjs'
import {
  applyTo,
  commentsOf,
  fromText,
  looksDutch,
  sameCode,
  strip,
  toText,
} from '../scripts/rename/comments.mjs'
import { mapInteractions, mapScenario } from '../scripts/rename/map-worker.mjs'
import {
  applyTo as applyStrings,
  looksDutchStrict,
  sameCode as sameStrings,
  targetsOf,
} from '../scripts/rename/strings.mjs'
import {
  checkApproved,
  joinName,
  splitName,
  translateName,
  translateWord,
} from '../scripts/rename/names.mjs'
import { normalisePath, normaliseText } from '../scripts/rename/normalise.mjs'
import * as workerNames from '../scripts/rename/worker-names.mjs'
import { diffManifests, makeManifest } from '../scripts/rename/snapshot.mjs'
import { diffGolden, recordGolden } from '../scripts/rename/worker-golden.mjs'

const glossary = JSON.parse(
  readFileSync(new URL('../scripts/rename/glossary.json', import.meta.url), 'utf8'),
)
const temp = mkdtempSync(join(tmpdir(), 'rename-tools-'))
after(() => rmSync(temp, { recursive: true, force: true }))

const writeSite = (name, files) => {
  const dir = join(temp, name)
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true })
    writeFileSync(join(dir, rel), body)
  }
  return dir
}

describe('glossary', () => {
  test('no word is both translated and kept, and no translation is empty', () => {
    const kept = new Set(glossary.keep)
    for (const [word, english] of Object.entries(glossary.words)) {
      assert.ok(!kept.has(word), `${word} is in words and in keep`)
      assert.ok(english.trim(), `${word} has an empty translation`)
      assert.ok(
        /^[\x20-\x7e]+$/.test(english),
        `${word} has a non-English character in its translation`,
      )
    }
  })
})

describe('approved table', () => {
  const approved = JSON.parse(
    readFileSync(new URL('../scripts/rename/approved.json', import.meta.url), 'utf8'),
  )

  test('the glossary gives exactly the approved translations', () => {
    assert.ok(approved.terms.length >= 60)
    assert.deepEqual(checkApproved(glossary, approved), [])
  })

  test('a missing or different term is found', () => {
    const words = { ...glossary.words }
    delete words.aanvraag
    words.verzenden = 'send'
    const problems = checkApproved({ ...glossary, words }, approved)
    assert.ok(problems.some((p) => p.includes("term 'aanvraag'")))
    assert.ok(problems.some((p) => p.includes("term 'verzenden'")))
  })
})

describe('name translation', () => {
  test('splits and joins by style', () => {
    assert.deepEqual(splitName('cookieKaartKnop'), [
      { style: 'camel', words: ['cookie', 'Kaart', 'Knop'] },
    ])
    assert.deepEqual(splitName('cookie__knop'), [
      { style: 'lower', words: ['cookie'] },
      { sep: '__' },
      { style: 'lower', words: ['knop'] },
    ])
    const words = ['sheet', 'music']
    assert.equal(joinName([{ words, style: 'camel' }]), 'sheetMusic')
    assert.equal(joinName([{ words, style: 'pascal' }]), 'SheetMusic')
    assert.equal(joinName([{ words, style: 'kebab' }]), 'sheet-music')
    assert.equal(joinName([{ words, style: 'snake' }]), 'sheet_music')
    assert.equal(joinName([{ words, style: 'screaming' }]), 'SHEET_MUSIC')
  })

  test('keeps the style of the layer, the leading character and the words that stay', () => {
    assert.equal(translateName('bladlink', glossary, 'class').name, 'sheet-link')
    assert.equal(translateName('cookie__knop', glossary, 'class').name, 'cookie__button')
    assert.equal(translateName('aangemaakt', glossary, 'dbColumn').name, 'created_at')
    assert.equal(translateName('$el', glossary, 'identifier').name, '$el')
    assert.equal(translateName('.github', glossary, 'file').name, '.github')
  })

  test('an English word that is not in the glossary is not split into pieces', () => {
    for (const word of ['without', 'listen', 'checkbox', 'textarea', 'wrapper']) {
      const t = translateWord(word, glossary)
      assert.deepEqual(t.words, [word], word)
      assert.equal(t.known, false, `${word} is reported as unknown`)
    }
    // a glued Dutch word is still split
    assert.deepEqual(translateWord('nummernav', glossary).words, ['track', 'nav'])
    assert.deepEqual(translateWord('sitekop', glossary).words, ['site', 'header'])
    assert.equal(
      translateName('field__input--textarea', glossary, 'class').name,
      'field__input--textarea',
    )
    assert.equal(translateName('listen__player', glossary, 'class').name, 'listen__player')
  })

  test('uses the override for a name that does not translate word by word', () => {
    assert.equal(translateName('SiteKop', glossary, 'identifier').name, 'SiteHeader')
    assert.equal(translateName('verwijzer', glossary, 'identifier').name, 'referrer')
  })
})

describe('normalisation', () => {
  test('replaces build ids, epoch times, sitemap time, scoped style ids and chunk hashes', () => {
    const text =
      '<link href="/_nuxt/Bp9MmIvB.js"><link href="/_nuxt/Form.On6T8ef5.css">' +
      '<div data-v-1a2b3c4d buildId:"0071024b-fbe1-4c4a-a0e4-cc0673da2fdd">1796065191216</div>' +
      '<!-- generated by @nuxtjs/sitemap v9.2.0 at 2026-11-30T18:59:51.949Z -->'
    const out = normaliseText(text)
    assert.ok(out.includes('/_nuxt/HASH.js'))
    assert.ok(out.includes('/_nuxt/Form.HASH.css'))
    assert.ok(out.includes('data-v-HASH'))
    assert.ok(out.includes('BUILD_ID'))
    assert.ok(out.includes('>TIMESTAMP<'))
    assert.ok(out.includes('at TIMESTAMP -->'))
    assert.equal(
      normalisePath('_nuxt/builds/meta/0071024b-fbe1-4c4a-a0e4-cc0673da2fdd.json'),
      '_nuxt/builds/meta/BUILD_ID.json',
    )
    assert.equal(normalisePath('_nuxt/Bp9MmIvB.js'), '_nuxt/HASH.js')
  })
})

describe('comparison', () => {
  const html = (cls) => `<html><body><p class="${cls}">Hallo</p></body></html>`
  const css = (cls) => `.${cls}{color:red}`

  test('two builds of the same sources are equal', () => {
    const a = writeSite('equal-a', {
      'index.html': html('bladlink'),
      '_nuxt/AAAAAAAA.js': 'x=1',
      'a.webp': 'binary',
    })
    const b = writeSite('equal-b', {
      'index.html': html('bladlink'),
      '_nuxt/BBBBBBBB.js': 'x=1',
      'a.webp': 'binary',
    })
    const report = compareBuilds(a, b)
    assert.equal(report.different.length + report.onlyOld.length + report.onlyNew.length, 0)
    assert.equal(JSON.stringify(makeManifest(a)), JSON.stringify(makeManifest(b)))
  })

  test('a manifest check lists changed, added and removed files', () => {
    const base = writeSite('check-a', { 'index.html': html('x'), 'b/index.html': html('y') })
    const next = writeSite('check-b', { 'index.html': html('z'), 'c/index.html': html('y') })
    const diff = diffManifests(makeManifest(base), makeManifest(next))
    assert.deepEqual(
      [diff.changed, diff.added, diff.removed],
      [['index.html'], ['c/index.html'], ['b/index.html']],
    )
    assert.deepEqual(diffManifests(makeManifest(base), makeManifest(base)).changed, [])
  })

  test('a rename shows up as a difference, unless the plan explains it', () => {
    const before = writeSite('rename-old', {
      'index.html': html('bladlink'),
      '_nuxt/AAAAAAAA.css': css('bladlink'),
    })
    const after = writeSite('rename-new', {
      'index.html': html('sheet-link'),
      '_nuxt/BBBBBBBB.css': css('sheet-link'),
    })
    const plan = { class: [{ old: 'bladlink', new: 'sheet-link' }] }
    assert.ok(compareBuilds(before, after).different.length > 0)
    const mapped = compareBuilds(before, after, { plan })
    assert.equal(mapped.different.length + mapped.onlyOld.length + mapped.onlyNew.length, 0)
  })

  test('with a plan, a change that is not in the plan is still found', () => {
    const before = writeSite('other-old', { 'index.html': html('bladlink') })
    const after = writeSite('other-new', { 'index.html': html('sheet-link extra') })
    const report = compareBuilds(before, after, {
      plan: { class: [{ old: 'bladlink', new: 'sheet-link' }] },
    })
    assert.equal(report.different.length, 1)
  })

  test('the translator only replaces whole names', () => {
    const translate = makeTranslator({ class: [{ old: 'blad', new: 'sheet' }] })
    assert.equal(
      translate('.blad{} .bladlink{} .blad-x{} .x blad'),
      '.sheet{} .bladlink{} .blad-x{} .x sheet',
    )
  })
})

describe('Worker recorder', () => {
  test('records the same thing twice, with fixed time and UUIDs, and covers the three forms and the maintenance run', async () => {
    const first = await recordGolden()
    const second = await recordGolden()
    assert.equal(JSON.stringify(first), JSON.stringify(second))
    assert.ok(first.length >= 50)
    const titles = first.map((r) => r.title)
    for (const wanted of [
      'sheet: ok',
      'contact: ok booking',
      'newsletter: ok',
      'maintenance run',
    ]) {
      assert.ok(titles.includes(wanted), wanted)
    }
    assert.deepEqual(diffGolden(first, second), [])
    const changed = JSON.parse(JSON.stringify(second))
    changed[0].response.status = 999
    assert.deepEqual(diffGolden(first, changed), [first[0].title])
    const booking = first.find((r) => r.title === 'contact: ok booking')
    assert.equal(booking.response.status, 200)
    assert.equal(booking.calls.filter((c) => c.url.includes('resend')).length, 2)
    assert.equal(booking.rows.length, 1)
    assert.match(booking.rows[0].id, /^00000000-0000-4000-8000-/)
  })
})

describe('apply.mjs on a small repository', () => {
  const plan = (identifiers) => {
    const layers = [
      'class',
      'cssVar',
      'contentKey',
      'contentValue',
      'apiPath',
      'errorCode',
      'envName',
      'requestField',
      'turnstileAction',
      'dbTable',
      'dbColumn',
      'dbIndex',
      'storageKey',
      'runtimeConfig',
      'dir',
    ]
    return {
      identifier: identifiers.map(([old, to]) => ({ old, new: to, changed: true })),
      file: [
        { old: 'KaartLijst', new: 'CardList', changed: true },
        { old: 'tel-hulp', new: 'count-helper', changed: true },
      ],
      ...Object.fromEntries(layers.map((l) => [l, []])),
      requestField: [{ old: 'naam', new: 'name', changed: true }],
    }
  }
  const makeRepo = (name, files, identifiers) => {
    const root = join(temp, name)
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), body)
    }
    mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
    writeFileSync(
      join(root, 'scripts/rename/plan/rename-plan.json'),
      JSON.stringify(plan(identifiers)),
    )
    const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('add', '-A')
    return root
  }
  const apply = (root, ...extra) =>
    spawnSync(
      process.execPath,
      [new URL('../scripts/rename/apply.mjs', import.meta.url).pathname, '--root', root, ...extra],
      { encoding: 'utf8' },
    )

  const FILES = {
    'app/components/KaartLijst.vue': [
      '<script setup lang="ts">',
      "import { teller } from '../utils/tel-hulp'",
      'const props = defineProps<{ naamLijst: string[]; naam: string }>()',
      "const emit = defineEmits<{ (e: 'kiesNaam', waarde: string): void }>()",
      'const aantalNamen = teller(props.naamLijst)',
      '</script>',
      '<template>',
      '  <ul class="kaart"><li v-for="item in naamLijst" :key="item" @click="emit(\'kiesNaam\', item)">{{ item }} {{ aantalNamen }} {{ naam }}</li></ul>',
      '</template>',
    ].join('\n'),
    'app/pages/index.vue': [
      '<script setup lang="ts">',
      "import { teller } from '~/utils/tel-hulp'",
      "const naamLijst = ['a', 'b']",
      'const hoeveel = teller(naamLijst)',
      '</script>',
      '<template><KaartLijst :naam-lijst="naamLijst" naam="x" @kies-naam="hoeveel" /></template>',
    ].join('\n'),
    'app/utils/tel-hulp.ts': 'export const teller = (lijst: string[]) => lijst.length\n',
    'package.json': JSON.stringify(
      {
        scripts: {
          controle: 'node scripts/controle.mjs',
          generate: 'pnpm controle && nuxt generate',
        },
      },
      null,
      2,
    ),
    'scripts/controle.mjs': 'console.log(1)\n',
  }

  test('moves files, follows imports, renames names, and leaves a name of a later layer alone', () => {
    const root = makeRepo('apply-ok', FILES, [
      ['KaartLijst', 'CardList'],
      ['naamLijst', 'nameList'],
      ['kiesNaam', 'chooseName'],
      ['aantalNamen', 'nameCount'],
      ['teller', 'counter'],
      ['hoeveel', 'howMany'],
      ['lijst', 'list'],
      ['waarde', 'value'],
      ['naam', 'name'],
    ])
    const run = apply(root, '--git')
    assert.equal(run.status, 0, run.stderr + run.stdout)
    assert.ok(existsSync(join(root, 'app/components/CardList.vue')))
    assert.ok(!existsSync(join(root, 'app/components/KaartLijst.vue')))
    assert.ok(existsSync(join(root, 'app/utils/count-helper.ts')))
    const card = readFileSync(join(root, 'app/components/CardList.vue'), 'utf8')
    assert.match(card, /from '\.\.\/utils\/count-helper'/)
    assert.match(
      card,
      /nameList: string\[\]; naam: string/,
      'the request field naam is left for its own layer',
    )
    assert.match(
      card,
      /\(e: 'chooseName', value: string\)/,
      'the event name in defineEmits follows',
    )
    assert.match(card, /v-for="item in nameList"/)
    assert.match(card, /emit\('chooseName', item\)/)
    const page = readFileSync(join(root, 'app/pages/index.vue'), 'utf8')
    assert.match(page, /from '~\/utils\/count-helper'/)
    assert.match(page, /<CardList :name-list="nameList" naam="x" @choose-name="howMany" \/>/)
    const pkg = readFileSync(join(root, 'package.json'), 'utf8')
    assert.match(pkg, /"check": "node scripts\/controle\.mjs"/)
    assert.match(pkg, /pnpm check && nuxt generate/)
  })

  test('stops when two names become one in the same scope', () => {
    const root = makeRepo(
      'apply-collision',
      {
        'app/utils/a.ts':
          'export function f() {\n  const nummer = 1\n  const number = 2\n  return nummer + number\n}\n',
      },
      [['nummer', 'number']],
    )
    const run = apply(root)
    assert.equal(run.status, 1)
    assert.match(run.stderr + run.stdout, /no longer points at the same declaration/)
    assert.match(
      readFileSync(join(root, 'app/utils/a.ts'), 'utf8'),
      /const nummer = 1/,
      'nothing was changed',
    )
  })

  test('stops when a new name is a reserved word, and does not touch names of the platform', () => {
    const root = makeRepo(
      'apply-reserved',
      { 'app/utils/b.ts': "export const wis = (s: string) => s.padStart(3, '0')\n" },
      [
        ['wis', 'delete'],
        ['pad', 'path'],
      ],
    )
    const run = apply(root)
    assert.equal(run.status, 1)
    assert.match(readFileSync(join(root, 'app/utils/b.ts'), 'utf8'), /padStart/)
  })
})

describe('apply-css.mjs on a small repository', () => {
  const classes = [
    ['kaart', 'card'],
    ['kaart__titel', 'card__title'],
    ['knop', 'button'],
    ['melding', 'message'],
    ['melding--fout', 'message--error'],
  ]
  const makeRepo = (name, files) => {
    const root = join(temp, name)
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), body)
    }
    mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
    const empty = (list) => list.map(([old, to]) => ({ old, new: to, changed: true }))
    writeFileSync(
      join(root, 'scripts/rename/plan/rename-plan.json'),
      JSON.stringify({ class: empty(classes), cssVar: empty([['kleur-groen', 'color-green']]) }),
    )
    writeFileSync(
      join(root, 'scripts/rename/glossary.json'),
      readFileSync(new URL('../scripts/rename/glossary.json', import.meta.url)),
    )
    const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('add', '-A')
    return root
  }
  const run = (root) =>
    spawnSync(
      process.execPath,
      [new URL('../scripts/rename/apply-css.mjs', import.meta.url).pathname, '--root', root],
      { encoding: 'utf8' },
    )

  test('renames selectors, custom properties, keyframes, class attributes and class lists, and nothing else', () => {
    const root = makeRepo('css-ok', {
      'app/assets/css/a.css': [
        '/* de .kaart in een commentaar blijft */',
        ':root { --kleur-groen: #0a0; }',
        '.kaart, a.knop:hover { color: var(--kleur-groen); content: ".kaart"; }',
        '.kaart__titel::after { animation: draai 1s; }',
        '@keyframes draai { to { opacity: 1; } }',
        '@media (min-width: 48rem) { .kaart > .melding--fout { margin: 0; } }',
      ].join('\n'),
      'app/components/X.vue': [
        '<script setup lang="ts">',
        "document.documentElement.classList.add('kaart')",
        "const el = document.querySelector('.kaart__titel, .knop')",
        "const tekst = 'een kaart met een knop'",
        '</script>',
        '<template>',
        '  <div class="kaart knop" :class="[\'melding\', { knop: open }, `melding--${soort}`]">kaart</div>',
        '</template>',
        '<style scoped>',
        '.kaart { color: var(--kleur-groen); }',
        '</style>',
      ].join('\n'),
    })
    const out = run(root)
    assert.equal(out.status, 0, out.stderr + out.stdout)
    const css = readFileSync(join(root, 'app/assets/css/a.css'), 'utf8')
    assert.match(css, /\/\* de \.kaart in een commentaar blijft \*\//)
    assert.match(css, /--color-green: #0a0/)
    assert.match(css, /\.card, a\.button:hover \{ color: var\(--color-green\); content: "\.kaart"/)
    assert.match(css, /\.card__title::after \{ animation: spin 1s/)
    assert.match(css, /@keyframes spin/)
    assert.match(css, /\.card > \.message--error/)
    const vue = readFileSync(join(root, 'app/components/X.vue'), 'utf8')
    assert.match(vue, /classList\.add\('card'\)/)
    assert.match(vue, /querySelector\('\.card__title, \.button'\)/)
    assert.match(vue, /'een kaart met een knop'/, 'a text stays')
    assert.match(
      vue,
      /class="card button" :class="\['message', \{ button: open \}, `message--\$\{soort\}`\]">kaart</,
    )
    assert.match(vue, /\.card \{ color: var\(--color-green\); \}/)
    assert.match(out.stdout, /Classes in the plan: 5/)
  })

  test('the translators of the comparison only touch names, not the words of a text', () => {
    const map = {
      class: [
        { old: 'kaart', new: 'card' },
        { old: 'kaart__titel', new: 'card__title' },
      ],
      cssVar: [{ old: 'kleur-groen', new: 'color-green' }],
      keyframes: [{ old: 'draai', new: 'spin' }],
      known: ['knop'],
      values: [],
    }
    const t = makeCssTranslators(map)
    assert.equal(
      t.html('<p class="kaart knop">een kaart</p>'),
      '<p class="card knop">een kaart</p>',
    )
    assert.equal(
      t.css('.kaart{color:var(--kleur-groen)}@keyframes draai{}'),
      '.card{color:var(--color-green)}@keyframes spin{}',
    )
    assert.equal(
      t.js('a={class:`kaart knop`,x:`een kaart`,y:`.kaart__titel`}'),
      'a={class:`card knop`,x:`een kaart`,y:`.card__title`}',
    )
  })
})

describe('apply-ids.mjs on a small repository', () => {
  const makeRepo = (name, files) => {
    const root = join(temp, name)
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), body)
    }
    mkdirSync(join(root, 'scripts/rename'), { recursive: true })
    writeFileSync(
      join(root, 'scripts/rename/glossary.json'),
      readFileSync(new URL('../scripts/rename/glossary.json', import.meta.url)),
    )
    const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('add', '-A')
    return root
  }

  test('renames ids and every reference to them, and not the words of a text', () => {
    const root = makeRepo('ids-ok', {
      'app/app.vue': [
        '<template>',
        '  <a href="#inhoud">Ga naar de inhoud</a>',
        '  <main id="inhoud" tabindex="-1" :aria-labelledby="`${id}-kop`">',
        '    <h2 :id="`${id}-kop`">De inhoud</h2>',
        '    <label for="contact-naam">Naam</label>',
        '    <input id="contact-naam" :aria-describedby="fout ? \'contact-naam-fout\' : undefined" />',
        '    <FormField error-id="contact-naam-fout" />',
        '  </main>',
        '</template>',
        '<script setup lang="ts">',
        "document.getElementById('inhoud')?.focus()",
        "if (location.hash === '#inhoud') go()",
        'const explanationId = `${id}-uitleg`',
        "const tekst = 'de inhoud van de pagina'",
        '</script>',
        '<style>',
        '#inhoud { margin: 0; }',
        '.inhoud { margin: 0; }',
        '</style>',
      ].join('\n'),
    })
    const out = spawnSync(
      process.execPath,
      [new URL('../scripts/rename/apply-ids.mjs', import.meta.url).pathname, '--root', root],
      { encoding: 'utf8' },
    )
    assert.equal(out.status, 0, out.stderr + out.stdout)
    const vue = readFileSync(join(root, 'app/app.vue'), 'utf8')
    assert.match(vue, /<a href="#main-content">Ga naar de inhoud<\/a>/)
    assert.match(
      vue,
      /<main id="main-content" tabindex="-1" :aria-labelledby="`\$\{id\}-heading`">/,
    )
    assert.match(vue, /<h2 :id="`\$\{id\}-heading`">De inhoud<\/h2>/)
    assert.match(vue, /<label for="contact-name">Naam<\/label>/)
    assert.match(
      vue,
      /id="contact-name" :aria-describedby="fout \? 'contact-name-error' : undefined"/,
    )
    assert.match(vue, /error-id="contact-name-error"/)
    assert.match(vue, /getElementById\('main-content'\)/)
    assert.match(vue, /location\.hash === '#main-content'/)
    assert.match(vue, /`\$\{id\}-explanation`/)
    assert.match(vue, /'de inhoud van de pagina'/, 'a text stays')
    assert.match(
      vue,
      /#main-content \{ margin: 0; \}\n\.inhoud \{/,
      'a selector for an id changes, one for a class does not',
    )
  })

  test('the translators of the comparison only touch ids, not the words of a text', () => {
    const map = {
      ids: [
        { old: 'inhoud', new: 'main-content' },
        { old: 'contact-naam-fout', new: 'contact-name-error' },
      ],
      suffixes: [{ old: '-kop', new: '-heading' }],
    }
    const t = makeIdTranslators(map)
    assert.equal(
      t.html(
        '<a href="#inhoud">Ga naar de inhoud</a><main id="inhoud" aria-describedby="contact-naam-fout">',
      ),
      '<a href="#main-content">Ga naar de inhoud</a><main id="main-content" aria-describedby="contact-name-error">',
    )
    assert.equal(
      t.js("a=document.getElementById(`inhoud`),b=`${x}-kop`,c='de inhoud'"),
      "a=document.getElementById(`main-content`),b=`${x}-heading`,c='de inhoud'",
    )
  })
})

describe('apply-content.mjs on a small repository', () => {
  const FILES = {
    'content.config.ts': [
      "import { defineCollection, defineContentConfig, z } from '@nuxt/content'",
      'export default defineContentConfig({',
      '  collections: {',
      '    nummers: defineCollection({',
      "      type: 'page',",
      "      source: { include: 'nummers/*.md', prefix: '/over-de-muziek' },",
      '      schema: z.object({',
      "        kleur: z.enum(['sage', 'lichtgoud']),",
      '        kaartregel: z.string(),',
      '        origineel: z.object({ titel: z.string() }).optional(),',
      '      }),',
      '    }),',
      '  },',
      '})',
    ].join('\n'),
    'content/nummers/a.md': [
      '---',
      'title: "A"',
      'kleur: lichtgoud',
      'kaartregel: "Een regel."',
      'origineel:',
      '  titel: "B"',
      'verhaal: |',
      '  kaartregel: dit is tekst, geen sleutel',
      '---',
      'De tekst onder de kop met kleur: lichtgoud en kaartregel: nog iets.',
    ].join('\n'),
    'app/page.vue': [
      '<script setup lang="ts">',
      "const { data } = await useAsyncData('x', () => queryCollection('nummers').select('path', 'kaartregel').all())",
      'const first = data.value?.[0]?.kaartregel',
      '</script>',
      '<template><p>{{ first }}</p><PageBanner kleur="lichtgoud" /></template>',
    ].join('\n'),
  }
  const makeRepo = (name) => {
    const root = join(temp, name)
    for (const [rel, body] of Object.entries(FILES)) {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), body)
    }
    mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
    writeFileSync(
      join(root, 'scripts/rename/glossary.json'),
      readFileSync(new URL('../scripts/rename/glossary.json', import.meta.url)),
    )
    writeFileSync(
      join(root, 'scripts/rename/plan/rename-plan.json'),
      JSON.stringify({
        class: [],
        cssVar: [],
        contentValue: [{ old: 'lichtgoud', new: 'light-gold', changed: true }],
      }),
    )
    const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('add', '-A')
    return root
  }

  test('renames keys, collections, folders and colour values, and leaves the texts alone', () => {
    const root = makeRepo('content-ok')
    const out = spawnSync(
      process.execPath,
      [new URL('../scripts/rename/apply-content.mjs', import.meta.url).pathname, '--root', root],
      { encoding: 'utf8' },
    )
    assert.equal(out.status, 0, out.stderr + out.stdout)
    const md = readFileSync(join(root, 'content/tracks/a.md'), 'utf8')
    assert.match(md, /^color: light-gold$/m)
    assert.match(md, /^cardLine: "Een regel\."$/m)
    assert.match(md, /^original:\n {2}title: "B"$/m)
    assert.match(
      md,
      /^ {2}kaartregel: dit is tekst, geen sleutel$/m,
      'a line inside a block of text is not a key',
    )
    assert.match(
      md,
      /De tekst onder de kop met kleur: lichtgoud en kaartregel: nog iets\.$/,
      'the text under the front matter is not touched',
    )
    const config = readFileSync(join(root, 'content.config.ts'), 'utf8')
    assert.match(config, /tracks: defineCollection/)
    assert.match(config, /include: 'tracks\/\*\.md'/)
    assert.match(config, /color: z\.enum\(\['sage', 'light-gold'\]\)/)
    assert.match(config, /original: z\.object\(\{ title: z\.string\(\) \}\)/)
    const vue = readFileSync(join(root, 'app/page.vue'), 'utf8')
    assert.match(vue, /queryCollection\('tracks'\)\.select\('path', 'cardLine'\)/)
    assert.match(vue, /\?\.cardLine/)
    assert.match(vue, /<PageBanner color="light-gold" \/>/)
  })

  test('the translators of the comparison read a payload and a SQL row by name, not by position', () => {
    const map = {
      keys: [{ old: 'kaartregel', new: 'cardLine' }],
      collections: [{ old: 'nummers', new: 'tracks' }],
      values: [{ old: 'lichtgoud', new: 'light-gold' }],
      valueKeys: ['kleur'],
    }
    const t = makeContentTranslators(map)
    const old = JSON.stringify([
      { data: 1 },
      { 'nummer-a': 2 },
      { id: 3, kaartregel: 4, kleur: 5 },
      'nummers/nummers/a.md',
      'Een regel.',
      'lichtgoud',
    ])
    const next = JSON.stringify([
      { data: 1 },
      { 'nummer-a': 2 },
      { cardLine: 4, color: 5, id: 3 },
      'tracks/tracks/a.md',
      'Een regel.',
      'light-gold',
    ])
    assert.equal(t.json(old).includes('kaartregel'), false)
    const data = JSON.parse(t.json(old)).data['nummer-a']
    assert.equal(data.cardLine, 'Een regel.')
    assert.equal(data.kleur, 'light-gold', 'the colour value follows')
    assert.equal(data.id, 'tracks/tracks/a.md', 'the collection in an id follows')
    // the same data in another order and with other indexes is the same
    assert.equal(t.json(old), t.canonJson(next.replace('"color"', '"kleur"')))
    assert.match(t.json(old), /"cardLine": "Een regel\."/)
  })
})

describe('class-names.mjs', () => {
  const site = (name, cls, css) =>
    writeSite(name, {
      'index.html': `<p class="${cls}">x</p><style>${css}</style>`,
      '_nuxt/a.css': css,
    })

  test('reads class names in HTML attributes, style blocks and CSS selectors, and not in comments, strings or values', () => {
    assert.deepEqual(
      [...selectorClasses('/* .x */ .a:hover, .b > .c{content:".d";margin:.5rem}')].sort(),
      ['a', 'b', 'c'],
    )
    const names = classNamesOf(site('cn-read', 'one two', '.three{color:red}'))
    assert.deepEqual([...names].sort(), ['one', 'three', 'two'])
  })

  test('a class that is renamed shows up unless it is allowed, and an allowed one does not', () => {
    const before = classNamesOf(
      site('cn-old', 'with-script banner--lichtgoud', '.with-script{a:b}.banner--lichtgoud{a:b}'),
    )
    const after = classNamesOf(
      site(
        'cn-new',
        'with-out-script banner--light-gold',
        '.with-out-script{a:b}.banner--light-gold{a:b}',
      ),
    )
    const unallowed = classDifferences(before, after, { 'banner--lichtgoud': 'banner--light-gold' })
    assert.deepEqual(unallowed.removed, ['with-script'])
    assert.deepEqual(unallowed.added, ['with-out-script'])
    const allowed = classDifferences(before, after, {
      'banner--lichtgoud': 'banner--light-gold',
      'with-script': 'with-out-script',
    })
    assert.deepEqual(allowed, { removed: [], added: [] })
  })
})

describe('step 4: the names of the Worker', () => {
  test('no table maps a name to itself or two names to one', () => {
    for (const [name, table] of Object.entries(workerNames)) {
      if (name === 'ALL_STRINGS' || name === 'DATA_KEY_STARTS') continue
      const entries = Object.entries(table)
      // 'contact' is the same in both languages: only the kinds, the actions and the values of the SQL hold it
      if (!['KINDS', 'ACTIONS', 'SQL_VALUES'].includes(name))
        for (const [from, to] of entries) assert.notEqual(from, to, `${name}: ${from}`)
      // the kinds of a message and the actions of a form may share a target (newsletter), the other tables may not
      if (!['KINDS', 'ACTIONS', 'SQL_VALUES', 'SQL_WORDS', 'DATA_KEYS'].includes(name))
        assert.equal(new Set(Object.values(table)).size, entries.length, name)
    }
  })

  test('translates a record of the old Worker: answer, SQL, rows, Brevo and the key of a mail; the mail itself stays', () => {
    const mail = '{"from":"a","text":"Dag bladmuziek naam"}'
    const old = {
      title: 'sheet: ok',
      response: { status: 404, headers: {}, body: '{"fout":"geen_bestand","veld":"naam"}' },
      calls: [
        {
          url: 'https://api.resend.com/emails',
          headers: { 'idempotency-key': 'x-hoofd' },
          body: mail,
        },
        {
          url: 'https://api.brevo.com/v3/contacts',
          headers: {},
          body: '{"email":"a","attributes":{"BRON":"bladmuziek:hart","AANGEMELD_OP":"2026-11-24"}}',
        },
      ],
      sql: [
        {
          sql: "INSERT INTO berichten (id, soort, onderwerp, status_hoofd) VALUES (?1, ?2, ?3, 'wacht')",
          binds: ['i', 'bladmuziek', 'vraag'],
        },
        { sql: 'SELECT count(*) FROM berichten' },
      ],
      rows: [
        { id: 'i', soort: 'nieuwsbrief', extra: '{"nieuwsbrief":true}', status_tweede: 'nvt' },
      ],
      bucketKeys: ['bladmuziek/hart.pdf'],
    }
    const next = mapScenario(old)
    assert.equal(next.response.body, '{"error":"no_file","field":"name"}')
    assert.equal(next.calls[0].body, mail)
    assert.equal(next.calls[0].headers['idempotency-key'], 'x-primary')
    assert.equal(
      next.calls[1].body,
      '{"email":"a","attributes":{"SOURCE":"sheet-music:hart","SUBSCRIBED_AT":"2026-11-24"}}',
    )
    assert.equal(
      next.sql[0].sql,
      "INSERT INTO messages (id, kind, subject, status_primary) VALUES (?1, ?2, ?3, 'pending')",
    )
    assert.deepEqual(next.sql[0].binds, ['i', 'sheet_music', 'question'])
    assert.equal(next.sql[1].sql, 'SELECT count(*) FROM messages')
    assert.deepEqual(next.rows[0], {
      id: 'i',
      kind: 'newsletter',
      extra: '{"newsletter":true}',
      status_secondary: 'not_applicable',
    })
    // a pdf that is not there is looked for in both places
    assert.deepEqual(next.bucketKeys, ['sheet-music/hart.pdf', 'bladmuziek/hart.pdf'])
  })

  test('translates a recording of the forms: path, field names, subject and the stored key', () => {
    const next = mapInteractions({
      'contact: booking': {
        fields: ['contact-datumtijd', 'contact-email'],
        sent: [
          {
            method: 'POST',
            path: '/api/nieuwsbrief',
            body: { voornaam: 'waarde contact-plaats', onderwerp: 'boeking' },
          },
        ],
      },
      'cookies: Weigeren': { stored: '[["mm-keuze","{}"]]' },
    })
    assert.deepEqual(next['contact: booking'].fields, ['contact-dateTime', 'contact-email'])
    assert.deepEqual(next['contact: booking'].sent[0], {
      method: 'POST',
      path: '/api/newsletter',
      body: { firstName: 'waarde contact-place', subject: 'booking' },
    })
    assert.equal(next['cookies: Weigeren'].stored, '[["mm-consent","{}"]]')
  })

  test('compare --worker-map: names of controls, values and paths in the HTML, and the keys of the payload as data', () => {
    const t = makeWorkerTranslators()
    assert.equal(
      t.html(
        '<form action="/api/nieuwsbrief"><input name="voornaam"><input name="onderwerp" value="vraag"><p name="x">naam</p>',
      ),
      '<form action="/api/newsletter"><input name="firstName"><input name="subject" value="question"><p name="x">naam</p>',
    )
    // the order of the keys of the payload does not matter, the names do
    const payload = (keys) => JSON.stringify([['ShallowReactive', 1], keys])
    assert.equal(
      t.json(JSON.stringify([{ 'home-nummers': 1, 'nummer-x': 2 }, 'a', 'b'])),
      t.canonJson(JSON.stringify([{ 'track-x': 2, 'home-tracks': 1 }, 'a', 'b'])),
    )
    assert.ok(payload({}))
  })
})

describe('comments.mjs (step 5)', () => {
  test('finds the comments of every kind and not the marks inside strings, templates or regular expressions', () => {
    const code =
      "const a = 'x // no' // one\nconst b = `${1} /* no */` /* two */\nconst c = /\\/\\/ x/ // three\n"
    assert.deepEqual(
      commentsOf('a.ts', code).map((c) => c.text),
      [' one', ' two ', ' three'],
    )
    assert.deepEqual(
      commentsOf('a.css', 'a{} /* x */').map((c) => c.kind),
      ['block'],
    )
    assert.deepEqual(
      commentsOf('a.yml', 'a: 1 # x\nb: "# no"\n# y').map((c) => c.text),
      [' x', ' y'],
    )
    const vue =
      '<script setup lang="ts">\n// s\n</script>\n<template><!-- t --><p/></template>\n<style>\n/* c */\n</style>\n'
    assert.deepEqual(
      commentsOf('a.vue', vue)
        .map((c) => c.kind)
        .sort(),
      ['block', 'html', 'line'],
    )
  })

  test('apply replaces whole comments, and refuses a change in the code', () => {
    const code = 'const a = 1 // Een regel\n/* Een\n   blok */\nconst b = 2\n'
    const { out, count } = applyTo('a.mjs', code, { 0: '// One line', 1: '/* A\n   block */' })
    assert.equal(count, 2)
    assert.equal(out, 'const a = 1 // One line\n/* A\n   block */\nconst b = 2\n')
    assert.ok(sameCode('a.mjs', code, out))
    assert.ok(!sameCode('a.mjs', code, out.replace('const b = 2', 'const b = 3')))
    assert.throws(() => applyTo('a.mjs', code, { 0: 'One line' }), /must start with/)
    assert.equal(strip('a.mjs', code), 'const a = 1\nconst b = 2\n')
  })

  test('the text format round trips, and Dutch is told from English', () => {
    const entries = [
      [
        'a.mjs',
        [
          [0, '// one'],
          [3, '/* two\n   lines */'],
        ],
      ],
    ]
    assert.deepEqual(fromText(toText(entries)), {
      'a.mjs': { 0: '// one', 3: '/* two\n   lines */' },
    })
    assert.ok(looksDutch(' Een regel met de tekst van het formulier'))
    assert.ok(!looksDutch(' A line with the text of the form'))
    assert.ok(looksDutch(' De kop'))
  })
})

describe('strings.mjs (step 5b)', () => {
  const test_ = `import assert from 'node:assert/strict'
import { test, describe } from 'node:test'
describe('een groep', () => {
  test('een titel', () => {
    assert.equal(a, 1, 'een melding')
    assert.deepEqual(b, [1], \`de waarde is \${b}\`)
    assert.equal(c, 'geen melding: een waarde')
  })
})
`
  const script = `const errors = []
function check(fout) {
  fout(\`een fout bij \${naam}\`)
  errors.push('een andere fout')
  console.log('Klaar: ' + n + ' dingen')
  throw new Error('stop')
}
`
  const texts = (file, source) => targetsOf(file, source).map((t) => source.slice(t.start, t.end))

  test('finds the titles and messages of a test and the messages of a script, and not the values that are compared', () => {
    assert.deepEqual(texts('a.test.mjs', test_), [
      "'een groep'",
      "'een titel'",
      "'een melding'",
      '`de waarde is ${b}`',
    ])
    assert.deepEqual(texts('scripts/x.mjs', script), [
      '`een fout bij ${naam}`',
      "'een andere fout'",
      "'Klaar: ' + n + ' dingen'",
      "'stop'",
    ])
  })

  test('replaces whole texts, keeps the ${} parts, and refuses a change in the code', () => {
    const next = applyStrings('a.test.mjs', test_, { 0: "'a group'", 3: '`the value is ${b}`' })
    assert.equal(next.count, 2)
    assert.ok(sameStrings('a.test.mjs', test_, next.out))
    assert.ok(next.out.includes("describe('a group'"))
    // a different expression inside ${} or a changed value that is compared is code, not text
    assert.ok(!sameStrings('a.test.mjs', test_, test_.replace('${b}', '${c}')))
    assert.ok(!sameStrings('a.test.mjs', test_, test_.replace("'geen melding: een waarde'", "'x'")))
    // a text inside an expression of a template may change (it is masked)
    const withFallback = "test('t', () => assert.ok(a, `x ${a ? b : 'een woord'}`))"
    assert.ok(sameStrings('b.test.mjs', withFallback, withFallback.replace('een woord', 'a word')))
  })

  test('the check for Dutch catches short sentences with one function word, and not English or quoted Dutch', () => {
    for (const dutch of [
      'de grens ligt op 30 dagen (dag in Europe/Amsterdam): jonger blijft leesbaar',
      'gewone namen staan in de aanhef',
      'Resend: daglimiet of maandlimiet geeft 503, een andere fout 502',
      'afgekeurd: mislukt en meteen gewist',
      'de PUT mislukt tijdelijk of voorgoed',
      'lang gedachtestreepje, gebruik een komma, punt of haakjes',
      '`${naam} ontbreekt`',
    ])
      assert.ok(looksDutchStrict(dutch), dutch)
    for (const fine of [
      'the limit is at 30 days (day in Europe/Amsterdam): younger stays readable',
      'a pdf in another place is not found: 404, no mail',
      "normal names are in the greeting: 'Dag <name>,'",
      'no link to Over de muziek in the content',
      'the heading above the lyrics must be "Liedtekst"',
      'failed temporarily or permanent: delayed or permanent',
    ])
      assert.ok(!looksDutchStrict(fine), fine)
  })
})
