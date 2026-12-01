// Applies the CSS layer of the rename: the names of classes and of custom properties (`--x`), and the names of keyframes, in
// every place where they are written: selectors in .css files and in <style> of .vue files, `class` in templates (static and
// `:class`), and a few places in scripts (classList, className, querySelector, the property `class`). Only syntax places are
// changed, never text for visitors and never comments. Everything else that looks like a class name is listed in the report.
//
// Usage: node scripts/rename/apply-css.mjs [--root <dir>] [--report <file>] [--dry]
// The plan must be made first (node scripts/rename/plan.mjs).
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

const plan = JSON.parse(read('scripts/rename/plan/rename-plan.json'))
const glossary = JSON.parse(read('scripts/rename/glossary.json'))
// Classes that are made from a value of the content (`banner--${kleur}`): they change when that value changes (step 3)
const DEFERRED_CLASSES = new Set(args.includes('--no-defer') ? [] : ['banner--lichtgoud'])
// A step that renames only the classes in this list (the content step: banner--lichtgoud follows the colour value): nothing else
// in the CSS, in the custom properties or in the keyframes is touched
const ONLY = flag('--only-classes')?.split(',') ?? null
const classMap = new Map(
  plan.class
    .filter((e) => e.changed && !DEFERRED_CLASSES.has(e.old) && (!ONLY || ONLY.includes(e.old)))
    .map((e) => [e.old, e.new]),
)
if (ONLY)
  for (const name of ONLY)
    if (!classMap.has(name)) throw new Error(`--only-classes: '${name}' is not in the plan`)
const varMap = new Map(ONLY ? [] : plan.cssVar.filter((e) => e.changed).map((e) => [e.old, e.new]))

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
const inScope = (f) =>
  (/^(app|worker|scripts|tests)\//.test(f) ||
    ['nuxt.config.ts', 'content.config.ts'].includes(f)) &&
  !f.startsWith('app/bronafbeeldingen') &&
  !f.startsWith('scripts/rename/') &&
  f !== 'tests/rename-tools.test.mjs'
const files = tracked.filter(
  (f) => inScope(f) && ['.css', '.vue', '.ts', '.mjs', '.js'].includes(extname(f)),
)

// ---- keyframes: their names are Dutch too, and not in the plan ---------------------------------------------------------
const mask = (css) => {
  // comments, strings and url() become spaces of the same length, so offsets stay the same
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  return css
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/url\([^)]*\)/g, blank)
}
const keyframeNames = new Set()
for (const f of files) {
  const text = read(f)
  const css = f.endsWith('.css')
    ? [text]
    : f.endsWith('.vue')
      ? parseSfc(text, { filename: f }).descriptor.styles.map((s) => s.content)
      : []
  for (const c of css)
    for (const m of mask(c).matchAll(/@keyframes\s+([\w-]+)/g)) keyframeNames.add(m[1])
}
const keyframeMap = new Map()
for (const name of keyframeNames) {
  const to = translateName(name, glossary, 'class').name
  if (to !== name && !ONLY) keyframeMap.set(name, to)
}

