// Applies step 4 of the rename: the Worker, its interface with the forms of the site, and the database, together (they roll out together).
// The names are in worker-names.mjs. This script:
//   1. renames the identifiers (fields of the request and the answer, columns of the rows, the settings and bindings, the attributes
//      of Brevo) with apply.mjs --only-names, which checks per file that every name still points at the same declaration;
//   2. renames the strings that are names of the interface: the codes of the errors, the names of the fields, the values of the
//      subject, the statuses of a mail, the kinds of a message, the names of the Turnstile actions, the paths of the endpoints,
//      the keys of useAsyncData and the key of the stored consent;
//   3. rewrites the SQL (the table, the columns, the values) in the strings of the code;
//   4. renames the settings in wrangler.jsonc and the README, the names of the form controls in the templates, and the table of names
//      of the recorder of the Worker.
// Text for visitors (the mails, the texts of the forms) is not touched. Everything that looks like a name and was not changed is in
// the report.
//
// Usage: node scripts/rename/apply-worker.mjs [--root <dir>] [--report <file>] [--dry]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'
import {
  ACTIONS,
  DATA_KEYS,
  DATA_KEY_STARTS,
  ERROR_CODES,
  FIELD_STRINGS,
  IDENTIFIERS,
  KINDS,
  PATHS,
  SQL_VALUES,
  SQL_WORDS,
  STORAGE_KEYS,
  VALUE_STRINGS,
} from './worker-names.mjs'

const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1]
}
const root = flag('--root') ?? process.cwd()
const dry = args.includes('--dry')
const reportFile = flag('--report')
const here = dirname(fileURLToPath(import.meta.url))
const read = (f) => readFileSync(join(root, f), 'utf8')
// the tools and their tests name the old and the new names on purpose: they are not renamed
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .filter((f) => !f.startsWith('scripts/rename/') && f !== 'tests/rename-tools.test.mjs')

const log = { counts: new Map(), review: [] }
const note = (file, kind, n = 1) => {
  const e = log.counts.get(file) ?? {}
  e[kind] = (e[kind] ?? 0) + n
  log.counts.set(file, e)
}

// ---- which files get which names ----------------------------------------------------------------------------------------------
const WORKER = tracked.filter((f) => /^worker\/.*\.mjs$/.test(f))
const FORM_FILES = [
  'app/components/ContactForm.vue',
  'app/components/SheetMusicForm.vue',
  'app/components/NewsletterForm.vue',
  'app/composables/useFormSubmission.ts',
  'app/contact-texts.ts',
].filter((f) => tracked.includes(f))
// only these values belong to the forms: 'vraag' and 'boeking' are also states of the cookie card, 'aan' and 'later' are words
const FORM_VALUES = new Set(['vraag', 'boeking'])
const DATA_KEY_FILES = tracked.filter(
  (f) => /^app\/(pages|components)\//.test(f) && f.endsWith('.vue'),
)
const STORAGE_FILES = ['app/analytics/core.ts', 'tests/analytics-core.test.mjs'].filter((f) =>
  tracked.includes(f),
)
// the check of the output (scripts/check-output.mjs) names the controls of the forms as the HTML shows them
const OUTPUT_CHECK = 'scripts/check-output.mjs'
const PATH_FILES = tracked.filter(
  (f) =>
    f === OUTPUT_CHECK ||
    (/^(worker|app|tests)\//.test(f) &&
      /\.(mjs|ts|vue)$/.test(f) &&
      !f.startsWith('app/bronafbeeldingen')),
)

// 'aantal' is the number of visitors of a booking (audience) everywhere, but in maintenance.mjs it is a helper that counts the rows
// that a statement changed
// (the prop 'naam' of the component Icon is not of this step: a name that maps to itself stays)
const FILE_OVERRIDES = {
  'worker/maintenance.mjs': { aantal: 'count' },
  'app/pages/over-de-muziek/[slug].vue': { naam: 'naam' },
}

// The identifiers are renamed in the Worker, its tests and the files of the forms and of the answer of the Worker only: the local names
// of the other files (the track pages, the checks) are for the sweep at the end of the rename
const IDENTIFIER_FILES = [
  '^worker/',
  '^app/components/(ContactForm|SheetMusicForm|NewsletterForm|FormField|FormMessage)\\.vue$',
  '^app/pages/over-de-muziek/\\[slug\\]\\.vue$',
  '^app/composables/useFormSubmission\\.ts$',
  '^app/(contact|newsletter|sheet-music)-texts\\.ts$',
]

