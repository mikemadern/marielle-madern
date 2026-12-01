// Applies the rename plan to the code: files and folders (git mv, with every import and path that points at them) and the
// names in the code (identifiers in TypeScript, JavaScript, the script and template of .vue files). Only syntax places are
// changed (an identifier, a component tag, an attribute name, an emitted event name), never text for visitors and never
// comments (those come in their own step). Names that are also a content key, a request field, a class, a database column or
// an environment name are left for the step of that layer (the `deferred` list in the report), so every name is renamed in
// all its places at once.
//
// Usage: node scripts/rename/apply.mjs [--root <dir>] [--git] [--report <file>] [--dry]
//   --root    the repository to change (default: the current one); run it on a copy first
//   --git     move files with `git mv` (default: plain moves)
//   --dry     report only, change nothing
// The plan must be made first (node scripts/rename/plan.mjs --root <dir> is not needed: this script makes it itself).
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { dirname, extname, join, posix, relative } from 'node:path'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'

const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1]
}
const root = flag('--root') ?? process.cwd()
const useGit = args.includes('--git')
const dry = args.includes('--dry')
const reportFile = flag('--report')

const plan = JSON.parse(readFileSync(join(root, 'scripts/rename/plan/rename-plan.json'), 'utf8'))

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
const read = (f) => readFileSync(join(root, f), 'utf8')

// ---- what changes in this step -------------------------------------------------------------------------------------------
const CODE_DIRS = ['app/', 'worker/', 'scripts/', 'tests/']
const ROOT_CODE = ['nuxt.config.ts', 'content.config.ts', 'eslint.config.mjs']
const skip = (f) =>
  f.startsWith('app/bronafbeeldingen') ||
  f.startsWith('scripts/rename/') ||
  f === 'tests/rename-tools.test.mjs'
const inScope = (f) => (CODE_DIRS.some((d) => f.startsWith(d)) || ROOT_CODE.includes(f)) && !skip(f)

// Names that belong to another layer stay for now: renaming the identifier would break the place where the name is a key of
// content, a field of the request or answer, a class, a column, or an environment name.
const DEFERRED_LAYERS = [
  'class',
  'contentKey',
  'contentValue',
  'errorCode',
  'envName',
  'requestField',
  'turnstileAction',
  'dbColumn',
  'dbTable',
  'dbIndex',
  'storageKey',
]
const changed = (layer) => plan[layer].filter((e) => e.changed)
const deferredNames = new Set(DEFERRED_LAYERS.flatMap((l) => plan[l].map((e) => e.old)))
const baseMap = new Map()
let identMap = baseMap
const deferred = []
for (const e of changed('identifier')) {
  if (deferredNames.has(e.old)) deferred.push(e)
  else baseMap.set(e.old, e.new)
}
// Names that are local to one file and would collide with a name already there; they get another English name in that file only
const FILE_OVERRIDES = {
  'scripts/afbeeldingen.mjs': { breedte: 'targetWidth', relatief: 'relativePath' },
  'scripts/og/maak.mjs': { lijnen: 'lineList', boom: 'buildTree' },
  'worker/brevo.mjs': { nieuw: 'payload' },
  'worker/brevo.test.mjs': { aanmelden: 'signUp' },
  'worker/onderhoud.mjs': { uitkomst: 'outcome' },
}
const mapFor = (file) =>
  FILE_OVERRIDES[file] ? new Map([...baseMap, ...Object.entries(FILE_OVERRIDES[file])]) : baseMap
// the page names of the routes are addresses: files in app/pages keep their names
const PAGE_DIRS = ['app/pages/']

// ---- files and folders ------------------------------------------------------------------------------------------------
const fileMap = new Map(plan.file.map((e) => [e.old, e.new]))
const dirMap = new Map(plan.dir.map((e) => [e.old, e.new]))
const moves = new Map() // old path -> new path
for (const f of tracked) {
  if (!inScope(f) || ROOT_CODE.includes(f) || PAGE_DIRS.some((d) => f.startsWith(d))) continue
  const parts = f.split('/')
  const base = parts.pop()
  const [stem, ...ext] = base.split('.')
  const newStem = fileMap.get(stem) ?? stem
  const newDirs = parts.map((d) => dirMap.get(d) ?? d)
  const target = [...newDirs, [newStem, ...ext].join('.')].join('/')
  if (target !== f) moves.set(f, target)
}
// generated files that are not in git but are named in code and ignore files
const EXTRA_PATHS = new Map([['worker/bladmuziek.json', 'worker/sheet-music.json']])
const newPathOf = (oldPath) => moves.get(oldPath) ?? EXTRA_PATHS.get(oldPath) ?? oldPath
const oldPathSet = new Set(tracked)
const EXTENSIONS = ['', '.ts', '.mjs', '.js', '.vue', '.css', '.json', '.d.ts']

