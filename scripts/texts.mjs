// The catalogue of the texts (texts/*.yml): checks it and makes app/texts.generated.ts, app/texts-generated/ and texts/OVERVIEW.md. Part of `pnpm generate`,
// `pnpm dev` and `postinstall` (`pnpm texts`). `--check` only checks. A wrong text stops the build with the file and the key.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkCatalogue, findUsage, generateFiles, overviewMarkdown, readCatalogue } from './texts-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = join(root, 'texts')
const checkOnly = process.argv.includes('--check')

const files = Object.fromEntries(
  readdirSync(dir)
    .filter((f) => f.endsWith('.yml'))
    .sort()
    .map((f) => [f, readFileSync(join(dir, f), 'utf-8')]),
)
const { topics, errors } = readCatalogue(files)
const checked = checkCatalogue(topics, files['words.yml'])
errors.push(...checked.errors)

// The code that uses the texts (app/ now; the Worker joins when the mails move)
const code = {}
function walk(map) {
  for (const item of readdirSync(map, { withFileTypes: true })) {
    const path = join(map, item.name)
    if (item.isDirectory()) {
      if (item.name !== 'texts-generated') walk(path)
    } else if (/\.(vue|ts|mjs)$/.test(item.name) && item.name !== 'texts.generated.ts') code[relative(root, path)] = readFileSync(path, 'utf-8')
  }
}
walk(join(root, 'app'))
const { used, missing } = findUsage(topics, code)
for (const m of missing) errors.push(`${m.path}: uses ${m.topic}.${m.key}, which is not in texts/`)

const unused = topics.flatMap((t) => t.entries.filter((e) => !used[t.name]?.[e.key]).map((e) => `texts/${t.file}: ${e.key}`))
for (const w of checked.warnings) console.warn(`WARNING ${w}`)
if (unused.length) console.warn(`NOTE ${unused.length} text(s) are not used by the code:\n  ${unused.join('\n  ')}`)

if (errors.length) {
  console.error(`Texts: ${errors.length} error(s)\n` + errors.map((e) => `  - ${e}`).join('\n'))
  process.exit(1)
}
if (!checkOnly) {
  rmSync(join(root, 'app', 'texts-generated'), { recursive: true, force: true })
  for (const [path, content] of Object.entries(generateFiles(topics))) {
    mkdirSync(dirname(join(root, 'app', path)), { recursive: true })
    writeFileSync(join(root, 'app', path), content)
  }
  writeFileSync(join(dir, 'OVERVIEW.md'), overviewMarkdown(topics, used))
}
console.log(`Texts: all in order (${topics.reduce((n, t) => n + t.entries.length, 0)} texts in ${topics.length} file(s)).`)
if (!existsSync(join(root, 'app', 'texts.generated.ts')) && checkOnly) console.warn('NOTE app/texts.generated.ts is not made yet: run pnpm texts')