// ---- strings -------------------------------------------------------------------------------------------------------------------
const SQL_KEYWORD = /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|WHERE|PRAGMA|CASE|WHEN|THEN|ELSE)\b/
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SQL_WORD_RE = new RegExp(
  `(?<![\\w$'])(${Object.keys(SQL_WORDS).map(escapeRe).join('|')})(?![\\w'])`,
  'g',
)
const SQL_VALUE_RE = new RegExp(`'(${Object.keys(SQL_VALUES).map(escapeRe).join('|')})'`, 'g')
const rewriteSql = (text) =>
  text
    .replace(SQL_VALUE_RE, (m, v) => `'${SQL_VALUES[v]}'`)
    .replace(SQL_WORD_RE, (m, w) => SQL_WORDS[w])

// What a string 'bladmuziek' or 'nieuwsbrief' is: a kind of message (the column), or the name of a Turnstile action
function roleOf(n, sf) {
  const p = n.parent
  if (ts.isPropertyAssignment(p) && p.name.getText(sf) === 'kind') return 'kind'
  if (ts.isPropertyAssignment(p) && p.name.getText(sf) === 'action') return 'action'
  if (ts.isVariableDeclaration(p) && /ACTION/.test(p.name.getText(sf))) return 'action'
  if (ts.isBinaryExpression(p)) {
    const other = p.left === n ? p.right : p.left
    if (/(^|\.)kind$/.test(other.getText(sf))) return 'kind'
  }
  return null
}