// ---- helpers -----------------------------------------------------------------------------------------------------------
const log = { counts: new Map(), review: [], dynamic: [] }
const note = (file, kind) => {
  const e = log.counts.get(file) ?? {}
  e[kind] = (e[kind] ?? 0) + 1
  log.counts.set(file, e)
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Edits for the class tokens in a string of class names ('a b--c'); `at` is the offset of the first character of the string
function tokenEdits(text, at, file, edits) {
  for (const m of text.matchAll(/[^\s]+/g)) {
    const to = classMap.get(m[0])
    if (to) {
      edits.push({ start: at + m.index, end: at + m.index + m[0].length, text: to })
      note(file, 'classes')
    }
  }
}

// Edits for a CSS text: selectors, custom properties, keyframes
function cssEdits(css, at, file, edits) {
  const masked = mask(css)
  for (const m of masked.matchAll(/([^{};]+)\{/g)) {
    const prelude = m[1]
    const base = at + m.index
    if (/^\s*@/.test(prelude)) {
      const kf = prelude.match(/^\s*@(?:-\w+-)?keyframes\s+([\w-]+)/)
      if (kf && keyframeMap.has(kf[1])) {
        const start = prelude.indexOf(kf[1], prelude.indexOf('keyframes'))
        edits.push({
          start: base + start,
          end: base + start + kf[1].length,
          text: keyframeMap.get(kf[1]),
        })
        note(file, 'keyframes')
      }
      continue
    }
    for (const c of prelude.matchAll(/(?<!\d)\.([a-zA-Z_][\w-]*)/g)) {
      const to = classMap.get(c[1])
      if (to) {
        edits.push({ start: base + c.index + 1, end: base + c.index + 1 + c[1].length, text: to })
        note(file, 'classes')
      }
    }
    // a class in an attribute selector ([class*='x']) is in a string: look at it
    for (const a of css
      .slice(m.index, m.index + m[0].length)
      .matchAll(/\[class[~|^$*]?=\s*["']([^"']*)["']\]/g))
      log.review.push({ file, text: `attribute selector ${a[0]}` })
  }
  // custom properties: declared (`--x:`) or used (`var(--x)`), outside comments and strings
  for (const m of masked.matchAll(/(?<![\w-])--([a-zA-Z][\w-]*)(?![\w-])/g)) {
    const to = varMap.get(m[1])
    if (to) {
      edits.push({ start: at + m.index + 2, end: at + m.index + 2 + m[1].length, text: to })
      note(file, 'cssVars')
    }
  }
  // the names of keyframes in animation and animation-name
  for (const m of masked.matchAll(/(?<![\w-])animation(?:-name)?\s*:([^;}]*)/g)) {
    for (const t of m[1].matchAll(/[\w-]+/g)) {
      const to = keyframeMap.get(t[0])
      if (to) {
        const start = at + m.index + m[0].length - m[1].length + t.index
        edits.push({ start, end: start + t[0].length, text: to })
        note(file, 'keyframes')
      }
    }
  }
}

// custom properties named in a script or template (a string or a style object): `--x` that is not part of a longer name
function varEditsInText(text, at, file, edits) {
  for (const m of text.matchAll(/(?<![\w-])--([a-zA-Z][\w-]*)(?![\w-])/g)) {
    const to = varMap.get(m[1])
    if (to) {
      edits.push({ start: at + m.index + 2, end: at + m.index + 2 + m[1].length, text: to })
      note(file, 'cssVars')
    }
  }
}

const CLASSLIST = new Set(['add', 'remove', 'toggle', 'contains', 'replace'])
const SELECTOR_CALLS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches'])
const isCompare = (n) =>
  ts.isBinaryExpression(n) &&
  [
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ].includes(n.operatorToken.kind)

// Edits for the class names in an expression that makes a class (`:class="..."`): strings in a branch, an array or an object
function classExpression(code, file, offset, edits) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const stringEdits = (n) => {
    const inner = n.getStart(sf) + 1
    tokenEdits(n.text, offset + inner, file, edits)
  }
  const visit = (n) => {
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n))
      return visit(n.expression)
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return stringEdits(n)
    if (ts.isTemplateExpression(n)) {
      // `melding--${soort}`: a class that is built from parts cannot be renamed by name: look at it
      log.dynamic.push({ file, text: n.getText(sf) })
      // the last word before ${...} is the start of a class (`melding--`): its base is renamed, the value after it is renamed
      // with the content that passes it (see TEXT_REPLACEMENTS)
      const piece = (literal) => {
        const at = offset + literal.getStart(sf) + 1
        const words = [...literal.text.matchAll(/[^\s]+/g)]
        const lastWord = words.at(-1)
        const dynamic =
          lastWord && lastWord.index + lastWord[0].length === literal.text.length ? lastWord : null
        for (const w of words) {
          if (w === dynamic) continue
          const to = classMap.get(w[0])
          if (to) {
            edits.push({ start: at + w.index, end: at + w.index + w[0].length, text: to })
            note(file, 'classes')
          }
        }
        if (dynamic) {
          const m = dynamic[0].match(/^(.+?)(--|__)$/)
          if (m && classMap.has(m[1])) {
            edits.push({
              start: at + dynamic.index,
              end: at + dynamic.index + m[1].length,
              text: classMap.get(m[1]),
            })
            note(file, 'classes')
          }
        }
      }
      piece(n.head)
      for (const span of n.templateSpans) piece(span.literal)
      return
    }
    if (ts.isArrayLiteralExpression(n)) return n.elements.forEach(visit)
    if (ts.isConditionalExpression(n)) {
      visit(n.whenTrue)
      return visit(n.whenFalse)
    }
    if (ts.isBinaryExpression(n) && !isCompare(n)) {
      const op = n.operatorToken.kind
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) return visit(n.right)
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
        visit(n.left)
        return visit(n.right)
      }
      return
    }
    if (ts.isObjectLiteralExpression(n)) {
      for (const p of n.properties) {
        if (ts.isPropertyAssignment(p)) {
          if (ts.isStringLiteral(p.name)) stringEdits(p.name)
          else if (ts.isIdentifier(p.name) && classMap.has(p.name.text)) {
            edits.push({
              start: offset + p.name.getStart(sf),
              end: offset + p.name.getEnd(),
              text: classMap.get(p.name.text),
            })
            note(file, 'classes')
          }
        } else if (ts.isShorthandPropertyAssignment(p) && classMap.has(p.name.text))
          log.review.push({ file, text: `shorthand class key { ${p.name.text} } in :class` })
      }
    }
  }
  visit(sf.statements[0]?.expression ?? sf)
}

