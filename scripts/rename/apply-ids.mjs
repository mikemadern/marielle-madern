// Applies the id layer of the rename: the values of `id` in the HTML and every place that points at them: `for`, `aria-labelledby`,
// `aria-describedby`, `aria-controls`, props that carry an id (`heading-id`, `labelledby`, ...), `href="#x"`, `getElementById`,
// `querySelector('#x')`, `location.hash === '#x'` and `#x` in CSS. An id that is made from parts (`${id}-kop`) has its fixed
// parts renamed. Text for visitors stays. Everything else that equals an old id is listed in the report.
//
// Usage: node scripts/rename/apply-ids.mjs [--root <dir>] [--report <file>] [--dry]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'
import { translateName } from './names.mjs'

const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1]
}
const root = flag('--root') ?? process.cwd()
const dry = args.includes('--dry')
const reportFile = flag('--report')
const read = (f) => readFileSync(join(root, f), 'utf8')
const glossary = JSON.parse(read('scripts/rename/glossary.json'))

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
const inScope = (f) =>
  (/^(app|scripts)\//.test(f) || f === 'nuxt.config.ts') &&
  !f.startsWith('app/bronafbeeldingen') &&
  !f.startsWith('scripts/rename/')
const files = tracked.filter(
  (f) => inScope(f) && ['.css', '.vue', '.ts', '.mjs'].includes(extname(f)),
)

// Attributes (and props) whose value is the id of an element, or a list of ids
const ID_ATTR =
  /^(id|for|form|list|labelledby|describedby|aria-(labelledby|describedby|controls|owns|activedescendant|details|errormessage|flowto)|[a-z]+(-[a-z]+)*-id|[a-z]+(?:[A-Z][a-z]+)*Id)$/
// The fixed ends of an id that is made with ${...} (found in the code: `${id}-kop`, `contact-${key}-fout`)
const SUFFIXES = ['-kop', '-hulp', '-fout', '-uitleg']

// ---- the ids: every static id="..." in the templates -------------------------------------------------------------------------
const oldIds = new Set()
const looksLikeId = (t) => /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(t)
// the ids that a string or template names: whole tokens only (not the ends that touch a ${...})
function collectFromExpression(code) {
  const sf = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const add = (t) => looksLikeId(t) && oldIds.add(t)
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
      n.text.split(/\s+/).filter(Boolean).forEach(add)
    else if (ts.isTemplateExpression(n)) {
      const pieces = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)]
      pieces.forEach((text, i) => {
        const tokens = text.split(/\s+/).filter(Boolean)
        if (i > 0 && !/^\s/.test(text)) tokens.shift() // the start touches a ${...}
        if (i < pieces.length - 1 && !/\s$/.test(text)) tokens.pop() // the end touches a ${...}
        tokens.forEach(add)
      })
      n.templateSpans.forEach((span) => visit(span.expression))
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
}
for (const f of files.filter((x) => x.endsWith('.vue'))) {
  const { descriptor } = parseSfc(read(f), { filename: f })
  const walk = (n) => {
    if (n.type === 1)
      for (const p of n.props) {
        if (
          p.type === 6 &&
          p.value?.content &&
          (p.name === 'id' || ID_ATTR.test(p.name)) &&
          p.name !== 'for' &&
          p.name !== 'form' &&
          p.name !== 'list'
        )
          p.value.content
            .split(/\s+/)
            .filter(looksLikeId)
            .forEach((t) => oldIds.add(t))
        else if (
          p.type === 7 &&
          p.name === 'bind' &&
          p.arg?.isStatic &&
          p.exp &&
          ID_ATTR.test(p.arg.content.replace(/-([a-z])/g, (_, c) => c.toUpperCase()))
        )
          collectFromExpression(`(${p.exp.content})`)
      }
    for (const c of n.children ?? []) walk(c)
  }
  if (descriptor.template?.ast) walk(descriptor.template.ast)
}
const idMap = new Map()
for (const id of oldIds) {
  const to = translateName(id, glossary, 'id')
  if (to.unknown.length)
    throw new Error(`id '${id}': the glossary does not know ${to.unknown.join(', ')}`)
  if (to.name !== id) idMap.set(id, to.name)
}
const suffixMap = new Map(
  SUFFIXES.map((s) => [s, `-${translateName(s.slice(1), glossary, 'id').name}`]),
)
const seenTargets = new Map()
for (const [from, to] of idMap) {
  if (seenTargets.has(to))
    throw new Error(`two ids become '${to}': ${seenTargets.get(to)} and ${from}`)
  seenTargets.set(to, from)
}