function scriptEdits(code, file, kind, offset, edits) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
  const isWorker = WORKER.includes(file)
  const isForm = FORM_FILES.includes(file)
  const at = (n) => offset + n.getStart(sf) + 1
  const edit = (n, text, what) => {
    edits.push({ start: at(n), end: at(n) + n.text.length, text })
    note(file, what)
  }
  const stringRule = (n) => {
    const s = n.text
    if (isWorker || isForm) {
      if (s in ERROR_CODES) return edit(n, ERROR_CODES[s], 'errorCodes')
      if (s in KINDS || s in ACTIONS) {
        const role = roleOf(n, sf)
        if (role === 'kind' && s in KINDS) return edit(n, KINDS[s], 'kinds')
        if (role === 'action' && s in ACTIONS) return edit(n, ACTIONS[s], 'actions')
        if (s === 'contact') return
        if (s in FIELD_STRINGS) return edit(n, FIELD_STRINGS[s], 'fields')
        return log.review.push({ file, text: `'${s}' (kind or action?)` })
      }
      if (s in FIELD_STRINGS) return edit(n, FIELD_STRINGS[s], 'fields')
    }
    // a JSON text in a fixture ('{"nieuwsbrief":true}' in the column extra): its keys are fields
    if (isWorker && /^\s*[{[]/.test(s) && /"\w+"\s*:/.test(s)) {
      const raw = code.slice(n.getStart(sf) + 1, n.getEnd() - 1)
      const next = raw.replace(/(\\?")(\w+)(\\?"\s*:)/g, (m, a, key, b) =>
        key in FIELD_STRINGS ? `${a}${FIELD_STRINGS[key]}${b}` : m,
      )
      if (next !== raw) {
        edits.push({ start: at(n), end: at(n) + raw.length, text: next })
        return note(file, 'json')
      }
    }
    if (file === OUTPUT_CHECK && s in FIELD_STRINGS) return edit(n, FIELD_STRINGS[s], 'fields')
    if (isWorker && s.startsWith('bladmuziek:')) {
      edits.push({ start: at(n), end: at(n) + 'bladmuziek'.length, text: 'sheet-music' })
      return note(file, 'values')
    }
    // the files of the sheet music in the fixtures of the tests (the Worker itself still falls back on the old place)
    if (isWorker && file.endsWith('.test.mjs') && s.startsWith('bladmuziek/')) {
      edits.push({ start: at(n), end: at(n) + 'bladmuziek'.length, text: 'sheet-music' })
      return note(file, 'r2')
    }
    // the prefixes of the names of the rate limits in the tests (startsWith('LIMIET_NIEUWSBRIEF_'))
    if (isWorker && s in IDENTIFIERS && /^([a-z]+_[a-z_]+|[A-Z][A-Z0-9_]+)$/.test(s))
      return edit(n, IDENTIFIERS[s], 'names')
    if (isWorker && /^LIMIET_/.test(s)) {
      const next = s
        .replace(/^LIMIET_NIEUWSBRIEF/, 'RATE_LIMIT_NEWSLETTER')
        .replace(/^LIMIET_/, 'RATE_LIMIT_')
      return edit(n, next, 'names')
    }
    // the table and the columns as strings (a list of columns, table_info)
    if (isWorker && s in SQL_WORDS && !(s in FIELD_STRINGS)) return edit(n, SQL_WORDS[s], 'names')
    // the name of a column or of a setting as a string (a list of columns, `delete env['LIMIET_IP']`, an attribute of Brevo)
    if (isWorker && s in IDENTIFIERS && /^([a-z]+_[a-z_]+|[A-Z][A-Z0-9_]+)$/.test(s))
      return edit(n, IDENTIFIERS[s], 'names')
    if (isWorker && s in VALUE_STRINGS) return edit(n, VALUE_STRINGS[s], 'values')
    if (isForm && FORM_VALUES.has(s)) return edit(n, VALUE_STRINGS[s], 'values')
    if (DATA_KEY_FILES.includes(file) && s in DATA_KEYS) return edit(n, DATA_KEYS[s], 'dataKeys')
    if (STORAGE_FILES.includes(file) && s in STORAGE_KEYS)
      return edit(n, STORAGE_KEYS[s], 'storageKeys')
    // a path of an endpoint, also inside a longer string
    for (const [from, to] of Object.entries(PATHS)) {
      const i = s.indexOf(from)
      if (i !== -1 && PATH_FILES.includes(file)) {
        edits.push({ start: at(n) + i, end: at(n) + i + from.length, text: to })
        note(file, 'paths')
      }
    }
    if (SQL_KEYWORD.test(s)) {
      const next = rewriteSql(s)
      if (next !== s) {
        edits.push({ start: at(n), end: at(n) + s.length, text: next })
        note(file, 'sql')
      }
    }
  }
  const walk = (n) => {
    if (ts.isRegularExpressionLiteral(n) && isWorker && SQL_KEYWORD.test(n.text)) {
      const next = rewriteSql(n.text)
      if (next !== n.text) {
        edits.push({ start: offset + n.getStart(sf), end: offset + n.getEnd(), text: next })
        note(file, 'sql')
      }
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      // a template without ${} is text, and is checked for SQL on the raw source (escapes could make a difference)
      if (ts.isNoSubstitutionTemplateLiteral(n) && SQL_KEYWORD.test(n.text)) {
        const raw = code.slice(n.getStart(sf) + 1, n.getEnd() - 1)
        const next = rewriteSql(raw)
        if (next !== raw) {
          edits.push({
            start: offset + n.getStart(sf) + 1,
            end: offset + n.getEnd() - 1,
            text: next,
          })
          note(file, 'sql')
        }
      } else stringRule(n)
    } else if (ts.isTemplateExpression(n)) {
      const pieces = [n.head, ...n.templateSpans.map((span) => span.literal)]
      const raw = (piece) =>
        code.slice(
          piece.getStart(sf) + 1,
          piece.getEnd() - (piece === n.templateSpans.at(-1)?.literal ? 1 : 2),
        )
      const sql = pieces.some((piece) => SQL_KEYWORD.test(piece.text))
      for (const piece of pieces) {
        const start = offset + piece.getStart(sf) + 1
        const text = raw(piece)
        if (sql) {
          const next = rewriteSql(text)
          if (next !== text) {
            edits.push({ start, end: start + text.length, text: next })
            note(file, 'sql')
          }
        }
        // a path of an endpoint in a template (`${SITE}/api/bladmuziek`)
        if (PATH_FILES.includes(file))
          for (const [from, to] of Object.entries(PATHS)) {
            const i = text.indexOf(from)
            if (i !== -1) {
              edits.push({ start: start + i, end: start + i + from.length, text: to })
              note(file, 'paths')
            }
          }
        // the key of a message in Brevo: `bladmuziek:${...}`, the mails of a message: `-hoofd`, the keys of useAsyncData
        if (piece === n.head && isWorker && text.startsWith('bladmuziek:')) {
          edits.push({ start, end: start + 'bladmuziek'.length, text: 'sheet-music' })
          note(file, 'values')
        }
        if (isWorker && /^-(hoofd|tweede)\b/.test(text)) {
          const key = text.match(/^-(hoofd|tweede)/)[1]
          edits.push({ start: start + 1, end: start + 1 + key.length, text: VALUE_STRINGS[key] })
          note(file, 'values')
        }
        if (piece === n.head && DATA_KEY_FILES.includes(file))
          for (const [from, to] of Object.entries(DATA_KEY_STARTS))
            if (text.startsWith(from)) {
              edits.push({ start, end: start + from.length, text: to })
              note(file, 'dataKeys')
            }
      }
      n.templateSpans.forEach((span) => walk(span.expression))
      return
    }
    ts.forEachChild(n, walk)
  }
  walk(sf)
}

// the names of the form controls in a template: name="naam"
function vueEdits(source, file, edits) {
  const { descriptor } = parseSfc(source, { filename: file })
  for (const block of [descriptor.script, descriptor.scriptSetup])
    if (block) scriptEdits(block.content, file, ts.ScriptKind.TS, block.loc.start.offset, edits)
  const tpl = descriptor.template?.ast
  if (!tpl || !FORM_FILES.includes(file)) return
  // a name in an expression of the template (`onderwerp === 'boeking'`)
  const expression = (exp) => {
    const code = `(${exp.content})`
    const sf = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const visit = (n) => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        const to =
          FIELD_STRINGS[n.text] ??
          (FORM_VALUES.has(n.text) ? VALUE_STRINGS[n.text] : undefined) ??
          ERROR_CODES[n.text]
        if (to) {
          const start = exp.loc.start.offset - 1 + n.getStart(sf) + 1
          edits.push({ start, end: start + n.text.length, text: to })
          note(file, 'templateStrings')
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }
  const walk = (node) => {
    if (node.type === 1)
      for (const p of node.props) if (p.type === 7 && p.exp?.content) expression(p.exp)
    if (node.type === 5 && node.content?.content) expression(node.content)
    if (node.type === 1)
      for (const p of node.props) {
        if (p.type === 6 && p.name === 'name' && p.value && p.value.content in FIELD_STRINGS) {
          edits.push({
            start: p.value.loc.start.offset + 1,
            end: p.value.loc.end.offset - 1,
            text: FIELD_STRINGS[p.value.content],
          })
          note(file, 'controls')
        }
        // value="vraag" and value="boeking" of the radio buttons
        if (p.type === 6 && p.name === 'value' && p.value && FORM_VALUES.has(p.value.content)) {
          edits.push({
            start: p.value.loc.start.offset + 1,
            end: p.value.loc.end.offset - 1,
            text: VALUE_STRINGS[p.value.content],
          })
          note(file, 'controls')
        }
      }
    for (const c of node.children ?? []) walk(c)
  }
  walk(tpl)
}

function applyEdits(text, edits, file) {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end)
  const unique = sorted.filter(
    (e, i) => !(i > 0 && sorted[i - 1].start === e.start && sorted[i - 1].end === e.end),
  )
  let out = text
  let last = Infinity
  for (const e of unique) {
    if (e.end > last) throw new Error(`overlapping edits in ${file} at ${e.start}`)
    out = out.slice(0, e.start) + e.text + out.slice(e.end)
    last = e.start
  }
  return out
}

// ---- text files (wrangler.jsonc, the README, the output check) ------------------------------------------------------------------
const ENV_NAMES = Object.entries(IDENTIFIERS).filter(
  ([old]) => /^[A-Z][A-Z0-9_]+$/.test(old) && !['ONDERWERPEN', 'BOEKINGSVELDEN'].includes(old),
)
const ENV_RE = new RegExp(
  `(?<![\\w])(${ENV_NAMES.map(([o]) => escapeRe(o)).join('|')})(?![\\w])`,
  'g',
)
const renameEnv = (text, file) =>
  text.replace(ENV_RE, (m) => (note(file, 'settings'), IDENTIFIERS[m]))

// The README holds the SQL of the table (one source with the code): the old SCHEMA of worker/storage.mjs is replaced by the new one
const SCHEMA_RE = /export const SCHEMA = `([\s\S]*?)`/
const oldSchema = (() => {
  try {
    return execFileSync('git', ['show', 'HEAD:worker/storage.mjs'], {
      cwd: root,
      encoding: 'utf8',
    }).match(SCHEMA_RE)?.[1]
  } catch {
    return undefined
  }
})()
function replaceSchema(text) {
  const next = read('worker/storage.mjs').match(SCHEMA_RE)?.[1]
  if (!oldSchema || !next || !text.includes(oldSchema))
    throw new Error('README.md: the SQL of the table was not found')
  note('README.md', 'schema')
  return text.replace(oldSchema, next)
}

// The code spans and the SQL blocks of the README: the names of the interface and of the database in them
const SPAN = /(```[\s\S]*?```|`[^`\n]+`)/g
const README_ALIASES = { maand: 'month', aantal: 'total', nummer: 'track' }
const README_EXACT = {
  ...Object.fromEntries(['wacht', 'verzonden', 'mislukt', 'nvt'].map((k) => [k, VALUE_STRINGS[k]])),
  '<id>-hoofd': '<id>-primary',
  '<id>-tweede': '<id>-secondary',
  'later: true': 'delayed: true',
  'bladmuziek:<nummer>': 'sheet-music:<track>',
}
function renameReadmeCode(text) {
  return text.replace(SPAN, (span) => {
    const tick = span.startsWith('```') ? '```' : '`'
    let inner = span.slice(tick.length, span.length - tick.length)
    const exact = README_EXACT[inner] ?? SQL_WORDS[inner]
    if (exact) inner = exact
    else {
      // only SQL (a statement, or a condition like soort = 'bladmuziek') is rewritten: a block of something else can hold the word 'dag';
      // the comments of a block (-- ...) are text and stay
      if (SQL_KEYWORD.test(inner) || (tick === '`' && /^\w+ = '[\w-]+'$/.test(inner)))
        inner = inner
          .split('\n')
          .map((line) => (line.trimStart().startsWith('--') ? line : rewriteSql(line)))
          .join('\n')
      if (SQL_KEYWORD.test(inner))
        inner = inner.replace(/\bAS (maand|aantal|nummer)\b/g, (m, a) => `AS ${README_ALIASES[a]}`)
      if (SQL_KEYWORD.test(inner))
        inner = inner.replace(
          /\b(maand|aantal|nummer)\b(?=,| FROM| DESC|;)/g,
          (m, a) => README_ALIASES[a],
        )
    }
    const out = `${tick}${inner}${tick}`
    if (out !== span) note('README.md', 'code')
    return out
  })
}

