// Applies the content step of the rename: the structure of content/ (the keys of the front matter and of home.yml and uitgaven/*.yml, the
// names of the collections and of their folders, and the values lichtgoud and goud of the colour keys) and everything in the code that
// reads them: property names, the strings of the queries (queryCollection, select, where, order), the schema in content.config.ts,
// the checks in scripts/check.mjs, the share images (scripts/og/data.mjs), and the class banner--lichtgoud. The texts, the file names
// and the slugs of content/ stay.
//
// Usage: node scripts/rename/apply-content.mjs [--root <dir>] [--report <file>] [--dry]
// Needs a plan made with plan.mjs. It runs apply.mjs --only-names and apply-css.mjs for the names that are in the code.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'
import { parse as parseYaml } from 'yaml'
import { translateName } from './names.mjs'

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
const glossary = JSON.parse(read('scripts/rename/glossary.json'))
const plan = JSON.parse(read('scripts/rename/plan/rename-plan.json'))

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)

// ---- what is renamed ---------------------------------------------------------------------------------------------------------
// the keys: every name in the schema of content.config.ts (the collections, and the fields of each) that is Dutch
const STRUCTURE = new Set(['collections', 'type', 'source', 'include', 'prefix', 'schema'])
const keyMap = new Map()
const collectionMap = new Map()
{
  const sf = ts.createSourceFile(
    'content.config.ts',
    read('content.config.ts'),
    ts.ScriptTarget.Latest,
    true,
  )
  const walk = (n, inCollections) => {
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && !STRUCTURE.has(n.name.text)) {
      const to = translateName(n.name.text, glossary, 'contentKey')
      if (to.unknown.length)
        throw new Error(`key '${n.name.text}': the glossary does not know ${to.unknown.join(', ')}`)
      if (to.name !== n.name.text) keyMap.set(n.name.text, to.name)
    }
    // the names of the collections are the properties of `collections`
    if (
      ts.isPropertyAssignment(n) &&
      n.name.getText(sf) === 'collections' &&
      ts.isObjectLiteralExpression(n.initializer)
    )
      for (const c of n.initializer.properties)
        if (ts.isPropertyAssignment(c) && ts.isIdentifier(c.name)) {
          const to = translateName(c.name.text, glossary, 'contentKey').name
          if (to !== c.name.text) collectionMap.set(c.name.text, to)
        }
    ts.forEachChild(n, (c) => walk(c, inCollections))
  }
  walk(sf, false)
}
// the folders of the collections (content/paginas) have the names of the old collections
const dirMap = new Map(
  [...collectionMap].filter(([old]) => tracked.some((f) => f.startsWith(`content/${old}/`))),
)
// the values of the colour keys
const valueMap = new Map(plan.contentValue.filter((e) => e.changed).map((e) => [e.old, e.new]))
const VALUE_KEYS = new Set(['kleur', 'accentKleur'])

// Local names that would collide with a name that comes in (a variable that is also a content key): renamed first, by word
const PRE_RENAMES = {
  'app/components/EpTracks.vue': [[/\btracks\b/g, 'listedTracks']],
}

const log = { counts: new Map(), review: [], notes: [] }
const note = (file, kind, n = 1) => {
  const e = log.counts.get(file) ?? {}
  e[kind] = (e[kind] ?? 0) + n
  log.counts.set(file, e)
}

// ---- names in the code: apply.mjs --only-names ----------------------------------------------------------------------------
const results = new Map() // file -> text for files this script changes itself
const current = (f) => results.get(f) ?? read(f)
for (const [file, list] of Object.entries(PRE_RENAMES)) {
  if (!tracked.includes(file)) continue
  let text = current(file)
  for (const [re, to] of list) text = text.replace(re, to)
  results.set(file, text)
}
const namesFile = join(root, 'scripts/rename/plan/content-names.json')
mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
writeFileSync(
  namesFile,
  `${JSON.stringify({ pairs: Object.fromEntries(keyMap), fileOverrides: {} }, null, 1)}\n`,
)
writeFileSync(
  join(root, 'scripts/rename/plan/applied-content-map.json'),
  `${JSON.stringify(
    {
      keys: [...keyMap].map(([old, to]) => ({ old, new: to })),
      collections: [...collectionMap].map(([old, to]) => ({ old, new: to })),
      values: [...valueMap].map(([old, to]) => ({ old, new: to })),
      valueKeys: [...VALUE_KEYS],
    },
    null,
    1,
  )}\n`,
)

