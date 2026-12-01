// The comment step of the rename (step 5): lists the comments of the code, and replaces comments (nothing else) with a translation.
//
//   node scripts/rename/comments.mjs list [--root <dir>] [--dutch] [--text <file>]  the comments (the Dutch ones with --dutch), as a text file
//   node scripts/rename/comments.mjs apply <translations.txt> [--root <dir>]         replaces the comments that are in the file
//   node scripts/rename/comments.mjs remaining [--root <dir>]                        the comments that still look Dutch
//   node scripts/rename/comments.mjs strip <file>                                    the file without its comments (for the proof)
//   node scripts/rename/comments.mjs check [--root <dir>] [--base <git ref>]         the code without comments is equal to the base (the proof)
//
// The text format: a line '## <file>', then per comment a line that starts with '[<index>] ' followed by the whole comment as it stands in
// the file, with its marks (// or /* */ or <!-- --> or #), and continuation lines for a comment of several lines. A file of translations has
// the same format. apply refuses a file when the code without comments is not equal to the code without comments before: only comments change.
//
// The kinds: line (// ...), block (/* ... */), html (<!-- ... -->), hash (# ... in YAML and the like).
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'

const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1]
}
const root = flag('--root') ?? process.cwd()

// The files with comments: the code of the site and the Worker, the styles, the settings and the workflows; not content/, the tools of
// the rename, the generated files or the lock file
const INCLUDED = /\.(vue|ts|mjs|js|css|jsonc|yml|yaml)$/
const EXTRA = ['public/_headers', '.gitignore', '.editorconfig', '.prettierignore', '.nvmrc']
const EXCLUDED =
  /^(content\/|scripts\/rename\/|tests\/rename-tools|public\/afbeeldingen\/|pnpm-lock)/
export const filesWithComments = (cwd = root) =>
  execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !EXCLUDED.test(f) && (INCLUDED.test(f) || EXTRA.includes(f)))

// ---- finding the comments ---------------------------------------------------------------------------------------------------------
// The comments of a script, found with the parser (a scanner alone does not know where a template expression or a regular expression ends)
// A comment: { start, end (offsets in the file), kind, text, open, close }: the text between the marks
function scriptCommentsParsed(code, offset, comments, scriptKind) {
  const sf = ts.createSourceFile('x', code, ts.ScriptTarget.Latest, true, scriptKind)
  const seen = new Set()
  const add = (pos, end, kind) => {
    const key = `${pos}:${end}`
    if (seen.has(key)) return
    seen.add(key)
    const raw = code.slice(pos, end)
    comments.push(
      kind === ts.SyntaxKind.SingleLineCommentTrivia
        ? {
            start: offset + pos,
            end: offset + end,
            kind: 'line',
            open: '//',
            close: '',
            text: raw.slice(2),
          }
        : {
            start: offset + pos,
            end: offset + end,
            kind: 'block',
            open: '/*',
            close: '*/',
            text: raw.slice(2, -2),
          },
    )
  }
  const visit = (node) => {
    for (const r of ts.getLeadingCommentRanges(code, node.getFullStart()) ?? [])
      add(r.pos, r.end, r.kind)
    for (const r of ts.getTrailingCommentRanges(code, node.getEnd()) ?? [])
      add(r.pos, r.end, r.kind)
    ts.forEachChild(node, visit)
    // the comments before the end of file token and inside empty blocks
    if (node.kind === ts.SyntaxKind.SourceFile)
      for (const r of ts.getLeadingCommentRanges(code, node.getEnd()) ?? [])
        add(r.pos, r.end, r.kind)
  }
  visit(sf)
  // every token has its own leading trivia: walk the tokens too
  const tokens = (node) => {
    if (node.getChildCount(sf) === 0) {
      for (const r of ts.getLeadingCommentRanges(code, node.getFullStart()) ?? [])
        add(r.pos, r.end, r.kind)
      for (const r of ts.getTrailingCommentRanges(code, node.getEnd()) ?? [])
        add(r.pos, r.end, r.kind)
    } else for (const c of node.getChildren(sf)) tokens(c)
  }
  tokens(sf)
}

function cssComments(text, offset, comments) {
  const re = /\/\*[\s\S]*?\*\//g
  let m
  while ((m = re.exec(text)))
    comments.push({
      start: offset + m.index,
      end: offset + m.index + m[0].length,
      kind: 'block',
      open: '/*',
      close: '*/',
      text: m[0].slice(2, -2),
    })
}

function htmlComments(text, offset, comments) {
  const re = /<!--([\s\S]*?)-->/g
  let m
  while ((m = re.exec(text)))
    comments.push({
      start: offset + m.index,
      end: offset + m.index + m[0].length,
      kind: 'html',
      open: '<!--',
      close: '-->',
      text: m[1],
    })
}