// Resolves an import specifier of a file (old layout) to an old repo path, or null
function resolveSpecifier(spec, fromFile) {
  const candidates = []
  if (spec.startsWith('./') || spec.startsWith('../')) {
    candidates.push(posix.normalize(posix.join(posix.dirname(fromFile), spec)))
  } else if (spec.startsWith('~/') || spec.startsWith('@/')) candidates.push(`app/${spec.slice(2)}`)
  else if (spec.startsWith('~~/') || spec.startsWith('@@/')) candidates.push(spec.slice(3))
  else return null
  for (const c of candidates)
    for (const ext of EXTENSIONS) {
      if (oldPathSet.has(c + ext) || EXTRA_PATHS.has(c + ext)) return { path: c + ext, ext }
      if (oldPathSet.has(`${c}/index${ext}`)) return { path: `${c}/index${ext}`, ext, index: true }
    }
  return null
}

// Gives the specifier for the moved target, in the style of the old one
function newSpecifier(spec, fromFile, hit) {
  const target = newPathOf(hit.path)
  const targetNoExt = hit.index
    ? posix.dirname(target)
    : hit.ext
      ? target.slice(0, -hit.ext.length)
      : target
  const from = newPathOf(fromFile)
  if (spec.startsWith('~/') || spec.startsWith('@/'))
    return `${spec.slice(0, 2)}${posix.relative('app', targetNoExt)}${hit.ext && !hit.index ? hit.ext : ''}`
  if (spec.startsWith('~~/') || spec.startsWith('@@/'))
    return `${spec.slice(0, 3)}${targetNoExt}${hit.ext && !hit.index ? hit.ext : ''}`
  let rel = posix.relative(posix.dirname(from), targetNoExt)
  if (!rel.startsWith('.')) rel = `./${rel}`
  return rel + (hit.ext && !hit.index ? hit.ext : '')
}

// ---- edits on source text -------------------------------------------------------------------------------------------------
const log = { files: new Map(), strings: [], collisions: [], unplaced: [] }
const note = (file, kind) => {
  const e = log.files.get(file) ?? {}
  e[kind] = (e[kind] ?? 0) + 1
  log.files.set(file, e)
}

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
const camel = (s) => s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())
const pascal = (s) => camel(s).replace(/^./, (c) => c.toUpperCase())

// A name in an attribute (kebab or camel) mapped through the identifier map; returns the new text or null
function attributeName(name) {
  const c = camel(name)
  const direct = identMap.get(c) ?? identMap.get(name)
  if (!direct) return null
  return name.includes('-') ? kebab(direct) : direct
}

// String values that are used as keys (F[naamFout], a provider name) and so must follow the name they point at. Every other
// string that equals a renamed name is a value of its own (a state, a request value, a label) and stays; they are in the report.
const FORM_KEYS = ['naamLeeg', 'emailLeeg', 'emailOngeldig', 'berichtLeeg']
const STRING_RENAMES = {
  'app/components/BladmuziekFormulier.vue': FORM_KEYS,
  'app/components/ContactFormulier.vue': FORM_KEYS,
  'app/components/NieuwsbriefFormulier.vue': FORM_KEYS,
  'nuxt.config.ts': ['statisch'],
}

const EMIT_CALLS = new Set(['emit', '$emit'])
const NAME_STRING_CALLS = new Set(['useTemplateRef', 'resolveComponent'])

