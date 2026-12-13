// The catalogue of the texts of the site (texts/*.yml): reading, checking, and making the module with the texts. Pure functions: they take
// the content of the files as text, so that tests can feed them wrong data (tests/texts.test.mjs). The command is scripts/texts.mjs.
//
// A text is a plain line, or has marks: {name} (a value the code gives), **bold** and [text](address). Nothing else (no HTML).
// A {name} may also be inside a link, for example [{mail}](mailto:{mail}).
import { parseDocument } from 'yaml'
import { euroProblems } from './euro-check.mjs'

const KEY = /^[a-z][A-Za-z0-9]*$/
const PLACEHOLDER = /\{([a-z][A-Za-z0-9]*)\}/g
// **bold** or [text](address)
const MARK = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
const HREF = /^(\/|mailto:|https:\/\/)/

// 'sheet-music' becomes sheetMusic
export const topicName = (file) => file.replace(/\.yml$/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase())

// The files of the catalogue as { file: text }: reads them, returns { topics, errors }.
// topics: [{ file, name, intro, entries: [{ key, text, comment }] }]
export function readCatalogue(files) {
  const topics = []
  const errors = []
  for (const [file, source] of Object.entries(files)) {
    if (file === 'words.yml') continue
    const doc = parseDocument(source)
    for (const e of doc.errors) errors.push(`texts/${file}: ${e.message}`)
    if (doc.errors.length || !doc.contents?.items) continue
    const entries = []
    const seen = new Set()
    // A comment block at the top, then an empty line, is about the file; the yaml library gives it to the first key together with that key's comment
    let intro = (doc.commentBefore ?? '').split('\n').map((l) => l.trim()).join(' ').trim()
    for (const [i, pair] of doc.contents.items.entries()) {
      const key = String(pair.key?.value ?? pair.key)
      if (!KEY.test(key)) errors.push(`texts/${file}: the key "${key}" must start with a small letter and have only letters and digits (camelCase)`)
      if (seen.has(key)) errors.push(`texts/${file}: the key "${key}" is there twice`)
      seen.add(key)
      const value = pair.value?.value
      if (typeof value !== 'string') {
        errors.push(`texts/${file}: "${key}" is not a text (nested keys and numbers are not supported)`)
        continue
      }
      let before = pair.key?.commentBefore ?? ''
      if (i === 0 && before.includes('\n\n')) {
        const [head, ...rest] = before.split('\n\n')
        intro = head.split('\n').map((l) => l.trim()).join(' ').trim()
        before = rest.join('\n\n')
      }
      const comment = before.split('\n').map((l) => l.trim()).join(' ').trim()
      entries.push({ key, text: value, comment })
    }
    topics.push({ file, name: topicName(file), intro, entries })
  }
  return { topics, errors }
}

// The placeholders of a text, in order of first use, without doubles
export const placeholdersOf = (text) => [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))]