// Sentences of the README that name the interface in prose (every pair must be found: a change in the README shows here)
const README_TEXT = [
  [
    '`bladmuziek/<bestandsnaam van het nummer>.pdf` (bijvoorbeeld `bladmuziek/hart-van-glas.pdf`)',
    '`sheet-music/<bestandsnaam van het nummer>.pdf` (bijvoorbeeld `sheet-music/hart-van-glas.pdf`)',
  ],
  [
    'met een map `bladmuziek` (door de eigenaar aangemaakt)',
    "met een map `sheet-music` (de eigenaar kopieert de pdf's van de oude map `bladmuziek` hierheen; zolang ze alleen daar staan, probeert de Worker die map als tweede plek, zie `worker/sheet-music.mjs`)",
  ],
  ['in de map `bladmuziek` en `bladmuziek: true`', 'in de map `sheet-music` en `bladmuziek: true`'],
  ['actie `bladmuziek` (`data-action`)', 'actie `sheet-music` (`data-action`)'],
  ['moet de actie `bladmuziek` meegeven', 'moet de actie `sheet-music` meegeven'],
  ['`data-action="nieuwsbrief"`', '`data-action="newsletter"`'],
  ['eigen actie `nieuwsbrief`', 'eigen actie `newsletter`'],
  ['Staat hij op `aan`', 'Staat hij op `on`'],
  ['op `aan` staat in `wrangler.jsonc`', 'op `on` staat in `wrangler.jsonc`'],
  ['`SOURCE` = `formulier`', '`SOURCE` = `form`'],
  ["`subject = 'formulier'`", "`subject = 'form'`"],
  ['(`contact`, `bladmuziek` of `nieuwsbrief`)', '(`contact`, `sheet_music` of `newsletter`)'],
  ['(`vraag`, `boeking` of het nummer)', '(`question`, `booking` of het nummer)'],
  ['onderwerp (`vraag` of `boeking`)', 'onderwerp (`question` of `booking`)'],
  ['bij `boeking` zes extra', 'bij `booking` zes extra'],
  [
    '(`datumtijd`, `plaats`, `gelegenheid`, `aantal`, `speeltijden`, `budget`; elk tot 100 tekens, `speeltijden` tot 200)',
    '(`dateTime`, `place`, `occasion`, `audience`, `playTimes`, `budget`; elk tot 100 tekens, `playTimes` tot 200)',
  ],
]
function renameReadmeText(text) {
  let out = text
  for (const [from, to] of README_TEXT) {
    if (!out.includes(from)) throw new Error(`README.md: not found: ${from}`)
    out = out.split(from).join(to)
    note('README.md', 'text')
  }
  return out
}