// Edits for all identifiers (and a few string literals) in a piece of TS or JS. `offset` is where the piece starts in the file.
function scriptEdits(code, file, kind, offset, edits, sheet) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
  const seen = sheet?.names
  const visit = (n, inEmitsType) => {
    if (ts.isIdentifier(n)) {
      seen?.add(n.text)
      const to = identMap.get(n.text)
      if (to) {
        edits.push({ start: offset + n.getStart(sf), end: offset + n.getEnd(), text: to })
        note(file, 'identifiers')
      }
    } else if (ts.isStringLiteralLike(n)) {
      const from = n.text
      const parent = n.parent
      let handled = false
      const to = identMap.get(from)
      if (to) {
        const call = ts.isCallExpression(parent)
          ? parent
          : ts.isArrayLiteralExpression(parent) && ts.isCallExpression(parent.parent)
            ? parent.parent
            : null
        const calleeName = call
          ? ts.isIdentifier(call.expression)
            ? call.expression.text
            : ts.isPropertyAccessExpression(call.expression)
              ? call.expression.name.text
              : ''
          : ''
        const isEmit =
          (EMIT_CALLS.has(calleeName) && call.arguments[0] === n) ||
          (calleeName === 'defineEmits' && call) ||
          inEmitsType
        const isName = NAME_STRING_CALLS.has(calleeName) && call.arguments[0] === n
        if (isEmit || isName) {
          edits.push({ start: offset + n.getStart(sf) + 1, end: offset + n.getEnd() - 1, text: to })
          note(file, 'eventOrRefStrings')
          handled = true
        }
      }
      if (!handled && to && STRING_RENAMES[file]?.includes(from)) {
        edits.push({ start: offset + n.getStart(sf) + 1, end: offset + n.getEnd() - 1, text: to })
        note(file, 'keyStrings')
        handled = true
      }
      if (!handled && /^[\w$-]+$/.test(from) && identMap.has(from))
        log.strings.push({ file, text: from })
      if (!handled && /^[A-Za-z0-9_-]+$/.test(from) === false) seen?.add(from)
    }
    const emitsCall =
      ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'defineEmits'
    ts.forEachChild(n, (c) => visit(c, inEmitsType || emitsCall))
  }
  visit(sf, false)
  // specifiers of imports, dynamic imports and path-like strings
  const specifier = (lit) => {
    const hit = resolveSpecifier(lit.text, file)
    if (!hit) return
    const next = newSpecifier(lit.text, file, hit)
    if (next !== lit.text) {
      edits.push({
        start: offset + lit.getStart(sf) + 1,
        end: offset + lit.getEnd() - 1,
        text: next,
      })
      note(file, 'paths')
    }
  }
  const walkPaths = (n) => {
    if (
      (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) &&
      n.moduleSpecifier &&
      ts.isStringLiteral(n.moduleSpecifier)
    )
      specifier(n.moduleSpecifier)
    else if (
      ts.isCallExpression(n) &&
      (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(n.expression) && ['require', 'URL'].includes(n.expression.text)) ||
        (ts.isNewExpression?.(n.parent) && false)) &&
      n.arguments[0] &&
      ts.isStringLiteral(n.arguments[0])
    )
      specifier(n.arguments[0])
    else if (
      ts.isNewExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === 'URL' &&
      n.arguments?.[0] &&
      ts.isStringLiteral(n.arguments[0])
    )
      specifier(n.arguments[0])
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      // a string that is a path or a specifier on its own: './x', '../x', '~/x' (also in lists and options)
      if (
        /^(\.\.?\/|~\/|~~\/)/.test(n.text) &&
        !ts.isImportDeclaration(n.parent) &&
        !ts.isExportDeclaration(n.parent)
      )
        specifier(n)
    }
    ts.forEachChild(n, walkPaths)
  }
  walkPaths(sf)
}

function applyEdits(text, edits, file) {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end)
  // the same place found twice (a path string seen by two rules) is applied once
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

