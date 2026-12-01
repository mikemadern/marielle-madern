// Builds the rename plan from the code: every name per layer with its proposed English name (from the approved glossary) and a list
// of the words the glossary does not know yet. Nothing is changed. Output (generated, not in git): scripts/rename/plan/rename-plan.json, UNKNOWN.md and PROBLEMS.md.
// Usage: node scripts/rename/plan.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'
import { parse as parseYaml } from 'yaml'
import { checkApproved, translateName } from './names.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const glossary = JSON.parse(readFileSync(join(root, 'scripts', 'rename', 'glossary.json'), 'utf-8'))
// The glossary must give exactly the translations of the approved table; a missing or different term stops the plan
const approved = JSON.parse(readFileSync(join(root, 'scripts', 'rename', 'approved.json'), 'utf-8'))
const notApproved = checkApproved(glossary, approved)
if (notApproved.length) {
  console.error(
    `The glossary differs from the approved table (scripts/rename/approved.json):\n- ${notApproved.join('\n- ')}`,
  )
  process.exit(1)
}
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf-8' })
  .split('\n')
  .filter(Boolean)
const CODE_DIRS = ['app/', 'worker/', 'scripts/', 'tests/']
const skip = (f) =>
  f.startsWith('app/bronafbeeldingen') ||
  f.startsWith('scripts/rename/') ||
  f === 'tests/rename-tools.test.mjs'
const ROOT_CODE = ['nuxt.config.ts', 'content.config.ts', 'eslint.config.mjs']
const codeFiles = tracked.filter(
  (f) => (CODE_DIRS.some((d) => f.startsWith(d)) || ROOT_CODE.includes(f)) && !skip(f),
)
const read = (f) => readFileSync(join(root, f), 'utf-8')

// layer -> Map(old name -> { count, files:Set })
const layers = {}
const add = (layer, name, file) => {
  const m = (layers[layer] ??= new Map())
  const e = m.get(name) ?? { count: 0, files: new Set() }
  e.count++
  e.files.add(file)
  m.set(name, e)
}