// ---- the specific places ---------------------------------------------------------------------------------------------------
// The files of the sheet music move from bladmuziek/ to sheet-music/ in the bucket: the owner copies them when it suits; until then the
// Worker finds them in the old place. Remove the second get() when they are all moved.
const R2_PATCH = {
  file: 'worker/sheet-music.mjs',
  from: /const file = await env\.SHEET_MUSIC\.get\(`bladmuziek\/\$\{(\w+)\}\.pdf`\)/,
  to: (m, name) =>
    `// The files move from bladmuziek/ to sheet-music/ in the bucket: until they are all moved, the old place is tried when the new one\n  // has nothing (remove the second get() then).\n  const file =\n    (await env.SHEET_MUSIC.get(\`sheet-music/\${${name}}.pdf\`)) ??\n    (await env.SHEET_MUSIC.get(\`bladmuziek/\${${name}}.pdf\`))`,
}

// ---- run ---------------------------------------------------------------------------------------------------------------------------
const run = (script, ...extra) =>
  execFileSync(process.execPath, [join(here, script), '--root', root, ...extra], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

const lines = ['# Worker rename report (apply-worker.mjs)', '']
lines.push(
  `Identifiers: ${Object.keys(IDENTIFIERS).length}. Error codes: ${Object.keys(ERROR_CODES).length}. Fields: ${Object.keys(FIELD_STRINGS).length}.`,
  '',
)
if (dry) {
  console.log(lines.slice(0, 3).join('\n'))
  process.exit(0)
}

// 1. the identifiers
mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
const namesFile = join(root, 'scripts/rename/plan/worker-pairs.json')
writeFileSync(
  namesFile,
  `${JSON.stringify({ pairs: IDENTIFIERS, fileOverrides: FILE_OVERRIDES, files: IDENTIFIER_FILES }, null, 1)}\n`,
)
run(
  'apply.mjs',
  '--only-names',
  namesFile,
  '--report',
  join(root, 'scripts/rename/plan/worker-identifiers-report.md'),
)

// 2 and 3. the strings and the SQL, the templates
const files = tracked.filter(
  (f) =>
    f === OUTPUT_CHECK ||
    (/^(worker|app|tests)\//.test(f) &&
      ['.vue', '.ts', '.mjs'].includes(extname(f)) &&
      !f.startsWith('app/bronafbeeldingen')),
)
for (const file of files) {
  const path = join(root, file)
  if (!existsSync(path)) continue
  const text = readFileSync(path, 'utf8')
  const edits = []
  if (extname(file) === '.vue') vueEdits(text, file, edits)
  else
    scriptEdits(text, file, extname(file) === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS, 0, edits)
  let out = edits.length ? applyEdits(text, edits, file) : text
  if (file === R2_PATCH.file) {
    if (!R2_PATCH.from.test(out))
      throw new Error(`${file}: the place where the file is read from the bucket was not found`)
    out = out.replace(R2_PATCH.from, R2_PATCH.to)
    note(file, 'r2')
  }
  // the paths of the endpoints wherever they stand (an attribute action="/api/nieuwsbrief" in a template, a comment)
  if (PATH_FILES.includes(file))
    for (const [from, to] of Object.entries(PATHS)) {
      const n = out.split(from).length - 1
      if (n) {
        out = out.split(from).join(to)
        note(file, 'paths', n)
      }
    }
  // the controls in the HTML that the output check looks for: name="voornaam", value="vraag"
  if (file === OUTPUT_CHECK)
    out = out
      .replace(
        /\\\/api\\\/(bladmuziek|nieuwsbrief)/g,
        (m, key) => `\\/api\\/${PATHS[`/api/${key}`].slice(5)}`,
      )
      .replace(/(name=\\?")(\w+)(\\?")/g, (m, a, key, b) =>
        key in FIELD_STRINGS ? (note(file, 'controls'), `${a}${FIELD_STRINGS[key]}${b}`) : m,
      )
      .replace(
        /(value=\\?")(vraag|boeking)(\\?")/g,
        (m, a, key, b) => (note(file, 'controls'), `${a}${VALUE_STRINGS[key]}${b}`),
      )
  // the settings and the attributes of Brevo as words, also in the titles of the tests and in comments
  if (WORKER.includes(file)) {
    out = renameEnv(out, file)
    // the value that switches a form on, named in comments and in the titles of the tests
    out = out.replace(
      /(ENABLED op |precies [("'])'?aan\b/g,
      (m, head) => `${head}${m.endsWith("'aan") ? "'on" : 'on'}`,
    )
  }
  // an expected list that is sorted (`Object.keys(x).sort(), ['A', 'B']`) is sorted again after the rename
  if (file.endsWith('.test.mjs'))
    out = out.replace(/(\.sort\(\),\s*)\[([^\]]+)\]/g, (m, head, list) => {
      const items = list
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      if (!items.every((t) => /^'[^']*'$/.test(t))) return m
      return `${head}[${[...items].sort().join(', ')}]`
    })
  if (out !== text) writeFileSync(path, out)
}

// 4. wrangler.jsonc and the README: the settings, the values, the paths, the schema
for (const file of ['wrangler.jsonc', 'README.md', 'CONTRIBUTING.md'].filter((f) =>
  existsSync(join(root, f)),
)) {
  const text = read(file)
  let out = renameEnv(text, file)
  for (const [from, to] of Object.entries(PATHS)) out = out.split(from).join(to)
  if (file === 'README.md') out = renameReadmeText(renameReadmeCode(replaceSchema(out)))
  if (file === 'wrangler.jsonc')
    out = out
      .replace(/("(?:CONTACT_ENABLED|NEWSLETTER_ENABLED)":\s*)"aan"/g, '$1"on"')
      .replace(/((?:CONTACT_ENABLED|NEWSLETTER_ENABLED)(?::| op) )'aan'/g, "$1'on'")
  if (out !== text) writeFileSync(join(root, file), out)
}
// the table of names of the recorder of the Worker
const RECORDER = 'scripts/rename/worker-golden.mjs'
if (existsSync(join(root, RECORDER))) {
  const { NEW_NAMES } = await import(join(here, 'worker-recorder-names.mjs'))
  let text = read(RECORDER)
  for (const [key, value] of Object.entries(NEW_NAMES)) {
    const re = new RegExp(`(\\n\\s+${key}:\\s*)'[^']*'`)
    if (!re.test(text)) throw new Error(`${RECORDER}: ${key} is not in the table of names`)
    text = text.replace(re, `$1'${value}'`)
  }
  writeFileSync(join(root, RECORDER), text)
}

for (const [f, c] of [...log.counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
  lines.push(
    `- ${f}: ${Object.entries(c)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
  )
lines.push(
  '',
  '## Strings that might be a kind or an action (look at each)',
  '',
  ...(log.review.length ? log.review.map((r) => `- ${r.file}: ${r.text}`) : ['None.']),
)
if (reportFile) writeFileSync(reportFile, `${lines.join('\n')}\n`)
console.log(`Done: ${log.counts.size} files changed by this script.`)
