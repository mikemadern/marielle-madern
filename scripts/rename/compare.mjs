// Compares two generated sites after normalisation (see normalise.mjs). Exit code 0 when they are equal, 1 when not.
// Usage: node scripts/rename/compare.mjs <old dir> <new dir> [--map scripts/rename/plan/rename-plan.json] [--layers class,cssVar,...] [--layers-js identifier,...] [--ignore path,path]
// --layers-js sets extra layers for .js files, which are translated outside the strings only (the --layers are translated everywhere).
// --loose-js also replaces the one- and two-letter names that a minifier gives, in the code outside the strings.
// --map also takes plan/applied-map.json (written by apply.mjs: exactly the names that a step renamed); --ignore leaves out files by their path.
// With --map, the names of the old site are first translated with the plan (the layers that show up in the output:
// class, cssVar, contentKey, contentValue, apiPath, storageKey, file, requestField, turnstileAction, runtimeConfig),
// longest name first and only on whole-name boundaries, so a pure rename compares equal and anything else stays visible.
import { readFileSync } from 'node:fs'
import { readBuild, buildKey } from './normalise.mjs'

const NAME_CHARS = '[\\w$-]'
const DEFAULT_LAYERS = [
  'class',
  'cssVar',
  'contentKey',
  'contentValue',
  'apiPath',
  'storageKey',
  'file',
  'dir',
  'requestField',
  'turnstileAction',
  'runtimeConfig',
  'errorCode',
]

const kebabOf = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

// Builds a function that rewrites old names to new names in a text. With `skipStrings` (JavaScript) only the code between the
// string literals is translated (the visible texts are in the strings), plus the code inside ${} of a template literal; with
// `exact` a string that is exactly a name is translated too (a prop name, a ref name, a key), also in kebab-case.
export function makeTranslator(
  plan,
  layers = DEFAULT_LAYERS,
  { skipStrings = false, exact = false } = {},
) {
  const pairs = new Map()
  for (const layer of layers) {
    for (const e of plan[layer] ?? []) {
      if (e.old === e.new || e.old.length < 3) continue
      // a name that is both a plain word and a name stays as the plan says; the first layer wins
      if (!pairs.has(e.old)) pairs.set(e.old, e.new)
    }
  }
  const names = [...pairs.keys()].sort((a, b) => b.length - a.length)
  if (!names.length) return (text) => text
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(
    `(?<!${NAME_CHARS})(?:${names.map(escape).join('|')})(?!${NAME_CHARS})`,
    'g',
  )
  const replace = (text) => text.replace(re, (m) => pairs.get(m))
  if (!skipStrings) return replace
  const exactPairs = new Map(pairs)
  if (exact) for (const [o, n] of pairs) if (/[A-Z]/.test(o)) exactPairs.set(kebabOf(o), kebabOf(n))
  const STRINGS = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g
  const inString = (lit) => {
    const quote = lit[0]
    const inner = lit.slice(1, -1)
    // only a name with a capital or a hyphen (a prop, a ref, a key): a plain word may be a class, a value or a text
    if (exact && /[A-Z-]/.test(inner) && exactPairs.has(inner))
      return quote + exactPairs.get(inner) + quote
    if (quote === '`')
      return `${quote}${inner.replace(/\$\{([^}]*)\}/g, (m, code) => `\${${replace(code)}}`)}${quote}`
    return lit
  }
  return (text) => {
    let out = ''
    let last = 0
    for (const m of text.matchAll(STRINGS)) {
      out += replace(text.slice(last, m.index)) + inString(m[0])
      last = m.index + m[0].length
    }
    return out + replace(text.slice(last))
  }
}

// The names that a minifier gives (one or two letters) differ when other names around them change; with `loose` they are all
// replaced by one mark in the code outside the strings, so what stays is the structure, the property names and the strings
const SHORT = /(?<![\w$.])(?!(?:if|in|do|of|as|id)\b)[A-Za-z_$][A-Za-z0-9_$]?(?![\w$])/g
function looseCode(text) {
  const STRINGS = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g
  let out = ''
  let last = 0
  for (const m of text.matchAll(STRINGS)) {
    out += text.slice(last, m.index).replace(SHORT, '$') + m[0]
    last = m.index + m[0].length
  }
  return out + text.slice(last).replace(SHORT, '$')
}

