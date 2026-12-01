// Compares two generated sites after normalisation (see normalise.mjs). Exit code 0 when they are equal, 1 when not.
// Usage: node scripts/rename/compare.mjs <old dir> <new dir> [--map scripts/rename/plan/rename-plan.json] [--layers class,cssVar,...] [--layers-js identifier,...] [--ignore path,path]
// --layers-js sets extra layers for .js files, which are translated outside the strings only (the --layers are translated everywhere).
// --css-map takes plan/applied-css-map.json (apply-css.mjs): the class, custom property and keyframe names of a CSS step, translated only where they are names.
// --id-map takes plan/applied-id-map.json (apply-ids.mjs): the ids of the id step, translated in the old output only where they are ids.
// --content-map takes plan/applied-content-map.json (apply-content.mjs): the keys, collections and colour values of the content step, in the payload of the
// pages, in the SQL of the collections (compared as rows by column name), and in JavaScript (property names, strings of the queries).
// --worker-map (step 4): the names of the interface of the Worker (worker-names.mjs): the names of the form controls and the paths in the HTML, the keys of
// useAsyncData in the payload (compared as data), and in the JavaScript chunks that have no equal partner: the chunk that is the same token for token, except
// for the pairs of names of the table, is the same chunk.
// --loose-js also replaces the one- and two-letter names that a minifier gives, in the code outside the strings.
// --map also takes plan/applied-map.json (written by apply.mjs: exactly the names that a step renamed); --ignore leaves out files by their path.
// With --map, the names of the old site are first translated with the plan (the layers that show up in the output:
// class, cssVar, contentKey, contentValue, apiPath, storageKey, file, requestField, turnstileAction, runtimeConfig),
// longest name first and only on whole-name boundaries, so a pure rename compares equal and anything else stays visible.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import ts from 'typescript'
import { readBuild, buildKey, normaliseByType } from './normalise.mjs'
import {
  DATA_KEYS,
  DATA_KEY_STARTS,
  ERROR_CODES,
  FIELD_STRINGS,
  IDENTIFIERS,
  KINDS,
  ACTIONS,
  PATHS,
  STORAGE_KEYS,
  VALUE_STRINGS,
} from './worker-names.mjs'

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
  // in JavaScript a hyphen is a minus (`t.volgorde-e.volgorde`), not a part of a name
  const chars = skipStrings ? '[\\w$]' : NAME_CHARS
  const re = new RegExp(`(?<!${chars})(?:${names.map(escape).join('|')})(?!${chars})`, 'g')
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

// Calls a function for every string literal of a JavaScript text (and, with `piece`, for every fixed piece of a template literal:
// `head` is the text up to the first ${, `middle` between two, `tail` after the last). JavaScript is read with the TypeScript
// scanner, so strings, template literals and regular expressions are told apart.
export function mapLiterals(text, { literal, piece = null }) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
  const K = ts.SyntaxKind
  const afterValue = new Set([
    K.Identifier,
    K.NumericLiteral,
    K.StringLiteral,
    K.CloseParenToken,
    K.CloseBracketToken,
    K.CloseBraceToken,
    K.PlusPlusToken,
    K.MinusMinusToken,
    K.ThisKeyword,
    K.NoSubstitutionTemplateLiteral,
    K.TemplateTail,
    K.TrueKeyword,
    K.FalseKeyword,
    K.NullKeyword,
  ])
  const braces = [] // for each open template: the depth of braces inside its ${ }
  let out = ''
  let last = 0
  let previous = null
  for (let token = scanner.scan(); token !== K.EndOfFileToken; token = scanner.scan()) {
    if ((token === K.SlashToken || token === K.SlashEqualsToken) && !afterValue.has(previous))
      token = scanner.reScanSlashToken()
    if (token === K.OpenBraceToken && braces.length) braces[braces.length - 1]++
    if (token === K.CloseBraceToken && braces.length) {
      if (braces[braces.length - 1] === 0) {
        braces.pop()
        token = scanner.reScanTemplateToken(false)
        if (token === K.TemplateMiddle) braces.push(0)
      } else braces[braces.length - 1]--
    }
    if (token === K.TemplateHead) braces.push(0)
    const start = scanner.getTokenStart()
    const end = scanner.getTokenEnd()
    if (token === K.StringLiteral || token === K.NoSubstitutionTemplateLiteral) {
      out += text.slice(last, start) + literal(text.slice(start, end))
      last = end
    } else if (
      piece &&
      (token === K.TemplateHead || token === K.TemplateMiddle || token === K.TemplateTail)
    ) {
      // the first and the last character are the delimiters (` or } at the start, ${ or ` at the end)
      const startLen = 1
      const endLen = token === K.TemplateTail ? 1 : 2
      const inner = text.slice(start + startLen, end - endLen)
      out +=
        text.slice(last, start + startLen) +
        piece(
          inner,
          token === K.TemplateHead ? 'head' : token === K.TemplateTail ? 'tail' : 'middle',
        )
      last = end - endLen
    }
    previous = token
  }
  return out + text.slice(last)
}