// ---- identifiers (TypeScript and JavaScript, script blocks of .vue, and expressions in templates) ----
function identifiersIn(text, file, kind) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const walk = (n) => {
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier?.(n)) add('identifier', n.text, file)
    ts.forEachChild(n, walk)
  }
  walk(sf)
}
for (const f of codeFiles) {
  const ext = extname(f)
  if (ext === '.ts') identifiersIn(read(f), f, ts.ScriptKind.TS)
  else if (ext === '.mjs' || ext === '.js') identifiersIn(read(f), f, ts.ScriptKind.JS)
  else if (ext === '.vue') {
    const { descriptor } = parseSfc(read(f), { filename: f })
    for (const b of [descriptor.script, descriptor.scriptSetup])
      if (b) identifiersIn(b.content, f, ts.ScriptKind.TS)
    const tpl = descriptor.template?.content ?? ''
    // expressions in the template: {{ ... }} and the values of v-, :, @ attributes
    const exprs = [...tpl.matchAll(/\{\{([\s\S]*?)\}\}/g)]
      .map((m) => m[1])
      .concat([...tpl.matchAll(/\s(?:v-[\w:.-]+|:[\w.-]+|@[\w.:-]+)="([^"]*)"/g)].map((m) => m[1]))
    for (const e of exprs) identifiersIn(`(${e})`, f, ts.ScriptKind.TS)
    // component tags
    for (const m of tpl.matchAll(/<([A-Z][A-Za-z0-9]*)/g)) add('identifier', m[1], f)
    // class names in templates: class="a b" and string literals in :class
    for (const m of tpl.matchAll(/\sclass="([^"]*)"/g))
      for (const c of m[1].split(/\s+/).filter(Boolean)) add('class', c, f)
    for (const m of tpl.matchAll(/:class="([^"]*)"/g))
      for (const s of m[1].matchAll(/['"`]([a-z][\w-]*)['"`]/g)) add('class', s[1], f)
    for (const s of descriptor.styles) cssNames(s.content, f)
  }
  if (ext === '.css') cssNames(read(f), f)
}

// ---- CSS: classes and custom properties (comments, strings and url() are removed first) ----
function cssNames(css, file) {
  const clean = css
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/url\([^)]*\)/g, ' ')
    .replace(/"[^"]*"|'[^']*'/g, ' ')
  // only selectors: text before a '{' (also inside @media blocks), not the declarations
  for (const m of clean.matchAll(/([^{};]+)\{/g))
    for (const c of m[1].matchAll(/(?<!\d)\.([a-zA-Z_][\w-]*)/g)) add('class', c[1], file)
  // a custom property is declared (`--x:`) or used (`var(--x)`); `--x` inside a selector is a BEM modifier of a class
  for (const m of clean.matchAll(/(?<![\w-])--([a-zA-Z][\w-]*)\s*:/g)) add('cssVar', m[1], file)
  for (const m of clean.matchAll(/var\(\s*--([a-zA-Z][\w-]*)/g)) add('cssVar', m[1], file)
}
for (const f of codeFiles.filter((x) => /\.(ts|mjs|vue)$/.test(x)))
  for (const m of read(f).matchAll(
    /var\(\s*--([a-zA-Z][\w-]*)|setProperty\(\s*['"`]--([a-zA-Z][\w-]*)|(?<![\w-])--([a-zA-Z][\w-]*)\s*:\s*[^;{}]*[;'"`]/g,
  ))
    add('cssVar', m[1] ?? m[2] ?? m[3], f)

// ---- files and folders (names without extension; slugs of content stay) ----
const dirs = new Set()
for (const f of tracked.filter(
  (x) =>
    (CODE_DIRS.some((d) => x.startsWith(d)) ||
      x.startsWith('content/') ||
      x.startsWith('.github/')) &&
    !skip(x) &&
    !x.startsWith('public/'),
)) {
  const parts = f.split('/')
  for (let i = 0; i < parts.length - 1; i++) dirs.add(parts.slice(0, i + 1).join('/'))
  // the file names of the pages and tracks in content/ are the Dutch addresses and stay
  if (/^content\/.*\.md$/.test(f) || /^content\/uitgaven\//.test(f)) continue
  const b = basename(f)
  const [stem] = b.split('.')
  if (stem && !/^(\[|\.)/.test(stem)) add('file', stem, f)
}
for (const d of dirs) add('dir', basename(d), d)

// ---- content structure: front matter keys and enum values ----
for (const f of tracked.filter((x) => x.startsWith('content/') && /\.(md|ya?ml)$/.test(x))) {
  const src = read(f)
  const fm = f.endsWith('.md') ? (src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '') : src
  let data
  try {
    data = parseYaml(fm)
  } catch {
    data = null
  }
  const walk = (o) => {
    if (!o || typeof o !== 'object') return
    for (const [k, v] of Object.entries(o)) {
      if (!/^\d+$/.test(k)) add('contentKey', k, f)
      walk(v)
    }
  }
  walk(data)
}
for (const m of read('content.config.ts').matchAll(/z\.enum\(\[([^\]]*)\]/g))
  for (const v of m[1].matchAll(/'([^']+)'/g)) add('contentValue', v[1], 'content.config.ts')

// ---- the interface of the Worker and other external names ----
for (const f of codeFiles.filter(
  (x) => x.startsWith('worker/') && x.endsWith('.mjs') && !x.endsWith('.test.mjs'),
)) {
  const src = read(f)
  for (const m of src.matchAll(/['"`](\/api\/[\w/-]*)['"`]/g)) add('apiPath', m[1], f)
  for (const m of src.matchAll(/fout: '([a-z_]+)'/g)) add('errorCode', m[1], f)
  for (const m of src.matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) add('envName', m[1], f)
  for (const m of src.matchAll(/\binvoer\.([a-zA-Z_]+)/g)) add('requestField', m[1], f)
  for (const m of src.matchAll(/TURNSTILE_ACTIE = '([\w-]+)'/g)) add('turnstileAction', m[1], f)
  for (const m of src.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\);/g)) {
    add('dbTable', m[1], f)
    for (const line of m[2].split('\n')) {
      const c = line.trim().match(/^([a-z_]+)\s+(TEXT|INTEGER)/)
      if (c) add('dbColumn', c[1], f)
    }
  }
  for (const m of src.matchAll(/CREATE INDEX (\w+)/g)) add('dbIndex', m[1], f)
}
const wr = read('wrangler.jsonc')
for (const m of wr.matchAll(/"([A-Z][A-Z0-9_]+)"\s*:/g)) add('envName', m[1], 'wrangler.jsonc')
for (const m of wr.matchAll(/"(?:binding|name)":\s*"([A-Z][A-Z0-9_]+)"/g))
  add('envName', m[1], 'wrangler.jsonc')
// the stored choice of the cookie banner: the file and the constant have the Dutch or the English name, depending on the step
const coreFile = existsSync(join(root, 'app/analytics/core.ts'))
  ? 'app/analytics/core.ts'
  : 'app/meten/kern.ts'
for (const m of read(coreFile).matchAll(/(?:KEUZE_SLEUTEL|CONSENT_KEY) = '([\w-]+)'/g))
  add('storageKey', m[1], coreFile)
for (const m of read('nuxt.config.ts').matchAll(/\b((?:meten|analytics)[A-Za-z]*)\s*:/g))
  add('runtimeConfig', m[1], 'nuxt.config.ts')

// ---- translate ----
const layerKind = {
  identifier: 'identifier',
  class: 'class',
  cssVar: 'cssVar',
  file: 'file',
  dir: 'file',
}
const translateApiPath = (p) =>
  p
    .split('/')
    .map((seg) => (seg ? translateName(seg, glossary, 'apiPath').name : seg))
    .join('/')
const plan = {}
const unknown = new Map()
for (const [layer, map] of Object.entries(layers)) {
  plan[layer] = []
  for (const [old, e] of [...map].sort((a, b) => a[0].localeCompare(b[0]))) {
    const t =
      layer === 'apiPath'
        ? {
            name: translateApiPath(old),
            unknown: old
              .split('/')
              .flatMap((seg) => translateName(seg, glossary, 'apiPath').unknown),
          }
        : translateName(old, glossary, layerKind[layer] ?? layer)
    plan[layer].push({
      old,
      new: t.name,
      changed: t.name !== old,
      count: e.count,
      files: [...e.files].slice(0, 4),
      unknown: t.unknown,
    })
    for (const u of t.unknown) {
      const x = unknown.get(u) ?? { n: 0, ex: new Set() }
      x.n += e.count
      if (x.ex.size < 4) x.ex.add(`${layer}:${old}`)
      unknown.set(u, x)
    }
  }
}
// collisions: two different old names that get the same new name, or a new name that is already used by another name of the layer
const problems = []
for (const [layer, list] of Object.entries(plan)) {
  const byNew = new Map()
  for (const e of list) byNew.set(e.new, [...(byNew.get(e.new) ?? []), e.old])
  for (const [n, olds] of byNew)
    if (olds.length > 1) problems.push(`${layer}: ${olds.join(', ')} all become '${n}'`)
}
const outDir = join(root, 'scripts', 'rename', 'plan')
mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'rename-plan.json'), JSON.stringify(plan, null, 1) + '\n')
const lines = [
  '# Words the glossary does not know yet',
  '',
  'Every word below is either Dutch (add it to `glossary.json` under `words`) or English or a name (add it to `keep`).',
  '',
]
for (const [w, x] of [...unknown].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])))
  lines.push(`- \`${w}\` (${x.n}): ${[...x.ex].join(', ')}`)
writeFileSync(join(outDir, 'UNKNOWN.md'), lines.join('\n') + '\n')
const summary = Object.entries(plan).map(
  ([k, v]) => `${k}: ${v.length} names, ${v.filter((x) => x.changed).length} change`,
)
console.log(summary.join('\n'))
console.log(`unknown words: ${unknown.size}`)
writeFileSync(
  join(outDir, 'PROBLEMS.md'),
  [
    '# Collisions in the plan',
    '',
    ...(problems.length ? problems.map((x) => `- ${x}`) : ['None.']),
  ].join('\n') + '\n',
)
console.log(`collisions: ${problems.length}`)