// Class names in a script: classList, className, selectors, a property `class`
function scriptEdits(code, file, kind, offset, edits) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
  const strings = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      tokenEdits(node.text, offset + node.getStart(sf) + 1, file, edits)
    else if (ts.isTemplateExpression(node)) log.dynamic.push({ file, text: node.getText(sf) })
  }
  const selector = (node) => {
    if (!(ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) return
    for (const c of node.text.matchAll(/(?<!\d)\.([a-zA-Z_][\w-]*)/g)) {
      const to = classMap.get(c[1])
      if (to) {
        const start = offset + node.getStart(sf) + 1 + c.index + 1
        edits.push({ start, end: start + c[1].length, text: to })
        note(file, 'classes')
      }
    }
  }
  const handled = new Set()
  const walk = (n) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const name = n.expression.name.text
      const target = n.expression.expression
      if (
        CLASSLIST.has(name) &&
        ts.isPropertyAccessExpression(target) &&
        target.name.text === 'classList'
      )
        for (const a of n.arguments) (strings(a), handled.add(a))
      if (SELECTOR_CALLS.has(name)) for (const a of n.arguments) (selector(a), handled.add(a))
    }
    if (
      ts.isBinaryExpression(n) &&
      [ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken].includes(n.operatorToken.kind) &&
      ts.isPropertyAccessExpression(n.left) &&
      n.left.name.text === 'className'
    )
      (strings(n.right), handled.add(n.right))
    if (
      ts.isPropertyAssignment(n) &&
      (n.name.getText(sf) === 'class' || n.name.getText(sf) === 'className')
    )
      (strings(n.initializer), handled.add(n.initializer))
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !handled.has(n)) {
      // a string that is only class names, or a selector of class names, and was not in a place we know: look at it
      const tokens = n.text.split(/\s+/).filter(Boolean)
      if (tokens.length && tokens.every((t) => classMap.has(t)) && !isCompare(n.parent))
        log.review.push({ file, text: `string of class names '${n.text}'` })
      else if (
        /(^|[\s,>+~])\.[a-zA-Z_][\w-]*/.test(n.text) &&
        [...n.text.matchAll(/\.([a-zA-Z_][\w-]*)/g)].some((c) => classMap.has(c[1]))
      )
        log.review.push({ file, text: `selector string '${n.text}'` })
    }
    ts.forEachChild(n, walk)
  }
  walk(sf)
}

// ---- .vue --------------------------------------------------------------------------------------------------------------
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
        if (p.type === 6 && p.name === 'class' && p.value)
          tokenEdits(p.value.content, p.value.loc.start.offset + 1, file, edits)
        else if (
          p.type === 7 &&
          p.name === 'bind' &&
          p.arg?.isStatic &&
          p.arg.content === 'class' &&
          p.exp
        )
          classExpression(`(${p.exp.content})`, file, p.exp.loc.start.offset - 1, edits)
        else if (p.type === 6 && p.name === 'style' && p.value)
          varEditsInText(p.value.content, p.value.loc.start.offset + 1, file, edits)
        else if (
          p.type === 7 &&
          p.name === 'bind' &&
          p.arg?.isStatic &&
          p.arg.content === 'style' &&
          p.exp
        )
          varEditsInText(p.exp.content, p.exp.loc.start.offset, file, edits)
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