// Translates the CSS names of a step (classes, custom properties, keyframes) in the old output, only where they are names:
// the class attributes and <style> of HTML, the selectors of CSS files, and strings of JavaScript that are lists of class names or
// selectors. Visible texts that contain the same words are not touched.
export function makeCssTranslators(map) {
  const cls = new Map(map.class.map((e) => [e.old, e.new]))
  const vars = new Map(map.cssVar.map((e) => [e.old, e.new]))
  const frames = new Map((map.keyframes ?? []).map((e) => [e.old, e.new]))
  // a string of class names may mix old names, new names (made by the pass for compound names) and names that stay
  const known = new Set([...(map.known ?? []), ...map.class.map((e) => e.new)])
  const values = new Map((map.values ?? []).map((e) => [e.old, e.new]))
  const classTokens = (text) => text.replace(/[^\s]+/g, (t) => cls.get(t) ?? t)
  const varNames = (text) =>
    text.replace(/(?<![\w-])--([a-zA-Z][\w-]*)(?![\w-])/g, (m, n) =>
      vars.has(n) ? `--${vars.get(n)}` : m,
    )
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  const css = (text) => {
    const masked = text
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blank)
      .replace(/url\([^)]*\)/g, blank)
    const edits = []
    for (const m of masked.matchAll(/([^{};]+)\{/g)) {
      const prelude = m[1]
      if (/^\s*@/.test(prelude)) {
        const kf = prelude.match(/^\s*@(?:-\w+-)?keyframes\s+([\w-]+?)(-HASH)?\s*$/)
        if (kf && frames.has(kf[1])) {
          const start = m.index + prelude.indexOf(kf[1], prelude.indexOf('keyframes'))
          edits.push([start, start + kf[1].length, frames.get(kf[1])])
        }
        continue
      }
      for (const c of prelude.matchAll(/(?<!\d)\.([a-zA-Z_][\w-]*)/g))
        if (cls.has(c[1]))
          edits.push([m.index + c.index + 1, m.index + c.index + 1 + c[1].length, cls.get(c[1])])
    }
    for (const m of masked.matchAll(/(?<![\w-])animation(?:-name)?\s*:([^;}]*)/g))
      for (const t of m[1].matchAll(/[\w-]+/g)) {
        const bare = t[0].replace(/-HASH$/, '')
        if (frames.has(bare)) {
          const start = m.index + m[0].length - m[1].length + t.index
          edits.push([start, start + bare.length, frames.get(bare)])
        }
      }
    let out = text
    for (const [a, b, to] of edits.sort((x, y) => y[0] - x[0]))
      out = out.slice(0, a) + to + out.slice(b)
    return varNames(out)
  }
  const html = (text) =>
    text
      .replace(/(\sclass=)(?:"([^"]*)"|'([^']*)')/g, (m, pre, a, b) =>
        a !== undefined ? `${pre}"${classTokens(a)}"` : `${pre}'${classTokens(b)}'`,
      )
      .replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (m, a, body, z) => a + css(body) + z)
      .replace(/(\sstyle=")([^"]*)"/g, (m, a, v) => `${a}${varNames(v)}"`)
  // a class name that has __ or -- or a hyphen is not a word of a text: it is translated wherever it stands in JavaScript
  // (the strings of a large chunk are not always found right; the plain words are only translated in strings that are found)
  const compound = [...cls.keys()]
    .filter((c) => /__|--|-/.test(c))
    .sort((a, b) => b.length - a.length)
  const compoundRe = compound.length
    ? new RegExp(
        `(?<![\\w$.-])(?:${compound.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`,
        'g',
      )
    : null
  const js = (text) => {
    if (compoundRe) text = text.replace(compoundRe, (m) => cls.get(m))
    // the base of a class that is made with ${...}: `melding--${x}`
    text = text.replace(/(?<![\w$.-])([\w]+)(--|__)(?=\$\{)/g, (m, base, sep) =>
      cls.has(base) ? cls.get(base) + sep : m,
    )
    return jsStrings(text)
  }
  const translateLiteral = (lit) => {
    // lit is a string literal with its quotes (or a template piece without ${ })
    const quote = lit[0]
    const inner = lit.slice(1, -1)
    const tokens = inner.split(/\s+/).filter(Boolean)
    let out = inner
    // static markup inside a string: class="..."
    out = out.replace(/(\sclass=\\?["'])([^"'\\]*)/g, (m, pre, list) => pre + classTokens(list))
    if (values.has(inner)) return quote + values.get(inner) + quote
    if (
      tokens.length &&
      tokens.some((t) => cls.has(t)) &&
      tokens.every((t) => cls.has(t) || known.has(t))
    )
      out = classTokens(inner)
    else if (inner.length <= 120 && !/[&;{}|=]/.test(inner) && /\.[a-zA-Z_][\w-]*/.test(inner))
      out = inner.replace(/(?<!\d)\.([a-zA-Z_][\w-]*)/g, (m, n) =>
        cls.has(n) ? `.${cls.get(n)}` : m,
      )
    return quote + varNames(out) + quote
  }
  // JavaScript is read with the TypeScript scanner, so strings, template literals and regular expressions are told apart
  const jsStrings = (text) => mapLiterals(text, { literal: translateLiteral })
  return { html, css, js }
}

// ---- the content step: the payload of the pages, the SQL of the collections, the paths ------------------------------------------
// Unflattens the payload of Nuxt (the format of devalue: an array of values that point at each other by index) to plain data
function unflatten(parsed) {
  const memo = new Map()
  const hydrate = (i) => {
    if (i === -1) return undefined
    if (i === -2) return null
    if (i === -3) return Number.NaN
    if (memo.has(i)) return memo.get(i)
    const v = parsed[i]
    if (v === null || typeof v !== 'object') return v
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string') {
        if (
          [
            'ShallowReactive',
            'Reactive',
            'Ref',
            'ShallowRef',
            'EmptyRef',
            'EmptyShallowRef',
          ].includes(v[0])
        ) {
          const r = hydrate(v[1])
          memo.set(i, r)
          return r
        }
        if (v[0] === 'Date') return { $date: v[1] }
        return { $tag: v[0], args: v.slice(1).map(hydrate) }
      }
      const arr = []
      memo.set(i, arr)
      for (const x of v) arr.push(hydrate(x))
      return arr
    }
    const o = {}
    memo.set(i, o)
    for (const [k, x] of Object.entries(v)) o[k] = hydrate(x)
    return o
  }
  return hydrate(0)
}

// Stable text of data: sorted keys, no hashes (they follow the content and the schema), build id and times
function canonical(value) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => !['__hash__', 'prerenderedAt', 'buildId'].includes(k))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => [k, walk(x)]),
      )
    return v
  }
  return JSON.stringify(walk(value), null, 1)
}

const NUXT_DATA = /(<script[^>]*id="__NUXT_DATA__"[^>]*>)([\s\S]*?)(<\/script>)/
const parseSqlValues = (text) => {
  const values = []
  let i = 0
  while (i < text.length) {
    while (text[i] === ' ' || text[i] === ',') i++
    if (text[i] === "'") {
      let s = ''
      i++
      while (i < text.length) {
        if (text[i] === "'" && text[i + 1] === "'") ((s += "'"), (i += 2))
        else if (text[i] === "'") break
        else s += text[i++]
      }
      i++
      values.push(s)
    } else {
      let j = i
      while (j < text.length && text[j] !== ',') j++
      const raw = text.slice(i, j).trim()
      values.push(
        raw === 'null' ? null : raw === 'true' ? true : raw === 'false' ? false : Number(raw),
      )
      i = j
    }
  }
  return values
}

// The old output with the names of the content step: the keys and collections in the payload, the tables and columns in the SQL, the
// values of the colour keys, and in JavaScript the property names and the strings of the queries
export function makeContentTranslators(map) {
  const keys = new Map(map.keys.map((e) => [e.old, e.new]))
  const collections = new Map(map.collections.map((e) => [e.old, e.new]))
  const values = new Map(map.values.map((e) => [e.old, e.new]))
  const valueKeys = new Set(map.valueKeys)
  const pathOf = (rel) =>
    rel.replace(
      /^__nuxt_content\/([^/]+)\//,
      (m, c) => `__nuxt_content/${collections.get(c) ?? c}/`,
    )
  const collectionPrefix = (str) =>
    str.replace(
      /^((?:paginas|nummers|uitgaven)\/)+/,
      (m) =>
        m
          .split('/')
          .filter(Boolean)
          .map((c) => collections.get(c) ?? c)
          .join('/') + '/',
    )
  const data = (v, key = null) => {
    if (Array.isArray(v)) return v.map((x) => data(x, key))
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [keys.get(k) ?? k, data(x, k)]))
    if (typeof v === 'string') {
      if (valueKeys.has(key) && values.has(v)) return values.get(v)
      return collectionPrefix(v)
    }
    return v
  }
  // the normalisation has turned the times into the bare word TIMESTAMP
  const unflat = (text) =>
    unflatten(JSON.parse(text.replace(/(?<![\w"])TIMESTAMP(?![\w"])/g, '"TIMESTAMP"')))
  const json = (text) => canonical(data(unflat(text)))
  const html = (text) =>
    text.replace(NUXT_DATA, (m, a, body, z) => a + canonical(data(unflat(body))) + z)
  // the SQL: a dump is base64 of gzip of a list of statements; the rows are compared as data, by column name
  const decode = (text) => JSON.parse(gunzipSync(Buffer.from(text.trim(), 'base64')).toString())
  const tables = (statements, translate) => {
    const columns = new Map()
    const rows = {}
    for (const st of statements) {
      const create = st.match(/^CREATE TABLE IF NOT EXISTS (\w+) \((.*)\); -- structure$/s)
      if (create) {
        columns.set(
          create[1],
          [...create[2].matchAll(/(?:^|, )(?:"([^"]+)"|(id)) /g)].map((m) => m[1] ?? m[2]),
        )
        continue
      }
      const insert = st.match(/^INSERT INTO (\w+) VALUES \((.*)\);( -- meta)?$/s)
      if (!insert || insert[3] || insert[1] === '_content_info') continue
      const cols = columns.get(insert[1])
      const row = Object.fromEntries(parseSqlValues(insert[2]).map((v, i) => [cols[i], v]))
      const table = translate
        ? insert[1].replace(/^_content_(\w+)$/, (m, c) => `_content_${collections.get(c) ?? c}`)
        : insert[1]
      ;(rows[table] ??= []).push(translate ? data(row) : row)
    }
    return canonical(rows)
  }
  const sql = (text) => tables(decode(text), true)
  const canonSql = (text) => tables(decode(text), false)
  // JavaScript: the property names of the keys (outside strings) and the strings of the queries and the values
  const pairs = { identifier: map.keys.map((e) => ({ old: e.old, new: e.new })) }
  const names = makeTranslator(pairs, ['identifier'], { skipStrings: true })
  // a string that is exactly a key (in the lists of props that a compiled template makes, or in a query), also in kebab-case
  // ('accent-kleur' is the attribute of accentKleur); 'bladmuziek' is also a Turnstile action and a path: left alone
  const AMBIGUOUS = new Set(['bladmuziek'])
  const exactStrings = new Map([...collections, ...values])
  for (const [old, to] of keys) {
    if (AMBIGUOUS.has(old)) continue
    exactStrings.set(old, to)
    if (/[A-Z]/.test(old)) exactStrings.set(kebabOf(old), kebabOf(to))
  }
  const js = (text) =>
    mapLiterals(names(text), {
      literal: (lit) => {
        const inner = lit.slice(1, -1)
        return exactStrings.has(inner) ? lit[0] + exactStrings.get(inner) + lit[0] : lit
      },
    })
  return {
    pathOf,
    json,
    html,
    sql,
    canonSql,
    canonJson: (t) => canonical(unflat(t)),
    canonHtml: (t) => t.replace(NUXT_DATA, (m, a, body, z) => a + canonical(unflat(body)) + z),
    js,
  }
}

// The names of the interface of the Worker (step 4): in the HTML the names of the form controls, their values and the paths of the forms; in the payload
// the keys of useAsyncData (the payload is compared as data); in JavaScript the pairs of names of the table (see allowedPairs).
export function makeWorkerTranslators() {
  const dataKey = (k) => {
    if (k in DATA_KEYS) return DATA_KEYS[k]
    for (const [from, to] of Object.entries(DATA_KEY_STARTS))
      if (k.startsWith(from)) return to + k.slice(from.length)
    return k
  }
  const data = (v) => {
    if (Array.isArray(v)) return v.map(data)
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [dataKey(k), data(x)]))
    return v
  }
  const unflat = (text) =>
    unflatten(JSON.parse(text.replace(/(?<![\w"])TIMESTAMP(?![\w"])/g, '"TIMESTAMP"')))
  const attributes = (text) =>
    text
      .replace(/(\sname=")(\w+)"/g, (m, pre, v) => `${pre}${FIELD_STRINGS[v] ?? v}"`)
      .replace(
        /(\sname="subject"[^>]*\svalue=")(vraag|boeking)"/g,
        (m, pre, v) => `${pre}${VALUE_STRINGS[v]}"`,
      )
      .replace(/(\saction=")([^"]*)"/g, (m, pre, v) => `${pre}${PATHS[v] ?? v}"`)
  const ID = (t) => t
  return {
    pathOf: ID,
    json: (text) => canonical(data(unflat(text))),
    canonJson: (t) => canonical(unflat(t)),
    html: (text) =>
      attributes(text).replace(NUXT_DATA, (m, a, body, z) => a + canonical(data(unflat(body))) + z),
    canonHtml: (t) => t.replace(NUXT_DATA, (m, a, body, z) => a + canonical(unflat(body)) + z),
    sql: ID,
    canonSql: ID,
    js: ID,
  }
}

// The pairs 'old > new' that a chunk of JavaScript may differ in, token for token, after step 4
export function allowedPairs() {
  const pairs = new Set()
  const add = (table) => {
    for (const [from, to] of Object.entries(table)) pairs.add(`${from} > ${to}`)
  }
  for (const table of [
    IDENTIFIERS,
    ERROR_CODES,
    FIELD_STRINGS,
    VALUE_STRINGS,
    DATA_KEYS,
    STORAGE_KEYS,
    KINDS,
    ACTIONS,
  ])
    add(table)
  for (const [from, to] of Object.entries(DATA_KEY_STARTS)) pairs.add(`${from}$ > ${to}$`)
  // a path: the token that is left of '/api/bladmuziek'
  pairs.add('bladmuziek > sheet-music')
  pairs.add('nieuwsbrief > newsletter')
  return pairs
}

// Translates the ids of the id step in the old output: the values of id, for, aria-* and href="#x" in HTML, #x in CSS, and in JavaScript
// the strings that are exactly an id or '#id' and the fixed ends of ids made with ${...} (`-kop`). Visible texts are not touched.
// The id 'bladmuziek' (also the name of a Turnstile action, a content flag and a path) is only translated as '#bladmuziek'.
export function makeIdTranslators(map) {
  const ids = new Map(map.ids.map((e) => [e.old, e.new]))
  const ends = new Map((map.suffixes ?? []).map((e) => [e.old, e.new]))
  const AMBIGUOUS = new Set(['bladmuziek'])
  const tokens = (text) => text.replace(/[^\s]+/g, (t) => ids.get(t) ?? t)
  const hashes = (text) => text.replace(/#([\w-]+)/g, (m, n) => (ids.has(n) ? `#${ids.get(n)}` : m))
  const html = (text) =>
    text
      .replace(
        /(\s(?:id|for|aria-(?:labelledby|describedby|controls|owns))=)(?:"([^"]*)"|'([^']*)')/g,
        (m, pre, a, b) => (a !== undefined ? `${pre}"${tokens(a)}"` : `${pre}'${tokens(b)}'`),
      )
      .replace(/(\shref=")(#[^"]*)"/g, (m, pre, v) => `${pre}${hashes(v)}"`)
  const css = (text) => hashes(text)
  const translateEnds = (text) => {
    let out = text
    for (const [from, to] of ends)
      if (out === from || out.startsWith(`${from} `)) out = to + out.slice(from.length)
    // whole ids in a piece (`bladmuziek-email-fout `): all of them when the piece is only ids, otherwise (a text) only compound ones
    const words = out.split(/\s+/).filter(Boolean)
    const onlyIds = words.length > 0 && words.every((t) => ids.has(t))
    return out.replace(
      /(^|\s)([\w-]+)(?=\s|$)/g,
      (m, sp, t) =>
        sp + (ids.has(t) && !AMBIGUOUS.has(t) && (onlyIds || t.includes('-')) ? ids.get(t) : t),
    )
  }
  const js = (text) =>
    mapLiterals(text, {
      literal: (lit) => {
        const quote = lit[0]
        const inner = lit.slice(1, -1)
        if (/^#[\w-]+$/.test(inner) && ids.has(inner.slice(1)))
          return `${quote}#${ids.get(inner.slice(1))}${quote}`
        if (ids.has(inner) && !AMBIGUOUS.has(inner)) return quote + ids.get(inner) + quote
        return quote + (/\$\{/.test(inner) ? inner : translateEnds(inner)) + quote
      },
      // the fixed pieces of an id made with ${...}: `-kop` after a ${...}, whole ids inside a piece
      piece: (inner, where) => {
        if (where !== 'head') return translateEnds(inner)
        // the last word of the first piece touches the ${...}: it is only the start of an id
        const cut = inner.search(/\S*$/)
        return translateEnds(inner.slice(0, cut)) + inner.slice(cut)
      },
    })
  return { html, css, js }
}