// ---- .vue ------------------------------------------------------------------------------------------------------------------
function vueEdits(source, file, edits, sheet) {
  const { descriptor } = parseSfc(source, { filename: file })
  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (!block) continue
    scriptEdits(block.content, file, ts.ScriptKind.TS, block.loc.start.offset, edits, sheet)
  }
  // v-bind(name) in styles
  for (const style of descriptor.styles) {
    for (const m of style.content.matchAll(/v-bind\(\s*([A-Za-z_$][\w$]*)/g)) {
      const to = identMap.get(m[1])
      if (to) {
        const start = style.loc.start.offset + m.index + m[0].length - m[1].length
        edits.push({ start, end: start + m[1].length, text: to })
        note(file, 'identifiers')
      }
    }
  }
  const tpl = descriptor.template?.ast
  if (!tpl) return
  const expression = (exp, wrap) => {
    if (!exp || !exp.loc || !exp.content) return
    const [pre, post] = wrap
    const code = pre + exp.content + post
    scriptEdits(code, file, ts.ScriptKind.TS, exp.loc.start.offset - pre.length, edits, sheet)
  }
  const walk = (node) => {
    if (node.type === 1) {
      // element
      const isComponent = node.tagType === 1
      if (isComponent) {
        const name = node.tag
        const mapped = /^[A-Z]/.test(name) ? identMap.get(name) : identMap.get(pascal(name))
        if (mapped) {
          const text = /^[A-Z]/.test(name) ? mapped : kebab(mapped)
          const inner = source.slice(node.loc.start.offset, node.loc.end.offset)
          edits.push({
            start: node.loc.start.offset + 1,
            end: node.loc.start.offset + 1 + name.length,
            text,
          })
          const close = inner.lastIndexOf(`</${name}`)
          if (close > 0)
            edits.push({
              start: node.loc.start.offset + close + 2,
              end: node.loc.start.offset + close + 2 + name.length,
              text,
            })
          note(file, 'components')
        }
      }
      for (const p of node.props) {
        if (p.type === 6) {
          // plain attribute
          const to = attributeName(p.name)
          if (to) {
            edits.push({
              start: p.loc.start.offset,
              end: p.loc.start.offset + p.name.length,
              text: to,
            })
            note(file, 'attributes')
          }
          if ((p.name === 'ref' || p.name === 'is') && p.value) {
            const v = identMap.get(p.value.content)
            if (v) {
              edits.push({
                start: p.value.loc.start.offset + 1,
                end: p.value.loc.end.offset - 1,
                text: v,
              })
              note(file, 'attributes')
            }
          }
        } else if (p.type === 7) {
          if (p.arg && p.arg.isStatic && p.arg.content) {
            const to = attributeName(p.arg.content)
            if (to) {
              edits.push({
                start: p.arg.loc.start.offset,
                end: p.arg.loc.start.offset + p.arg.content.length,
                text: to,
              })
              note(file, 'attributes')
            }
          } else if (p.arg && !p.arg.isStatic) expression(p.arg, ['(', ')'])
          if (p.exp) {
            if (p.name === 'for') {
              const m = p.exp.content.match(/^([\s\S]*?)\s+(?:in|of)\s+([\s\S]*)$/)
              if (m) {
                const base = p.exp.loc.start.offset
                const left = m[1]
                const right = m[2]
                const stripped = left.replace(/^\s*\(/, '').replace(/\)\s*$/, '')
                const leftAt = base + left.indexOf(stripped)
                scriptEdits(`(${stripped}) => 0`, file, ts.ScriptKind.TS, leftAt - 1, edits, sheet)
                const rightAt = base + p.exp.content.length - right.length
                scriptEdits(`(${right})`, file, ts.ScriptKind.TS, rightAt - 1, edits, sheet)
              }
            } else if (p.name === 'slot') expression(p.exp, ['(', ') => 0'])
            else if (p.name === 'on') {
              // a handler: an expression, or statements
              const c = p.exp.content
              const asFunction = /^\s*(\(|[\w$]+\s*=>|function|async)/.test(c)
              const simple = /^[\w$.]+$/.test(c.trim())
              if (simple || asFunction || !/[;=]/.test(c)) expression(p.exp, ['(', ')'])
              else expression(p.exp, ['() => {', '}'])
            } else expression(p.exp, ['(', ')'])
          }
        }
      }
    } else if (node.type === 5 && node.content) expression(node.content, ['(', ')'])
    for (const c of node.children ?? []) walk(c)
  }
  walk(tpl)
}

// ---- text files that name paths and package scripts ------------------------------------------------------------------------
const SCRIPT_NAMES = new Map([
  ['afbeeldingen', 'images'],
  ['controle:uitvoer', 'check:output'],
  ['controle', 'check'],
  ['bladmuziek', 'sheet-music'],
  ['lettertype', 'font'],
])
const ENV_NAMES = new Map([
  ['NUXT_PUBLIC_METEN_AAN', 'NUXT_PUBLIC_ANALYTICS_ENABLED'],
  ['NUXT_PUBLIC_METEN_HOSTS', 'NUXT_PUBLIC_ANALYTICS_HOSTS'],
])
const TEXT_FILES = tracked.filter(
  (f) =>
    /\.(md|yml|yaml|json|jsonc|ts|mjs|js|vue|css)$/.test(f) ||
    ['.gitignore', '.prettierignore', 'package.json'].includes(f),
)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pathPairs = [...moves, ...EXTRA_PATHS].sort((a, b) => b[0].length - a[0].length)
const pathRe = pathPairs.length
  ? new RegExp(`(?<![\\w./~-])(?:${pathPairs.map(([o]) => escapeRe(o)).join('|')})(?![\\w-])`, 'g')
  : null
const scriptRe = new RegExp(
  `(\\bpnpm(?: run)?\\s+)(${[...SCRIPT_NAMES.keys()].map(escapeRe).join('|')})(?![\\w:-])`,
  'g',
)
const envRe = new RegExp([...ENV_NAMES.keys()].join('|'), 'g')

function textRewrite(text, file) {
  let out = text
  if (pathRe) out = out.replace(pathRe, (m) => (note(file, 'paths'), newPathOf(m)))
  out = out.replace(
    scriptRe,
    (m, pre, name) => (note(file, 'scripts'), pre + SCRIPT_NAMES.get(name)),
  )
  out = out.replace(envRe, (m) => (note(file, 'env'), ENV_NAMES.get(m)))
  return out
}

function packageJsonRewrite(text) {
  const pkg = JSON.parse(text)
  const scripts = {}
  for (const [name, command] of Object.entries(pkg.scripts)) {
    const base = name.split(':')[0]
    const full =
      SCRIPT_NAMES.get(name) ??
      (SCRIPT_NAMES.has(base) ? `${SCRIPT_NAMES.get(base)}${name.slice(base.length)}` : name)
    scripts[full] = command
  }
  pkg.scripts = scripts
  return `${JSON.stringify(pkg, null, 2)}\n`
}

// ---- proof that every name still points at the same thing ----------------------------------------------------------
// For every identifier in a piece of code, the TypeScript binder says which declaration it belongs to (or none, for a global).
// The same code before and after the rename has the same identifiers in the same order, so the two lists of declarations must
// be equal. A new name that is already used in the scope, or two names that become one, show up as a difference.
function symbolKeys(code, name, kind) {
  const fileName = `/virtual/${name.replace(/[^\w.]/g, '_')}${kind === ts.ScriptKind.JS ? '.js' : '.ts'}`
  const created = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind)
  const options = {
    noLib: true,
    noResolve: true,
    allowJs: true,
    target: ts.ScriptTarget.Latest,
    types: [],
  }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (n, ...rest) => (n === fileName ? created : original(n, ...rest))
  host.fileExists = (n) => n === fileName
  host.readFile = (n) => (n === fileName ? code : undefined)
  const program = ts.createProgram([fileName], options, host)
  const checker = program.getTypeChecker()
  const sf = program.getSourceFile(fileName)
  const tokens = []
  const walk = (n) => {
    if (ts.isIdentifier(n)) tokens.push(n)
    ts.forEachChild(n, walk)
  }
  walk(sf)
  const index = new Map(tokens.map((t, i) => [t.getStart(sf), i]))
  return tokens.map((t) => {
    const symbol = checker.getSymbolAtLocation(t)
    if (!symbol) return { text: t.text, key: 'none' }
    const where = (symbol.declarations ?? []).map((d) => {
      const name = ts.getNameOfDeclaration(d) ?? d
      return index.get(name.getStart(sf)) ?? `at${index.size}`
    })
    return {
      text: t.text,
      key: where.join(',') || 'none',
      line: sf.getLineAndCharacterOfPosition(t.getStart(sf)).line + 1,
    }
  })
}