// '#' comments of YAML and the like: a # that starts a line or follows a space, outside quotes
function hashComments(text, offset, comments) {
  let pos = 0
  for (const line of text.split('\n')) {
    let quote = null
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quote) {
        if (c === quote) quote = null
      } else if (c === '"' || c === "'") quote = c
      else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
        comments.push({
          start: offset + pos + i,
          end: offset + pos + line.length,
          kind: 'hash',
          open: '#',
          close: '',
          text: line.slice(i + 1),
        })
        break
      }
    }
    pos += line.length + 1
  }
}

export function commentsOf(file, text) {
  const comments = []
  const ext = extname(file)
  if (ext === '.vue') {
    const { descriptor } = parseSfc(text, { filename: file })
    for (const block of [descriptor.script, descriptor.scriptSetup])
      if (block)
        scriptCommentsParsed(block.content, block.loc.start.offset, comments, ts.ScriptKind.TS)
    for (const style of descriptor.styles)
      cssComments(style.content, style.loc.start.offset, comments)
    if (descriptor.template) {
      const t = descriptor.template
      htmlComments(t.content, t.loc.start.offset, comments)
    }
  } else if (['.ts', '.mjs', '.js'].includes(ext))
    scriptCommentsParsed(text, 0, comments, ext === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS)
  else if (ext === '.jsonc') scriptCommentsParsed(`(${text}\n)`, -1, comments, ts.ScriptKind.JS)
  else if (ext === '.css') cssComments(text, 0, comments)
  else hashComments(text, 0, comments)
  comments.sort((a, b) => a.start - b.start)
  return comments
}

// The text without its comments, for the proof: every comment is cut out; whitespace is made equal (a comment on its own line leaves a
// line, and a translation can be longer or shorter in lines)
export function strip(file, text) {
  const comments = commentsOf(file, text)
  let out = ''
  let at = 0
  for (const c of comments) {
    out += text.slice(at, c.start)
    at = c.end
  }
  out += text.slice(at)
  return out.replace(/[ \t]+$/gm, '').replace(/\n{2,}/g, '\n')
}

// For the proof of script files: the sequence of tokens (the code), not the spacing, and no comments
function tokensOf(file, text) {
  const ext = extname(file)
  const pieces = []
  if (ext === '.vue') {
    const { descriptor } = parseSfc(text, { filename: file })
    for (const b of [descriptor.script, descriptor.scriptSetup])
      if (b) pieces.push([b.content, ts.ScriptKind.TS])
  } else if (['.ts', '.mjs', '.js'].includes(ext))
    pieces.push([text, ext === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS])
  const out = []
  for (const [code, kind] of pieces) {
    const sf = ts.createSourceFile('x', code, ts.ScriptTarget.Latest, true, kind)
    const walk = (n) => {
      if (n.getChildCount(sf) === 0) out.push(`${n.kind}:${n.getText(sf)}`)
      else for (const c of n.getChildren(sf)) walk(c)
    }
    walk(sf)
  }
  return out
}

export function sameCode(file, before, after) {
  if (strip(file, before) === strip(file, after)) return true
  // Prettier can move a line break around a comment: for scripts the tokens are compared as well
  const a = tokensOf(file, before)
  const b = tokensOf(file, after)
  if (!a.length) return false
  return (
    a.length === b.length &&
    a.every((t, i) => t === b[i]) &&
    cutHtmlAndStyles(file, before) === cutHtmlAndStyles(file, after)
  )
}

// the template and the styles of a .vue file, without comments, with the script cut out
function cutHtmlAndStyles(file, text) {
  if (extname(file) !== '.vue') return ''
  const { descriptor } = parseSfc(text, { filename: file })
  const parts = []
  if (descriptor.template) parts.push(descriptor.template.content)
  for (const s of descriptor.styles) parts.push(s.content)
  return parts
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
}