// The text as parts: a plain string, or a list of strings, { bold } and { link, href }
export function partsOf(text) {
  const parts = []
  let last = 0
  for (const m of text.matchAll(MARK)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    parts.push(m[1] !== undefined ? { bold: m[1] } : { link: m[2], href: m[3] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

// The problems of one text: an array of messages (empty when it is right)
export function textProblems(text) {
  const problems = []
  if (!text.trim()) return ['the text is empty']
  if (/—|&mdash;/i.test(text)) problems.push('it has a long dash (em dash): use a comma, full stop, colon or brackets')
  if (/TE BEVESTIGEN/.test(text)) problems.push("it still has 'TE BEVESTIGEN' (not approved yet)")
  if (/<[a-zA-Z/!]/.test(text)) problems.push('it has HTML: only **bold** and [text](address) are allowed')
  if (text.includes('|')) problems.push("it has a '|' (not allowed: it means a plural in a library we may use later)")
  if (text.includes('@')) problems.push("it has a '@' (not allowed: give an e-mail address as a placeholder, for example {email})")
  const withoutPlaceholders = text.replace(PLACEHOLDER, '')
  if (/[{}]/.test(withoutPlaceholders)) problems.push("it has a loose '{' or '}'")
  if (/ {2,}/.test(text)) problems.push('it has a double space')
  if (/ [,.;:!?](?!\w)/.test(text)) problems.push('it has a space before a punctuation mark')
  if (text !== text.trim()) problems.push('it starts or ends with a space')
  for (const m of text.matchAll(MARK)) if (m[3] !== undefined && !HREF.test(m[3])) problems.push(`the link "${m[3]}" must start with /, mailto: or https://`)
  const rest = text.replace(MARK, '')
  if (rest.includes('**') || /\]\(/.test(rest) || /\[[^\]]*$/.test(rest)) problems.push('a ** or [text](address) is not closed')
  for (const p of euroProblems(text)) problems.push(p)
  return problems
}

// Checks the catalogue and the words list; returns { errors, warnings }
export function checkCatalogue(topics, wordsSource) {
  const errors = []
  const warnings = []
  for (const t of topics)
    for (const e of t.entries) for (const p of textProblems(e.text)) errors.push(`texts/${t.file}: ${e.key}: ${p}`)
  if (wordsSource) {
    const words = parseDocument(wordsSource).toJS() ?? {}
    for (const t of topics)
      for (const e of t.entries) {
        for (const w of words.forbidden ?? []) if (new RegExp(`\\b${w}\\b`).test(e.text)) warnings.push(`texts/${t.file}: ${e.key}: has "${w}", which must not occur`)
        for (const w of words.must ?? []) {
          const same = new RegExp(`\\b${w}\\b`, 'g')
          const other = new RegExp(`\\b${w}\\b`, 'gi')
          const written = (e.text.match(other) ?? []).filter((x) => !(e.text.match(same) ?? []).includes(x))
          if (written.length) warnings.push(`texts/${t.file}: ${e.key}: has "${written[0]}", which must be written "${w}"`)
        }
      }
  }
  return { errors, warnings }
}

const quote = (s) => JSON.stringify(s)

// A piece of text as code: a string, or a sum of strings and the names of the placeholders
const pieceCode = (piece) =>
  piece
    .split(PLACEHOLDER)
    .map((p, i) => (i % 2 ? p : quote(p)))
    .filter((p) => p !== '""')
    .join(' + ') || '""'

// The value of one text as code: a string, a function (with {placeholders}), parts (with marks), or a function that gives parts.
// `typed` is true for the TypeScript of the app, false for the plain JavaScript of the Worker.
function valueCode(text, typed = true) {
  const names = placeholdersOf(text)
  const parts = partsOf(text)
  const plain = parts.every((p) => typeof p === 'string')
  if (!names.length && plain) return quote(text)
  const params = names.length ? `({ ${names.join(', ')} }${typed ? `: { ${names.map((n) => `${n}: string`).join('; ')} }` : ''}) => ` : ''
  if (plain) return `${params}${pieceCode(text)}`
  const list = parts
    .map((p) => (typeof p === 'string' ? pieceCode(p) : 'bold' in p ? `{ bold: ${pieceCode(p.bold)} }` : `{ link: ${pieceCode(p.link)}, href: ${pieceCode(p.href)} }`))
    .join(', ')
  if (!typed) return `${params}[${list}]`
  return names.length ? `${params}[${list}] as readonly RichPart[]` : `[${list}] as const`
}

const GENERATED = 'Made by scripts/texts.mjs from texts/*.yml. Do not edit by hand (change the YAML; pnpm texts makes this file again).'
const RICH_PART = 'export type RichPart = string | { readonly bold: string } | { readonly link: string; readonly href: string }'

// The lines of one topic: `export const cookie = { ... } as const`
function topicLines(t, typed = true) {
  return [`export const ${t.name} = {`, ...t.entries.map((e) => `  ${e.key}: ${valueCode(e.text, typed)},`), typed ? '} as const' : '}', '']
}

// The module with all texts in one file (used by the tests)
export function generateModule(topics) {
  return [`// ${GENERATED}`, '', RICH_PART, '', ...topics.flatMap((t) => topicLines(t))].join('\n')
}

// The files that are written: { path (below app/): content }. `texts.generated.ts` is what the components import; it only gives the
// topics on from one module per topic (`texts-generated/<topic>.ts`), so that a page only loads the topics it uses: the cookie
// texts must not travel with the texts of a form, and a form must not be loaded because a page needs one link text.
export function generateFiles(topics) {
  const files = {
    'texts.generated.ts': [`// ${GENERATED}`, '', RICH_PART, '', ...topics.map((t) => `export { ${t.name} } from './texts-generated/${t.file.replace(/\.yml$/, '')}'`), ''].join('\n'),
  }
  for (const t of topics)
    files[`texts-generated/${t.file.replace(/\.yml$/, '')}.ts`] = [`// ${GENERATED}`, '', "import type { RichPart } from '../texts.generated.ts'", '', ...topicLines(t)].join('\n')
  return files
}

// The module for the Worker (worker/texts.generated.mjs): plain JavaScript, only the given topics (the mails). The Worker does not use Nuxt.
export function generateWorkerFile(topics) {
  return [`// ${GENERATED}`, '', ...topics.flatMap((t) => topicLines(t, false))].join('\n')
}

// Where the texts are used: files is { path: source }. A topic is imported as `import { cookie as T } from '~/texts.generated'`
// (or without `as`); a use is `T.key`. Returns { used: { topic: { key: [paths] } }, missing: [{ path, topic, key }] }
export function findUsage(topics, files) {
  const used = {}
  const missing = []
  for (const t of topics) used[t.name] = {}
  for (const [path, source] of Object.entries(files)) {
    for (const imp of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](?:(?:~|\.\.?)\/(?:[\w./-]*\/)?texts\.generated(?:\.mjs)?|(?:\.\.?\/)(?:[\w./-]*\/)?texts-generated\/[\w-]+(?:\.ts)?)['"]/g))
      for (const item of imp[1].split(',')) {
        const m = item.trim().match(/^([A-Za-z]\w*)(?:\s+as\s+([A-Za-z]\w*))?$/)
        if (!m) continue
        const topic = topics.find((t) => t.name === m[1])
        if (!topic) continue
        const alias = m[2] ?? m[1]
        for (const use of source.matchAll(new RegExp(`\\b${alias}\\.([A-Za-z]\\w*)`, 'g'))) {
          const key = use[1]
          if (!topic.entries.some((e) => e.key === key)) missing.push({ path, topic: topic.name, key })
          else (used[topic.name][key] ??= new Set()).add(path)
        }
      }
  }
  return { used, missing }
}

// texts/OVERVIEW.md: per topic the keys with their text, the comment and where they are used (for the Tekstschrijver)
export function overviewMarkdown(topics, used) {
  const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const out = ['# Texts of the site (made by `pnpm texts`, do not edit: change the files in `texts/`)', '']
  for (const t of topics) {
    out.push(`## ${t.file}`, '')
    if (t.intro) out.push(t.intro, '')
    out.push('| Key | Text | Where it is shown | Used in |', '|---|---|---|---|')
    for (const e of t.entries) {
      const places = [...(used[t.name]?.[e.key] ?? [])].sort().join(', ') || 'not used'
      out.push(`| \`${e.key}\` | ${cell(e.text)} | ${cell(e.comment)} | ${cell(places)} |`)
    }
    out.push('')
  }
  return out.join('\n')
}