// ---- helpers ------------------------------------------------------------------------------------------------------------------
const log = { counts: new Map(), review: [], pieces: new Set() }
const note = (file, kind) => {
  const e = log.counts.get(file) ?? {}
  e[kind] = (e[kind] ?? 0) + 1
  log.counts.set(file, e)
}
const mask = (css) => {
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  return css
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/url\([^)]*\)/g, blank)
}

// Tokens (separated by white space) of a string that are ids; `hash` for href and location.hash ('#x')
function tokenEdits(text, at, file, edits, hash = false) {
  for (const m of text.matchAll(/[^\s]+/g)) {
    const token = hash ? (m[0].startsWith('#') ? m[0].slice(1) : null) : m[0]
    const to = token === null ? undefined : idMap.get(token)
    if (to) {
      const start = at + m.index + (hash ? 1 : 0)
      edits.push({ start, end: start + token.length, text: to })
      note(file, 'ids')
    }
  }
}

// The fixed parts of a template literal that make an id: a piece that starts with a known end (`-kop`), or whole ids around ${...}
function pieceEdits(literal, sf, offset, file, edits) {
  const at = offset + literal.getStart(sf) + 1
  const text = literal.text
  if (text.startsWith('-')) log.pieces.add(`${file}: ${text}`)
  for (const [from, to] of suffixMap) {
    if (text === from || text.startsWith(`${from} `)) {
      edits.push({ start: at, end: at + from.length, text: to })
      note(file, 'idParts')
    }
  }
  // whole ids inside the piece (`bladmuziek-email-fout ${explanationId}`)
  tokenEdits(text, at, file, edits)
}

// An expression in a template (`:aria-describedby="..."`) or any expression: strings and template pieces
function idExpression(code, file, kind, offset, edits, hash = false) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
      tokenEdits(n.text, offset + n.getStart(sf) + 1, file, edits, hash)
    else if (ts.isTemplateExpression(n)) {
      pieceEdits(n.head, sf, offset, file, edits)
      for (const span of n.templateSpans) pieceEdits(span.literal, sf, offset, file, edits)
      n.templateSpans.forEach((span) => visit(span.expression))
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
}

// Script: getElementById('x'), selectors with #x, a string that is exactly '#x', and the fixed ends of ids in template literals
function scriptEdits(code, file, kind, offset, edits) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
  const handled = new Set()
  const walk = (n) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const name = n.expression.name.text
      const [arg] = n.arguments
      if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
        if (name === 'getElementById') {
          tokenEdits(arg.text, offset + arg.getStart(sf) + 1, file, edits)
          handled.add(arg)
        } else if (['querySelector', 'querySelectorAll', 'closest', 'matches'].includes(name)) {
          for (const m of arg.text.matchAll(/#([\w-]+)/g)) {
            const to = idMap.get(m[1])
            if (to) {
              const start = offset + arg.getStart(sf) + 1 + m.index + 1
              edits.push({ start, end: start + m[1].length, text: to })
              note(file, 'ids')
            }
          }
          handled.add(arg)
        }
      }
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      if (!handled.has(n)) {
        if (/^#[\w-]+$/.test(n.text) && idMap.has(n.text.slice(1))) {
          edits.push({
            start: offset + n.getStart(sf) + 2,
            end: offset + n.getEnd() - 1,
            text: idMap.get(n.text.slice(1)),
          })
          note(file, 'ids')
        } else if (idMap.has(n.text)) log.review.push({ file, text: `string '${n.text}'` })
      }
    } else if (ts.isTemplateExpression(n)) {
      pieceEdits(n.head, sf, offset, file, edits)
      for (const span of n.templateSpans) pieceEdits(span.literal, sf, offset, file, edits)
    }
    ts.forEachChild(n, walk)
  }
  walk(sf)
}