export function compareBuilds(
  oldDir,
  newDir,
  {
    plan = null,
    layers,
    jsLayers,
    loose = false,
    ignore = [],
    cssMap = null,
    idMap = null,
    contentMap = null,
    workerMap = false,
  } = {},
) {
  const translate = plan ? makeTranslator(plan, layers) : (t) => t
  const inJs = plan
    ? makeTranslator(plan, jsLayers ?? [], { skipStrings: true, exact: true })
    : (t) => t
  const translateJs = (t) => inJs(translate(t))
  const finishJs = loose ? looseCode : (t) => t
  const css = cssMap ? makeCssTranslators(cssMap) : null
  const idT = idMap ? makeIdTranslators(idMap) : null
  const contentT = contentMap
    ? makeContentTranslators(contentMap)
    : workerMap
      ? makeWorkerTranslators()
      : null
  const allowed = workerMap ? allowedPairs() : null
  const toMap = (dir, tr, trJs, isOld) =>
    new Map(
      readBuild(dir).map((f) => {
        const isJs = f.path.endsWith('.js')
        const kind = f.path.endsWith('.html')
          ? 'html'
          : f.path.endsWith('.css')
            ? 'css'
            : isJs
              ? 'js'
              : null
        const pre = (t) =>
          f.text === null || !kind ? t : [css, idT].reduce((x, tr) => (tr ? tr[kind](x) : x), t)
        // the content step: the payload, the SQL and the JavaScript of the old side are translated, both sides are made canonical
        const isPayload = f.path.endsWith('_payload.json')
        const isSql = f.path.endsWith('sql_dump.txt')
        let translated =
          f.text === null ? null : isJs ? finishJs(trJs(pre(f.text))) : tr(pre(f.text))
        if (contentT && translated !== null) {
          if (isPayload)
            translated = isOld ? contentT.json(translated) : contentT.canonJson(translated)
          else if (isSql)
            translated = isOld ? contentT.sql(translated) : contentT.canonSql(translated)
          else if (kind === 'html')
            translated = isOld ? contentT.html(translated) : contentT.canonHtml(translated)
          else if (isJs && isOld) translated = finishJs(contentT.js(translated))
        }
        const path = contentT && isOld ? contentT.pathOf(f.path) : f.path
        // the order of a group of selectors is the minifier's: sorted again after the names changed
        const text = translated === null ? null : normaliseByType(f.path, translated)
        return [buildKey({ ...f, text: text ?? '', path }), { ...f, path, text }]
      }),
    )
  const same = (t) => t
  const before = toMap(oldDir, translate, translateJs, true)
  const after = toMap(newDir, same, same, false)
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
  const rest = report.onlyNew.map((k) => ({ ...after.get(k), mapKey: k }))
  const accepted = new Map()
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
      // step 4: a chunk that differs only in pairs of names of the table, and is the partner of no other chunk, is the same chunk
      if (
        allowed &&
        pairs.size &&
        [...pairs].every((p) => allowed.has(p)) &&
        ![...accepted.values()].includes(best.mapKey)
      )
        accepted.set(k, best.mapKey)
      return `${k.slice(0, 20)}: ${[...pairs].join(', ')}`
    })
    .filter(Boolean)
  if (accepted.size) {
    report.onlyOld = report.onlyOld.filter((k) => !accepted.has(k))
    report.onlyNew = report.onlyNew.filter((k) => ![...accepted.values()].includes(k))
    report.equal += accepted.size
    report.equalAfterNames = accepted.size
    report.chunkDifferences = report.chunkDifferences.filter(
      (line) => ![...accepted.keys()].some((k) => line.startsWith(k.slice(0, 20))),
    )
  }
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
  const cssMapFile = flag('--css-map')
  const idMapFile = flag('--id-map')
  const contentMapFile = flag('--content-map')
  const workerMap = args.includes('--worker-map')
    ? (args.splice(args.indexOf('--worker-map'), 1), true)
    : false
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
    cssMap: cssMapFile ? JSON.parse(readFileSync(cssMapFile, 'utf8')) : null,
    idMap: idMapFile ? JSON.parse(readFileSync(idMapFile, 'utf8')) : null,
    contentMap: contentMapFile ? JSON.parse(readFileSync(contentMapFile, 'utf8')) : null,
    workerMap,
  })
  console.log(
    `equal: ${report.equal}${report.equalAfterNames ? ` (${report.equalAfterNames} chunks after the names of the table)` : ''}, different: ${report.different.length}, only in old: ${report.onlyOld.length}, only in new: ${report.onlyNew.length}`,
  )
  for (const d of report.different.slice(0, 20)) console.log(`  different ${d.key}: ${d.snippet}`)
  for (const d of report.chunkDifferences.slice(0, 20)) console.log(`  chunk ${d}`)
  for (const k of report.onlyOld.slice(0, 20)) console.log(`  only in old: ${k}`)
  for (const k of report.onlyNew.slice(0, 20)) console.log(`  only in new: ${k}`)
  process.exit(report.different.length || report.onlyOld.length || report.onlyNew.length ? 1 : 0)
}
