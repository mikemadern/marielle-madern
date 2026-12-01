// The strings step of the rename (step 5b): the texts that developers read in tests and in the checks of the build (titles of tests, messages of
// assertions, messages of checks and of scripts), replaced by a translation. Nothing else changes, and nothing a visitor reads: the texts of the site,
// the mails and the answers of the Worker are not touched.
//
//   node scripts/rename/strings.mjs list [--root <dir>] [--dutch] [--text <file>]    the targets, per file, with their index
//   node scripts/rename/strings.mjs apply <translations.txt> [--root <dir>]          replaces the targets that are in the file
//   node scripts/rename/strings.mjs remaining [--root <dir>]                         the targets that still look Dutch
//   node scripts/rename/strings.mjs check [--root <dir>] [--base <git ref>]          the code with the targets masked is equal to the base
//
// A target is the whole argument (an expression: a string, a template or a sum of strings) of a call that writes a text for a developer:
//   - the title of test(), describe(), it() and suite();
//   - the message of an assertion (assert.ok(value, message), assert.equal(a, b, message), and so on);
//   - the arguments of fout(), error(), fail(), errors.push(), problems.push(), console.log/error/warn and new Error() in the scripts.
// The text format is the one of comments.mjs: '## <file>', then '[<index>] <the whole argument as it stands in the file>' (continuation lines
// for an argument of several lines). A template keeps its ${...} parts exactly (the check compares them).
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { fromText, toText } from './comments.mjs'

const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1]
}
const root = flag('--root') ?? process.cwd()

// the files: tests of the Worker and the app, and the scripts of the build; not the tools of the rename and their tests
export const targetFiles = (cwd = root) =>
  execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' })
    .split('\n')
    .filter(
      (f) =>
        /\.(mjs|ts)$/.test(f) &&
        (/^worker\/.*\.test\.mjs$/.test(f) ||
          /^tests\/(?!rename-tools)/.test(f) ||
          /^scripts\/(?!rename\/)/.test(f)),
    )

const TITLE_CALLS = new Set(['test', 'describe', 'it', 'suite'])
// assert.<method>: the index of the message argument
const ASSERT_MESSAGE = {
  ok: 1,
  equal: 2,
  notEqual: 2,
  strictEqual: 2,
  notStrictEqual: 2,
  deepEqual: 2,
  deepStrictEqual: 2,
  notDeepEqual: 2,
  notDeepStrictEqual: 2,
  match: 2,
  doesNotMatch: 2,
  throws: 2,
  rejects: 2,
  fail: 0,
}
const SCRIPT_CALLS = new Set(['fout', 'error', 'fail', 'problem'])
const SCRIPT_METHODS = new Set(['push']) // errors.push(...), problems.push(...)
const SCRIPT_OBJECTS = new Set(['errors', 'problems', 'fouten', 'problemen', 'meldingen'])
const CONSOLE = new Set(['log', 'error', 'warn', 'info'])

// is the expression a text: a string, a template, or a sum with one of those
const isText = (n) =>
  ts.isStringLiteral(n) ||
  ts.isNoSubstitutionTemplateLiteral(n) ||
  ts.isTemplateExpression(n) ||
  (ts.isBinaryExpression(n) &&
    n.operatorToken.kind === ts.SyntaxKind.PlusToken &&
    (isText(n.left) || isText(n.right)))