function cssEdits(css, at, file, edits) {
  const masked = mask(css)
  for (const m of masked.matchAll(/([^{};]+)\{/g)) {
    if (/^\s*@/.test(m[1])) continue
    for (const c of m[1].matchAll(/#([a-zA-Z_][\w-]*)/g)) {
      const to = idMap.get(c[1])
      if (to) {
        const start = at + m.index + c.index + 1
        edits.push({ start, end: start + c[1].length, text: to })
        note(file, 'ids')
      }
    }
  }
}

function vueEdits(source, file, edits) {
  const { descriptor } = parseSfc(source, { filename: file })
  for (const block of [descriptor.script, descriptor.scriptSetup])
    if (block) scriptEdits(block.content, file, ts.ScriptKind.TS, block.loc.start.offset, edits)
  for (const style of descriptor.styles)
    cssEdits(style.content, style.loc.start.offset, file, edits)
  const tpl = descriptor.template?.ast
  if (!tpl) return
  const walk = (node) => {
    if (node.type === 1) {
      for (const p of node.props) {
        if (p.type === 6 && p.value) {
          if (ID_ATTR.test(p.name))
            tokenEdits(p.value.content, p.value.loc.start.offset + 1, file, edits)
          else if (p.name === 'href' && p.value.content.startsWith('#'))
            tokenEdits(p.value.content, p.value.loc.start.offset + 1, file, edits, true)
        } else if (p.type === 7 && p.name === 'bind' && p.arg?.isStatic && p.exp) {
          const name = p.arg.content
          if (
            ID_ATTR.test(name) ||
            ID_ATTR.test(name.replace(/-([a-z])/g, (_, c) => c.toUpperCase()))
          )
            idExpression(
              `(${p.exp.content})`,
              file,
              ts.ScriptKind.TS,
              p.exp.loc.start.offset - 1,
              edits,
            )
          else if (name === 'href')
            idExpression(
              `(${p.exp.content})`,
              file,
              ts.ScriptKind.TS,
              p.exp.loc.start.offset - 1,
              edits,
              true,
            )
        }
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

// scripts/check-output.mjs and the fallback page in nuxt.config.ts name ids in regular expressions and HTML strings (`id="x"`, `aria-labelledby="x"`, `#x`)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const attributeRe = idMap.size
  ? new RegExp(
      `((?:\\bid|\\bfor|aria-labelledby|aria-describedby|aria-controls)=\\\\?["'])(${[
        ...idMap.keys(),
      ]
        .sort((a, b) => b.length - a.length)
        .map(escapeRe)
        .join('|')})(?=["'])|(href=\\\\?["']#)(${[...idMap.keys()]
        .sort((a, b) => b.length - a.length)
        .map(escapeRe)
        .join('|')})(?=["'])`,
      'g',
    )
  : null
function textEdits(text, file) {
  return attributeRe
    ? text.replace(attributeRe, (m, a, id, b, hid) => {
        note(file, 'ids')
        return a ? a + idMap.get(id) : b + idMap.get(hid)
      })
    : text
}

// ---- run ----------------------------------------------------------------------------------------------------------------------
const results = new Map()
for (const file of files) {
  const text = read(file)
  const edits = []
  const ext = extname(file)
  if (ext === '.css') cssEdits(text, 0, file, edits)
  else if (ext === '.vue') vueEdits(text, file, edits)
  else scriptEdits(text, file, ts.ScriptKind.TS, 0, edits)
  let out = edits.length ? applyEdits(text, edits, file) : text
  if (file === 'scripts/check-output.mjs' || file === 'nuxt.config.ts') out = textEdits(out, file)
  if (out !== text) results.set(file, out)
}

mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
writeFileSync(
  join(root, 'scripts/rename/plan/applied-id-map.json'),
  `${JSON.stringify({ ids: [...idMap].map(([old, to]) => ({ old, new: to })), suffixes: [...suffixMap].map(([old, to]) => ({ old, new: to })) }, null, 1)}\n`,
)
const lines = ['# Id rename report (apply-ids.mjs)', '']
lines.push(
  `Ids: ${oldIds.size} (${idMap.size} renamed). Fixed ends: ${[...suffixMap].map(([a, b]) => `${a} to ${b}`).join(', ')}.`,
)
lines.push(
  `Files changed: ${results.size}.`,
  '',
  '## Ids',
  '',
  ...[...idMap].map(([a, b]) => `- ${a} to ${b}`),
  '',
)
lines.push(
  '## Template pieces that start with a hyphen (all must be in the fixed ends)',
  '',
  ...[...log.pieces].map((p) => `- ${p}`),
  '',
)
lines.push('## Strings that equal an old id and were not changed (look at each)', '')
const seen = new Set()
for (const r of log.review) {
  const key = `${r.file}: ${r.text}`
  if (!seen.has(key)) (lines.push(`- ${key}`), seen.add(key))
}
if (!seen.size) lines.push('None.')
lines.push('', '## Changes per file', '')
for (const [f, c] of [...log.counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
  lines.push(
    `- ${f}: ${Object.entries(c)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
  )
if (reportFile) writeFileSync(reportFile, `${lines.join('\n')}\n`)
console.log(lines.slice(0, 4).join('\n'))
if (dry) process.exit(0)
for (const [file, text] of results) writeFileSync(join(root, file), text)
console.log(`Done: ${results.size} files changed.`)