function scriptPieces(text, file, ext) {
  if (ext === '.vue') {
    const { descriptor } = parseSfc(text, { filename: file })
    return [descriptor.script?.content, descriptor.scriptSetup?.content].filter(
      (c) => c !== undefined,
    )
  }
  return [text]
}

function checkSameMeaning(before, after, file, ext) {
  const kind = ext === '.mjs' || ext === '.js' ? ts.ScriptKind.JS : ts.ScriptKind.TS
  const a = scriptPieces(before, file, ext)
  const b = scriptPieces(after, file, ext)
  a.forEach((piece, i) => {
    const x = symbolKeys(piece, `${file}.${i}`, kind)
    const y = symbolKeys(b[i], `${file}.${i}`, kind)
    if (x.length !== y.length) {
      const at = x.findIndex((t, k) => !y[k] || (identMap.get(t.text) ?? t.text) !== y[k].text)
      log.collisions.push({
        file,
        from: x[at]?.text ?? '?',
        to: y[at]?.text ?? '?',
        why: `the number of identifiers changed (${x.length} to ${y.length}), first difference at token ${at}, line ${x[at]?.line}`,
      })
      return
    }
    const seen = new Set()
    x.forEach((t, k) => {
      if (t.key !== y[k].key) {
        const id = `${t.text}>${y[k].text}`
        if (seen.has(id)) return
        seen.add(id)
        log.collisions.push({
          file,
          from: t.text,
          to: y[k].text,
          why: `line ${t.line}: it no longer points at the same declaration`,
        })
      }
    })
  })
}