// ---- strings in the code that are names of the content --------------------------------------------------------------------
const QUERY_CALLS = new Set(['queryCollection', 'select', 'where', 'order'])
// scripts that are about the content: every string that is exactly a key, a collection or a value is one
const CONTENT_SCRIPTS = new Set(['scripts/check.mjs', 'scripts/og/data.mjs'])
const allKeys = new Map([...keyMap, ...collectionMap])

function scriptEdits(code, file, kind, offset, edits) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
  const wholeFile = CONTENT_SCRIPTS.has(file)
  const walk = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const call = ts.isCallExpression(n.parent) ? n.parent : null
      const callee = call
        ? ts.isIdentifier(call.expression)
          ? call.expression.text
          : ts.isPropertyAccessExpression(call.expression)
            ? call.expression.name.text
            : ''
        : ''
      const inQuery = QUERY_CALLS.has(callee)
      const to = allKeys.get(n.text) ?? valueMap.get(n.text)
      const inEnum = file === 'content.config.ts' && valueMap.has(n.text)
      const inValue = valueMap.has(n.text) && (wholeFile || inEnum || /\.(vue)$/.test(file))
      if (
        to &&
        ((inQuery && allKeys.has(n.text)) || (wholeFile && allKeys.has(n.text)) || inValue)
      ) {
        edits.push({ start: offset + n.getStart(sf) + 1, end: offset + n.getEnd() - 1, text: to })
        note(file, 'strings')
      } else if (to) log.review.push({ file, text: `'${n.text}'` })
      // a folder of a collection in a path: 'paginas/*.md', 'content/paginas'
      for (const [old, next] of dirMap) {
        const m = n.text.match(new RegExp(`^(?:content/)?${old}(?=/|$)`))
        if (m) {
          edits.push({
            start: offset + n.getStart(sf) + 1 + m[0].length - old.length,
            end: offset + n.getStart(sf) + 1 + m[0].length,
            text: next,
          })
          note(file, 'paths')
        }
      }
    }
    // a key that is also a value (the colours of the share images): { lichtgoud: '#e3d49b' } becomes { 'light-gold': ... }
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && valueMap.has(n.name.text)) {
      edits.push({
        start: offset + n.name.getStart(sf),
        end: offset + n.name.getEnd(),
        text: `'${valueMap.get(n.name.text)}'`,
      })
      note(file, 'strings')
    }
    // join(root, 'content', 'paginas'): the folder as a separate part of a path
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      ['join', 'resolve'].includes(n.expression.text)
    ) {
      const parts = n.arguments
      parts.forEach((a, i) => {
        if (
          i > 0 &&
          ts.isStringLiteral(a) &&
          a.text === 'content' &&
          parts[i + 1] &&
          ts.isStringLiteral(parts[i + 1]) &&
          dirMap.has(parts[i + 1].text)
        ) {
          const lit = parts[i + 1]
          edits.push({
            start: offset + lit.getStart(sf) + 1,
            end: offset + lit.getEnd() - 1,
            text: dirMap.get(lit.text),
          })
          note(file, 'paths')
        }
      })
    }
    ts.forEachChild(n, walk)
  }
  walk(sf)
}