// ---- applying translations ---------------------------------------------------------------------------------------------------------
export function applyTo(file, text, translations) {
  const comments = commentsOf(file, text)
  const edits = comments
    .map((c, i) => [c, translations[String(i)]])
    .filter(([, t]) => t !== undefined)
    .map(([c, t]) => ({ start: c.start, end: c.end, text: t }))
  for (const [c, t] of comments
    .map((c, i) => [c, translations[String(i)]])
    .filter(([, t]) => t !== undefined)) {
    const mark =
      c.kind === 'line' ? '//' : c.kind === 'block' ? '/*' : c.kind === 'html' ? '<!--' : '#'
    if (!t.startsWith(mark))
      throw new Error(`${file}: a translation must start with ${mark}: ${t.slice(0, 40)}`)
  }
  let out = text
  for (const e of edits.sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return { out, count: edits.length }
}

// ---- the text format and the check for Dutch -------------------------------------------------------------------------------------------
const DUTCH =
  /\b(de|het|een|en|van|voor|niet|met|dat|die|wordt|worden|zijn|als|dan|ook|bij|naar|om|op|is|er|geen|maar|alleen|nog|deze|wat|moet|kan|elke|zodat|door|zonder|staat|komt|hier|nu|wij|we|ze|hij|je|dit|ons|maar|of|uit|aan|over|tot|wel|want|dus|onder|tussen|eerst|daarna|zelf)\b/gi
// Dutch words that are also English words are left out of the count
export const looksDutch = (text) => {
  const words = text.match(DUTCH) ?? []
  const strong = words.filter((w) => !/^(is|op|om|of|die|we|an|me|no|an|dan|over|zelf)$/i.test(w))
  return strong.length >= 2 || (strong.length === 1 && text.trim().split(/\s+/).length <= 4)
}

const raw = (text, c) => text.slice(c.start, c.end)

export function toText(entries) {
  return entries
    .map(([file, list]) => `## ${file}\n${list.map(([i, r]) => `[${i}] ${r}`).join('\n')}`)
    .join('\n\n')
}

export function fromText(text) {
  const out = {}
  let file = null
  let current = null
  for (const line of text.split('\n')) {
    const f = line.match(/^## (.+)$/)
    const c = line.match(/^\[(\d+)\] (.*)$/)
    if (f) {
      file = f[1]
      out[file] = {}
      current = null
    } else if (c && file) {
      current = c[1]
      out[file][current] = c[2]
    } else if (current && file) out[file][current] += `\n${line}`
  }
  // the blank lines between files belong to no comment
  for (const map of Object.values(out))
    for (const k of Object.keys(map)) map[k] = map[k].replace(/\n+$/, '')
  return out
}

// ---- command line --------------------------------------------------------------------------------------------------------------------
if (import.meta.url === `file://${process.argv[1]}`) {
  const command = args[0]
  const read = (f) => readFileSync(join(root, f), 'utf8')
  if (command === 'list' || command === 'remaining') {
    const entries = []
    for (const file of filesWithComments()) {
      const source = read(file)
      const comments = commentsOf(file, source)
      const flagged = comments.map((c) => looksDutch(c.text))
      // a line of a comment of several lines that does not look Dutch by itself, next to one that does, belongs to the same text
      const next = (i) =>
        comments[i] &&
        comments[i].kind === 'line' &&
        /^\s*\/\//.test(
          source.slice(source.lastIndexOf('\n', comments[i].start) + 1, comments[i].start + 2),
        )
      const list = comments
        .map((c, i) => [i, raw(source, c), c])
        .filter(([i, , c]) => {
          if (command === 'remaining' || args.includes('--dutch')) {
            if (flagged[i]) return true
            if (['line', 'hash'].includes(c.kind) && (flagged[i - 1] || flagged[i + 1]))
              return (
                c.text.trim().length > 0 && /[a-z]/i.test(c.text) && !/^[\s\-=*#~]*$/.test(c.text)
              )
            return false
          }
          return true
        })
        .map(([i, r]) => [i, r])
      void next
      if (list.length) entries.push([file, list])
    }
    const n = entries.reduce((s, [, l]) => s + l.length, 0)
    const out = flag('--text')
    if (out) writeFileSync(out, `${toText(entries)}\n`)
    else if (command === 'remaining')
      for (const [f, l] of entries)
        for (const [i, r] of l) console.log(`${f} [${i}] ${r.split('\n')[0].slice(0, 100)}`)
    console.log(`${n} comments in ${entries.length} files`)
  } else if (command === 'apply') {
    const translations = fromText(readFileSync(args[1], 'utf8'))
    let changed = 0
    for (const [file, map] of Object.entries(translations)) {
      const before = read(file)
      const { out, count } = applyTo(file, before, map)
      if (!sameCode(file, before, out))
        throw new Error(`${file}: the code changed, not only the comments`)
      if (out !== before) writeFileSync(join(root, file), out)
      changed += count
    }
    console.log(`${changed} comments replaced`)
  } else if (command === 'strip') {
    process.stdout.write(strip(args[1], readFileSync(join(root, args[1]), 'utf8')))
  } else if (command === 'check') {
    const base = flag('--base') ?? 'HEAD'
    let bad = 0
    for (const file of filesWithComments()) {
      let before
      try {
        before = execFileSync('git', ['show', `${base}:${file}`], {
          cwd: root,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        })
      } catch {
        continue
      }
      if (!sameCode(file, before, read(file))) {
        console.log(`different code: ${file}`)
        bad++
      }
    }
    console.log(bad ? `${bad} files differ` : 'the code without comments is equal to the base')
    process.exit(bad ? 1 : 0)
  } else {
    console.error('Usage: node scripts/rename/comments.mjs list|apply|strip|check ...')
    process.exit(2)
  }
}