// ---- run -------------------------------------------------------------------------------------------------------------------
const results = new Map() // file -> new text
for (const file of tracked) {
  if (skip(file) || file.startsWith('content/') || file.startsWith('public/')) continue
  if (!TEXT_FILES.includes(file)) continue
  let text = read(file)
  const before = text
  const edits = []
  const sheet = { names: new Set() }
  const ext = extname(file)
  identMap = mapFor(file)
  if (inScope(file)) {
    if (ext === '.vue') vueEdits(text, file, edits, sheet)
    else if (ext === '.ts') scriptEdits(text, file, ts.ScriptKind.TS, 0, edits, sheet)
    else if (ext === '.mjs' || ext === '.js')
      scriptEdits(text, file, ts.ScriptKind.JS, 0, edits, sheet)
    text = applyEdits(text, edits, file)
    if (edits.length && ['.ts', '.mjs', '.js', '.vue'].includes(ext))
      checkSameMeaning(before, text, file, ext)
  }
  if (file === 'package.json') text = packageJsonRewrite(text)
  text = textRewrite(text, file)
  if (text !== before) results.set(file, text)
}

// ---- report ----------------------------------------------------------------------------------------------------------------
const lines = ['# Rename report (apply.mjs)', '']
lines.push(
  `Identifiers renamed: ${baseMap.size} names. Left for later layers: ${deferred.length} names.`,
)
lines.push(`Files moved: ${moves.size}. Files changed in text: ${results.size}.`, '')
lines.push('## Collisions (must be empty)', '')
lines.push(
  ...(log.collisions.length
    ? log.collisions.map((c) => `- ${c.file}: ${c.from} to ${c.to} (${c.why})`)
    : ['None.']),
  '',
)
lines.push('## String literals equal to a renamed name that were not changed (look at each)', '')
const uniq = [...new Map(log.strings.map((s) => [`${s.file}:${s.text}`, s])).values()]
lines.push(...(uniq.length ? uniq.map((s) => `- ${s.file}: '${s.text}'`) : ['None.']), '')
lines.push('## Deferred identifiers (renamed with their own layer)', '')
lines.push(deferred.map((e) => `\`${e.old}\``).join(', '), '')
lines.push('## Moves', '', ...[...moves].map(([o, n]) => `- ${o} to ${n}`), '')
lines.push('## Changes per file', '')
for (const [f, c] of [...log.files].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
  lines.push(
    `- ${f}: ${Object.entries(c)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
  )
if (reportFile) writeFileSync(reportFile, `${lines.join('\n')}\n`)
console.log(lines.slice(0, 8).join('\n'))
if (log.collisions.length) {
  console.error(`${log.collisions.length} collisions: not applying. See the report.`)
  process.exit(1)
}
if (dry) process.exit(0)

// ---- write -----------------------------------------------------------------------------------------------------------------
for (const [file, text] of results) writeFileSync(join(root, file), text)
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
for (const [from, to] of moves) {
  mkdirSync(dirname(join(root, to)), { recursive: true })
  if (useGit) git('mv', from, to)
  else renameSync(join(root, from), join(root, to))
}
// empty folders left behind
const prune = (dir) => {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const full = join(dir, entry.name)
    prune(full)
    if (readdirSync(full).length === 0) rmSync(full, { recursive: true })
  }
}
for (const d of ['app', 'worker', 'scripts', 'tests']) prune(join(root, d))
console.log(`Done: ${moves.size} files moved, ${results.size} files changed.`)
void relative