// Values that make a class by name (`melding--${soort}`, `accent--${accentKleur}`) are renamed with the class, in the places that
// are not content (the props of a component and the attributes that pass them)
const TEXT_REPLACEMENTS = {
  'app/components/FormMessage.vue': [
    ["soort: 'fout' | 'goed'", "soort: 'error' | 'good'"],
    ["soort === 'goed'", "soort === 'good'"],
  ],
  'app/components/ContactForm.vue': [
    ['soort="goed"', 'soort="good"'],
    ['soort="fout"', 'soort="error"'],
  ],
  'app/components/SheetMusicForm.vue': [
    ['soort="goed"', 'soort="good"'],
    ['soort="fout"', 'soort="error"'],
  ],
  'app/components/NewsletterForm.vue': [
    ['soort="goed"', 'soort="good"'],
    ['soort="fout"', 'soort="error"'],
  ],
  'app/components/HeadingBlock.vue': [["'goudtekst' | 'diep'", "'gold-text' | 'deep'"]],
  'app/pages/index.vue': [
    ['accent-kleur="goudtekst"', 'accent-kleur="gold-text"'],
    ['accent-kleur="diep"', 'accent-kleur="deep"'],
  ],
}
function replaceTexts(text, file) {
  let out = text
  if (args.includes('--no-texts')) return out
  for (const [from, to] of TEXT_REPLACEMENTS[file] ?? []) {
    if (!out.includes(from)) throw new Error(`${file}: expected text not found: ${from}`)
    out = out.split(from).join(to)
    note(file, 'texts')
  }
  return out
}

// ---- run ---------------------------------------------------------------------------------------------------------------
const results = new Map()
for (const file of files) {
  const text = read(file)
  const edits = []
  const ext = extname(file)
  if (ext === '.css') cssEdits(text, 0, file, edits)
  else if (ext === '.vue') vueEdits(text, file, edits)
  else {
    scriptEdits(text, file, ext === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS, 0, edits)
    // custom properties in strings of a script (setProperty, a style object)
    varEditsInText(text, 0, file, edits)
  }
  if (ext === '.vue') {
    // custom properties in the script part and the template text that no rule above saw (e.g. in a string)
    const { descriptor } = parseSfc(text, { filename: file })
    for (const block of [descriptor.script, descriptor.scriptSetup])
      if (block) varEditsInText(block.content, block.loc.start.offset, file, edits)
  }
  const out = replaceTexts(edits.length ? applyEdits(text, edits, file) : text, file)
  if (out !== text) results.set(file, out)
}

// what this step renamed, for compare.mjs --css-map
mkdirSync(join(root, 'scripts/rename/plan'), { recursive: true })
writeFileSync(
  join(root, 'scripts/rename/plan/applied-css-map.json'),
  `${JSON.stringify(
    {
      class: [...classMap].map(([old, to]) => ({ old, new: to })),
      cssVar: [...varMap].map(([old, to]) => ({ old, new: to })),
      // every class of the plan, also those that keep their name (a string of class names may mix both)
      known: plan.class.map((e) => e.old),
      keyframes: [...keyframeMap].map(([old, to]) => ({ old, new: to })),
      // values that were renamed with a class (see TEXT_REPLACEMENTS), as strings
      values: [
        { old: 'goed', new: 'good' },
        { old: 'fout', new: 'error' },
        { old: 'goudtekst', new: 'gold-text' },
        { old: 'diep', new: 'deep' },
      ],
    },
    null,
    1,
  )}\n`,
)

const lines = ['# CSS rename report (apply-css.mjs)', '']
lines.push(
  `Classes in the plan: ${classMap.size}. Custom properties: ${varMap.size}. Keyframes: ${keyframeMap.size} (${[...keyframeMap].map(([a, b]) => `${a} to ${b}`).join(', ')}).`,
)
lines.push(`Files changed: ${results.size}.`, '')
lines.push(
  '## Classes built from parts (look at each)',
  '',
  ...(log.dynamic.length ? log.dynamic.map((d) => `- ${d.file}: ${d.text}`) : ['None.']),
  '',
)
lines.push('## Other places that look like a class name (look at each)', '')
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
void escapeRe