export function compareBuilds(
  oldDir,
  newDir,
  { plan = null, layers, jsLayers, loose = false, ignore = [] } = {},
) {
  const translate = plan ? makeTranslator(plan, layers) : (t) => t
  const inJs = plan
    ? makeTranslator(plan, jsLayers ?? [], { skipStrings: true, exact: true })
    : (t) => t
  const translateJs = (t) => inJs(translate(t))
  const finishJs = loose ? looseCode : (t) => t
  const toMap = (dir, tr, trJs) =>
    new Map(
      readBuild(dir).map((f) => {
        const isJs = f.path.endsWith('.js')
        const text = f.text === null ? null : isJs ? finishJs(trJs(f.text)) : tr(f.text)
        return [buildKey({ ...f, text: text ?? '', path: f.path }), { ...f, text }]
      }),
    )
  const same = (t) => t
  const before = toMap(oldDir, translate, translateJs)
  const after = toMap(newDir, same, same)
  for (const key of [...before.keys(), ...after.keys()]) {
    if (ignore.includes(key.split('#')[0])) {
      before.delete(key)
      after.delete(key)
    }
  }
  const report = { equal: 0, different: [], onlyOld: [], onlyNew: [] }
  for (const [key, a] of before) {
    const b = after.get(key)
    if (!b) {
      report.onlyOld.push(key)
      continue
    }
    const same = a.text !== null ? a.text === b.text : a.bytes.equals(b.bytes)
    if (same) report.equal++
    else
      report.different.push({
        key,
        snippet: a.text !== null ? firstDifference(a.text, b.text) : 'binary',
      })
  }
  for (const key of after.keys()) if (!before.has(key)) report.onlyNew.push(key)
  // a chunk that has no equal partner: show where it differs from the new chunk that has the most text in common
  const rest = report.onlyNew.map((k) => after.get(k))
  report.chunkDifferences = report.onlyOld
    .filter((k) => before.get(k)?.text)
    .map((k) => {
      const a = before.get(k)
      const prefix = (b) => {
        let i = 0
        while (i < a.text.length && a.text[i] === b.text[i]) i++
        return i
      }
      const best = rest.reduce((m, b) => (b.text && prefix(b) > prefix(m) ? b : m), rest[0])
      if (!best?.text) return null
      // the same number of tokens: list each pair of tokens that differ (old then new), once
      const tokens = (t) => t.match(/[\w$-]+|[^\w$-]/g) ?? []
      const x = tokens(a.text)
      const y = tokens(best.text)
      if (x.length !== y.length) return `${k.slice(0, 20)}: ${firstDifference(a.text, best.text)}`
      const pairs = new Set()
      x.forEach((t, i) => t !== y[i] && pairs.add(`${t} > ${y[i]}`))
      return `${k.slice(0, 20)}: ${[...pairs].join(', ')}`
    })
    .filter(Boolean)
  return report
}

export function firstDifference(a, b) {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const cut = (s) => JSON.stringify(s.slice(Math.max(0, i - 50), i + 70))
  return `at ${i}: old ${cut(a)} | new ${cut(b)}`
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const flag = (name) => {
    const at = args.indexOf(name)
    return at === -1 ? null : args.splice(at, 2)[1]
  }
  const mapFile = flag('--map')
  const layers = flag('--layers')?.split(',')
  const jsLayers = flag('--layers-js')?.split(',')
  const loose = args.includes('--loose-js')
    ? (args.splice(args.indexOf('--loose-js'), 1), true)
    : false
  const ignore = (flag('--ignore') ?? '').split(',').filter(Boolean)
  const [oldDir, newDir] = args
  if (!oldDir || !newDir) {
    console.error(
      'Usage: node scripts/rename/compare.mjs <old dir> <new dir> [--map plan.json] [--layers a,b]',
    )
    process.exit(2)
  }
  const report = compareBuilds(oldDir, newDir, {
    plan: mapFile ? JSON.parse(readFileSync(mapFile, 'utf8')) : null,
    layers,
    jsLayers,
    loose,
    ignore,
  })
  console.log(
    `equal: ${report.equal}, different: ${report.different.length}, only in old: ${report.onlyOld.length}, only in new: ${report.onlyNew.length}`,
  )
  for (const d of report.different.slice(0, 20)) console.log(`  different ${d.key}: ${d.snippet}`)
  for (const d of report.chunkDifferences.slice(0, 20)) console.log(`  chunk ${d}`)
  for (const k of report.onlyOld.slice(0, 20)) console.log(`  only in old: ${k}`)
  for (const k of report.onlyNew.slice(0, 20)) console.log(`  only in new: ${k}`)
  process.exit(report.different.length || report.onlyOld.length || report.onlyNew.length ? 1 : 0)
}