export function targetsOf(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const isTest = /\.test\.mjs$/.test(file) || file.startsWith('tests/')
  const found = []
  const add = (n) => {
    if (n && isText(n)) found.push({ start: n.getStart(sf), end: n.getEnd(), node: n })
  }
  const visit = (n) => {
    if (ts.isCallExpression(n)) {
      const callee = n.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
          ? `${callee.expression.text}.${callee.name.text}`
          : ts.isPropertyAccessExpression(callee) &&
              ts.isPropertyAccessExpression(callee.expression)
            ? `${callee.expression.expression.getText(sf)}.${callee.expression.name.text}.${callee.name.text}`
            : ''
      const base = name.split('.')[0]
      const method = name.split('.').at(-1)
      if (
        isTest &&
        (TITLE_CALLS.has(name) || (TITLE_CALLS.has(base) && /^(skip|only|todo)$/.test(method)))
      )
        add(n.arguments[0])
      else if (isTest && base === 'assert') {
        const index = method === 'assert' ? 1 : ASSERT_MESSAGE[method]
        if (index !== undefined && n.arguments.length > index) add(n.arguments[index])
      } else if (!isTest) {
        if (SCRIPT_CALLS.has(name)) n.arguments.forEach(add)
        else if (base === 'console' && CONSOLE.has(method)) n.arguments.forEach(add)
        else if (SCRIPT_OBJECTS.has(base) && SCRIPT_METHODS.has(method)) n.arguments.forEach(add)
      }
    }
    if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'Error') {
      if (n.arguments?.length) add(n.arguments[0])
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  // an argument inside another target (a template inside a template) is part of that target
  found.sort((a, b) => a.start - b.start)
  const outer = []
  for (const t of found) if (!outer.length || t.start >= outer.at(-1).end) outer.push(t)
  return outer
}

// the ${...} parts of a target, in order (the translation must keep them)
const parts = (node) => {
  const out = []
  const walk = (n) => {
    // a text inside the expression (a fallback word in ${a ? b : 'text'}) is a text for the developer too: it is masked
    if (ts.isTemplateSpan(n)) out.push(n.expression.getText().replace(/'[^']*'|"[^"]*"/g, '§'))
    ts.forEachChild(n, walk)
  }
  walk(node)
  return out
}

const maskedAndParts = (file, text) => {
  const targets = targetsOf(file, text)
  let out = ''
  let at = 0
  for (const t of targets) {
    out += `${text.slice(at, t.start)}§`
    at = t.end
  }
  out += text.slice(at)
  return { masked: out, parts: targets.map((t) => parts(t.node)), count: targets.length }
}

export function sameCode(file, before, after) {
  const a = maskedAndParts(file, before)
  const b = maskedAndParts(file, after)
  if (a.count !== b.count || a.masked !== b.masked) return false
  return a.parts.every(
    (p, i) => p.length === b.parts[i].length && p.every((x, j) => x === b.parts[i][j]),
  )
}

export function applyTo(file, text, translations) {
  const targets = targetsOf(file, text)
  const edits = targets
    .map((t, i) => [t, translations[String(i)]])
    .filter(([, translation]) => translation !== undefined)
    .map(([t, translation]) => ({ start: t.start, end: t.end, text: translation }))
  let out = text
  for (const e of edits.sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return { out, count: edits.length }
}

// Common Dutch function words and verbs. A text of a target is Dutch if it has at least ONE of them (a short sentence like 'de grens ligt op 30
// dagen' has only one). Words that are also English (in, of, is, op, an, me, no, die, dan, over, we) are not in the list.
export const DUTCH_WORDS = [
  'de',
  'het',
  'een',
  'en',
  'van',
  'voor',
  'niet',
  'met',
  'dat',
  'wordt',
  'worden',
  'zijn',
  'als',
  'ook',
  'bij',
  'naar',
  'om',
  'er',
  'geen',
  'maar',
  'alleen',
  'nog',
  'deze',
  'wat',
  'moet',
  'kan',
  'elke',
  'zodat',
  'door',
  'zonder',
  'staat',
  'staan',
  'komt',
  'hier',
  'nu',
  'dit',
  'uit',
  'aan',
  'tot',
  'wel',
  'want',
  'dus',
  'onder',
  'tussen',
  'eerst',
  'daarna',
  'zelf',
  'ligt',
  'liggen',
  'geeft',
  'geven',
  'blijft',
  'blijven',
  'gebruik',
  'mag',
  'mogen',
  'hoort',
  'horen',
  'heeft',
  'hebben',
  'wordt',
  'gaat',
  'gaan',
  'lukt',
  'mislukt',
  'mislukken',
  'meteen',
  'tijdelijk',
  'voorgoed',
  'gewone',
  'gewist',
  'afgekeurd',
  'jonger',
  'ouder',
  'leesbaar',
  'lang',
  'komma',
  'punt',
  'haakjes',
  'dagen',
  'dag',
  'maand',
  'limiet',
  'daglimiet',
  'maandlimiet',
  'aanhef',
  'naam',
  'namen',
  'adres',
  'bericht',
  'bijlage',
  'ander',
  'andere',
  'zonder',
  'nooit',
  'altijd',
  'soms',
  'weer',
  'meer',
  'minder',
  'veel',
  'omdat',
  'zodra',
  'tijdens',
  'nadat',
  'voordat',
  'waar',
  'welke',
  'iedere',
  'eigen',
  'vaste',
  'lege',
  'pagina',
  'formulier',
  'keuze',
  'orde',
  'fout',
  'fouten',
  'regel',
  'regels',
  'bestanden',
  'bestand',
  'verwacht',
  'ontbreekt',
  'dubbele',
  'geldig',
  'geldige',
  'nodig',
  'hoogstens',
  'breed',
  'getal',
  'positief',
  'geheel',
  'anders',
  'omgeving',
  'herkomst',
  'verkeerd',
  'verlopen',
  'onbekende',
  'opnieuw',
  'vraagt',
  'nummers',
  'kanalen',
  'gebruik',
  "pagina's",
  'uitvoer',
  'ontbreekt',
  'resten',
]
const DUTCH_RE = new RegExp(`(?<![\\w'-])(${DUTCH_WORDS.join('|')})(?![\\w'-])`, 'i')
// Visible Dutch texts that a message may quote without quotation marks (titles of pages, the greeting of the mails)
const VISIBLE = /Over de muziek|Dag <?\w*>?,|Dag,|Liefs,/g
export const looksDutchStrict = (text) =>
  DUTCH_RE.test(text.replace(VISIBLE, ' ').replace(/['\u2018][^'\u2019]*['\u2019]|"[^"]*"/g, ' '))

// the text of a target without quotes, for the check for Dutch
const readable = (raw) =>
  raw
    .replace(/\$\{[^}]*\}/g, ' ')
    .replace(/^[`'"]|[`'"]$/g, '')
    .replace(/['"`]\s*\+\s*['"`]/g, '')

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = args[0]
  const read = (f) => readFileSync(join(root, f), 'utf8')
  if (command === 'list' || command === 'remaining') {
    const entries = []
    for (const file of targetFiles()) {
      const source = read(file)
      const list = targetsOf(file, source)
        .map((t, i) => [i, source.slice(t.start, t.end)])
        .filter(([, raw]) =>
          command === 'remaining' || args.includes('--dutch')
            ? looksDutchStrict(readable(raw))
            : true,
        )
      if (list.length) entries.push([file, list])
    }
    const n = entries.reduce((s, [, l]) => s + l.length, 0)
    const out = flag('--text')
    if (out) writeFileSync(out, `${toText(entries)}\n`)
    else if (command === 'remaining')
      for (const [f, l] of entries)
        for (const [i, r] of l) console.log(`${f} [${i}] ${r.split('\n')[0].slice(0, 110)}`)
    console.log(`${n} texts in ${entries.length} files`)
  } else if (command === 'apply') {
    const translations = fromText(readFileSync(args[1], 'utf8'))
    let changed = 0
    for (const [file, map] of Object.entries(translations)) {
      const before = read(file)
      const { out, count } = applyTo(file, before, map)
      if (!sameCode(file, before, out))
        throw new Error(`${file}: the code changed, not only the texts`)
      if (out !== before) writeFileSync(join(root, file), out)
      changed += count
    }
    console.log(`${changed} texts replaced`)
  } else if (command === 'check') {
    const base = flag('--base') ?? 'HEAD'
    let bad = 0
    for (const file of targetFiles()) {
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
    console.log(bad ? `${bad} files differ` : 'the code without the texts is equal to the base')
    process.exit(bad ? 1 : 0)
  } else {
    console.error('Usage: node scripts/rename/strings.mjs list|apply|remaining|check ...')
    process.exit(2)
  }
}