function vueEdits(source, file, edits) {
  const { descriptor } = parseSfc(source, { filename: file })
  for (const block of [descriptor.script, descriptor.scriptSetup])
    if (block) scriptEdits(block.content, file, ts.ScriptKind.TS, block.loc.start.offset, edits)
  const tpl = descriptor.template?.ast
  if (!tpl) return
  const walk = (node) => {
    if (node.type === 1)
      for (const p of node.props) {
        // a colour value in an expression of the template (`accentColor !== 'goud'`)
        if (p.type === 7 && p.exp?.content) {
          const code = `(${p.exp.content})`
          const sf = ts.createSourceFile(
            'x.ts',
            code,
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.TS,
          )
          const visit = (n) => {
            if (
              (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) &&
              valueMap.has(n.text)
            ) {
              const at = p.exp.loc.start.offset - 1 + n.getStart(sf) + 1
              edits.push({ start: at, end: at + n.text.length, text: valueMap.get(n.text) })
              note(file, 'values')
            }
            ts.forEachChild(n, visit)
          }
          visit(sf)
        }
      }
    if (node.type === 1)
      for (const p of node.props)
        if (
          p.type === 6 &&
          ['color', 'accent-color', 'kleur', 'accent-kleur'].includes(p.name) &&
          p.value &&
          valueMap.has(p.value.content)
        ) {
          edits.push({
            start: p.value.loc.start.offset + 1,
            end: p.value.loc.end.offset - 1,
            text: valueMap.get(p.value.content),
          })
          note(file, 'values')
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

// ---- the files of content/ ---------------------------------------------------------------------------------------------
// Renames the keys (and the colour values) in the YAML of a text; a block scalar (| or >) is text and is not touched
function yamlRewrite(yaml, file) {
  const lines = yaml.split('\n')
  let skipIndent = null
  return lines
    .map((line) => {
      const indent = line.match(/^\s*/)[0].length
      if (skipIndent !== null) {
        if (line.trim() === '' || indent > skipIndent) return line
        skipIndent = null
      }
      const m = line.match(/^(\s*(?:-\s+)?)([A-Za-z][A-Za-z0-9]*)(\s*:)(.*)$/)
      if (!m) return line
      const [, lead, key, colon, rest] = m
      const newKey = keyMap.get(key) ?? key
      if (newKey !== key) note(file, 'keys')
      if (/^\s*[|>][+-]?\d*\s*$/.test(rest)) skipIndent = lead.replace(/-/g, ' ').length
      let value = rest
      if (VALUE_KEYS.has(key)) {
        const v = rest.match(/^(\s*)(["']?)([\w-]+)\2(\s*(?:#.*)?)$/)
        if (v && valueMap.has(v[3])) {
          value = `${v[1]}${v[2]}${valueMap.get(v[3])}${v[2]}${v[4]}`
          note(file, 'values')
        }
      }
      return `${lead}${newKey}${colon}${value}`
    })
    .join('\n')
}

// The data of a file with the keys and values translated: the proof that only the keys and the colour values changed
function translateData(data) {
  if (Array.isArray(data)) return data.map(translateData)
  if (data instanceof Date || data === null || typeof data !== 'object') return data
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      keyMap.get(k) ?? k,
      VALUE_KEYS.has(k) && typeof v === 'string' ? (valueMap.get(v) ?? v) : translateData(v),
    ]),
  )
}

const contentFiles = tracked.filter((f) => /^content\/.*\.(md|yml)$/.test(f))
for (const file of contentFiles) {
  const text = read(file)
  let out
  let oldData
  let newData
  if (file.endsWith('.yml')) {
    out = yamlRewrite(text, file)
    oldData = parseYaml(text)
    newData = parseYaml(out)
  } else {
    const m = text.match(/^---\n([\s\S]*?)\n---\n/)
    if (!m) throw new Error(`${file}: no front matter`)
    const front = yamlRewrite(m[1], file)
    out = text.replace(m[1], () => front)
    oldData = parseYaml(m[1])
    newData = parseYaml(front)
    // the text under the front matter is not touched
    if (out.slice(m[0].length + front.length - m[1].length) !== text.slice(m[0].length))
      throw new Error(`${file}: the text changed`)
  }
  if (JSON.stringify(translateData(oldData)) !== JSON.stringify(newData))
    throw new Error(`${file}: the data is not the old data with its keys translated`)
  if (out !== text) results.set(file, out)
}

// The messages of the checks name the keys (an editor reads 'kleur moet ... zijn'): they name the new keys, and the folders
const MESSAGES = {
  'scripts/check.mjs': [
    ['kleur moet sage, lichtgoud of blush zijn', 'color moet sage, light-gold of blush zijn'],
    ['epKnop heeft tekst en link nodig', 'epButton heeft text en link nodig'],
    [
      'uitgave is ep, maar het nummer staat niet in content/uitgaven',
      'release is ep, maar het nummer staat niet in content/releases',
    ],
    ['uitgave moet ep of single zijn', 'release moet ep of single zijn'],
    ['volgorde moet een heel getal vanaf 1 zijn', 'order moet een heel getal vanaf 1 zijn'],
    ['`volgorde ${', '`order ${'],
    ['duur moet m:ss zijn', 'duration moet m:ss zijn'],
    ['bladmuziek moet true zijn', 'sheetMusic moet true zijn'],
    ['videoBeeld ontbreekt', 'videoStill ontbreekt'],
    ['origineel heeft titel en artiest nodig', 'original heeft title en artist nodig'],
    ['liedtekst ontbreekt of is erg kort', 'lyrics ontbreekt of is erg kort'],
    ['verhaal ontbreekt of is erg kort', 'story ontbreekt of is erg kort'],
    [
      'bijzonder (wat dit nummer zo bijzonder maakt) ontbreekt',
      'special (wat dit nummer zo bijzonder maakt) ontbreekt',
    ],
    ['heroRegels ontbreekt', 'heroLines ontbreekt'],
    ['`voetlijst: nummer', '`footerList: nummer'],
    ['`videolijst: nummer', '`videoList: nummer'],
    [
      '`uitgelicht: nummer ${home.featured} bestaat niet`',
      '`featured: nummer ${home.featured} bestaat niet`',
    ],
    [
      '`uitgelicht: nummer ${home.featured} staat niet',
      '`featured: nummer ${home.featured} staat niet',
    ],
    ['epPrijs moet {prijs} bevatten', 'epPrice moet {prijs} bevatten'],
    ["'nummers moet een lijst zijn'", "'tracks moet een lijst zijn'"],
    ['`nummers: nummer ${slug}', '`tracks: nummer ${slug}'],
    ['heeft in zijn eigen bestand uitgave: ${', 'heeft in zijn eigen bestand release: ${'],
    [
      'cdPrijs en verzendkosten moeten getallen zijn',
      'cdPrice en shippingCosts moeten getallen zijn',
    ],
  ],
  'scripts/og/data.mjs': [['deelafbeeldingRegel ontbreekt', 'shareImageLine ontbreekt']],
  // the list of tracks with sheet music that the recorder gives the Worker: { slug: { title } }
  'scripts/rename/worker-golden.mjs': [
    ["{ titel: 'Hart van glas' }", "{ title: 'Hart van glas' }"],
  ],
  'scripts/check-output.mjs': [
    ['`content/nummers/${f}`', '`content/tracks/${f}`'],
    ["de EP in content/uitgaven')", "de EP in content/releases')"],
    ['maar de EP in content/uitgaven heeft er', 'maar de EP in content/releases heeft er'],
  ],
}
// JSON files with keys of the content
const JSON_FILES = ['scripts/share-images-allowed.json']

// ---- the code -------------------------------------------------------------------------------------------------------------
const inScope = (f) =>
  (/^(app|scripts|worker|tests)\//.test(f) ||
    ['nuxt.config.ts', 'content.config.ts'].includes(f)) &&
  !f.startsWith('app/bronafbeeldingen') &&
  !f.startsWith('scripts/rename/') &&
  f !== 'tests/rename-tools.test.mjs'
const codeFiles = tracked.filter((f) => inScope(f) && ['.vue', '.ts', '.mjs'].includes(extname(f)))
// The names are changed by apply.mjs first (on the files as they are on disk), this script only adds what it does not do
const lines = ['# Content rename report (apply-content.mjs)', '']
lines.push(
  `Keys: ${keyMap.size}. Collections: ${[...collectionMap].map(([a, b]) => `${a} to ${b}`).join(', ')}. Values: ${[...valueMap].map(([a, b]) => `${a} to ${b}`).join(', ')}.`,
)
lines.push('', '## Keys', '', ...[...keyMap].map(([a, b]) => `- ${a} to ${b}`), '')

if (dry) {
  console.log(lines.slice(0, 4).join('\n'))
  process.exit(0)
}

// 1. the names (apply.mjs), in the files on disk
for (const [file, text] of results)
  if (!file.startsWith('content/')) writeFileSync(join(root, file), text)
const run = (script, ...extra) =>
  execFileSync(process.execPath, [join(here, script), '--root', root, ...extra], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
log.notes.push(
  run(
    'apply.mjs',
    '--only-names',
    namesFile,
    '--report',
    join(root, 'scripts/rename/plan/content-names-report.md'),
  ).trim(),
)
// 2. the strings and values in the code
for (const file of codeFiles) {
  const text = readFileSync(join(root, file), 'utf8')
  const edits = []
  const ext = extname(file)
  if (ext === '.vue') vueEdits(text, file, edits)
  else scriptEdits(text, file, ext === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS, 0, edits)
  if (edits.length) writeFileSync(join(root, file), applyEdits(text, edits, file))
}
for (const [file, list] of Object.entries(MESSAGES)) {
  if (!tracked.includes(file) && !file.startsWith('scripts/rename/')) continue
  if (file.startsWith('scripts/rename/') && !existsSync(join(root, file))) continue
  let text = readFileSync(join(root, file), 'utf8')
  for (const [from, to] of list) {
    if (!text.includes(from)) throw new Error(`${file}: expected text not found: ${from}`)
    text = text.split(from).join(to)
    note(file, 'messages')
  }
  writeFileSync(join(root, file), text)
}
for (const file of JSON_FILES) {
  if (!tracked.includes(file)) continue
  const data = JSON.parse(read(file))
  const next = Object.fromEntries(Object.entries(data).map(([k, v]) => [keyMap.get(k) ?? k, v]))
  writeFileSync(join(root, file), `${JSON.stringify(next, null, 2)}\n`)
  note(file, 'keys')
}
// 3. the class banner--lichtgoud follows the value
// the only class this step renames (it follows the value of the colour key): apply-css.mjs is given nothing else
const APPROVED_CLASSES = ['banner--lichtgoud'].filter((c) =>
  plan.class.some((e) => e.old === c && e.changed),
)
if (APPROVED_CLASSES.length)
  log.notes.push(
    run(
      'apply-css.mjs',
      '--no-defer',
      '--no-texts',
      '--only-classes',
      APPROVED_CLASSES.join(','),
    ).trim(),
  )
// 4. the content files and the folders
for (const [file, text] of results)
  if (file.startsWith('content/')) writeFileSync(join(root, file), text)
for (const [old, next] of dirMap) {
  // git mv into a folder that exists moves the old folder inside it (content/pages/paginas): never
  if (existsSync(join(root, 'content', next)))
    throw new Error(`content/${next} exists already: not moving content/${old} into it`)
  execFileSync('git', ['mv', `content/${old}`, `content/${next}`], { cwd: root })
}
lines.push(
  '## Files of content/ changed',
  '',
  ...[...log.counts]
    .filter(([f]) => f.startsWith('content/'))
    .map(
      ([f, c]) =>
        `- ${f}: ${Object.entries(c)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')}`,
    ),
  '',
)
lines.push(
  '## Strings that equal a key, a collection or a value and were not changed (look at each)',
  '',
)
const seen = new Set()
for (const r of log.review) {
  const key = `${r.file}: ${r.text}`
  if (!seen.has(key)) (lines.push(`- ${key}`), seen.add(key))
}
if (!seen.size) lines.push('None.')
if (reportFile) writeFileSync(reportFile, `${lines.join('\n')}\n`)
console.log(
  `Done: ${keyMap.size} keys, ${dirMap.size} folders, ${results.size} files of this script.`,
)
