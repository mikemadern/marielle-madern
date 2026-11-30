// Compares two generated sites after normalisation (see normalise.mjs). Exit code 0 when they are equal, 1 when not.
// Usage: node scripts/rename/compare.mjs <old dir> <new dir> [--map scripts/rename/plan/rename-plan.json] [--layers class,cssVar,...]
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

// Builds a function that rewrites old names to new names in a text
export function makeTranslator(plan, layers = DEFAULT_LAYERS) {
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
  return (text) => text.replace(re, (m) => pairs.get(m))
}

export function compareBuilds(oldDir, newDir, { plan = null, layers } = {}) {
  const translate = plan ? makeTranslator(plan, layers) : (t) => t
  const toMap = (dir, tr) =>
    new Map(
      readBuild(dir).map((f) => {
        const text = f.text === null ? null : tr(f.text)
        return [buildKey({ ...f, text: text ?? '', path: f.path }), { ...f, text }]
      }),
    )
  const before = toMap(oldDir, translate)
  const after = toMap(newDir, (t) => t)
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
  })
  console.log(
    `equal: ${report.equal}, different: ${report.different.length}, only in old: ${report.onlyOld.length}, only in new: ${report.onlyNew.length}`,
  )
  for (const d of report.different.slice(0, 20)) console.log(`  different ${d.key}: ${d.snippet}`)
  for (const k of report.onlyOld.slice(0, 20)) console.log(`  only in old: ${k}`)
  for (const k of report.onlyNew.slice(0, 20)) console.log(`  only in new: ${k}`)
  process.exit(report.different.length || report.onlyOld.length || report.onlyNew.length ? 1 : 0)
}
