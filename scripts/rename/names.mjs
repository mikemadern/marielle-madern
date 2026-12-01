// Name handling for the rename (Dutch to English): splitting a name into words, translating the words with the approved
// glossary and joining them again in the same style (camelCase, PascalCase, kebab-case, snake_case, SCREAMING_SNAKE,
// BEM with __ and --). Pure functions without file access, so they can be tested (tests/rename-tools.test.mjs).

// Splits one name into words and remembers the style. `block__element--modifier` keeps its separators.
export function splitName(name) {
  const bem = name.split(/(__|--)/)
  const parts = []
  for (let i = 0; i < bem.length; i++) {
    const piece = bem[i]
    if (piece === '__' || piece === '--') {
      parts.push({ sep: piece })
      continue
    }
    if (piece === '') continue
    parts.push({ words: wordsOf(piece), style: styleOf(piece) })
  }
  return parts
}

function styleOf(piece) {
  if (/^[A-Z][A-Z0-9_]*$/.test(piece) && piece.includes('_')) return 'screaming'
  if (/^[A-Z0-9_]+$/.test(piece) && /[A-Z]/.test(piece)) return 'screaming'
  if (piece.includes('_')) return 'snake'
  if (piece.includes('-')) return 'kebab'
  if (/^[A-Z]/.test(piece) && /[a-z]/.test(piece)) return 'pascal'
  if (/[a-z][A-Z]/.test(piece)) return 'camel'
  return 'lower'
}

function wordsOf(piece) {
  const rough = piece.split(/[-_]+/).filter(Boolean)
  const words = []
  for (const r of rough) {
    // camelCase and PascalCase: split before an upper-case letter that follows a lower-case letter or digit,
    // and before the last capital of a row of capitals followed by a lower-case letter (HTMLParser to HTML Parser)
    const m = r.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+[0-9]*|[0-9]+|[A-Z]/g)
    for (const w of m ?? [r]) words.push(w)
  }
  return words
}

export function joinName(parts) {
  let out = ''
  for (const p of parts) {
    if (p.sep) {
      out += p.sep
      continue
    }
    const w = p.words.map((x) => x.toLowerCase())
    // an acronym (URL, HTML, UUID) that stays keeps its capitals in camelCase and PascalCase
    const keepCaps = (x, i) => (ACRONYM.test(p.words[i]) ? p.words[i] : x)
    switch (p.style) {
      case 'camel':
        out += w.map((x, i) => (i === 0 ? x : keepCaps(cap(x), i))).join('')
        break
      case 'pascal':
        out += w.map((x, i) => keepCaps(cap(x), i)).join('')
        break
      case 'kebab':
        out += w.join('-')
        break
      case 'snake':
        out += w.join('_')
        break
      case 'screaming':
        out += w.join('_').toUpperCase()
        break
      default:
        // all lower case without separators (a CSS class, a file name): keep the words glued unless the
        // original had more than one word (then the words were glued Dutch words, joined with a hyphen in CSS names)
        out += w.join(p.glue ?? '')
    }
  }
  return out
}

const ACRONYM = /^[A-Z][A-Z0-9]+$/
const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x)

// Looks up one lower-case word: the glossary first (exact word), then a compound split: a Dutch word glued from words that are
// in the glossary or in the list of known English words (nummernav = nummer + nav). Returns { words, known }.
export function translateWord(word, glossary) {
  const w = word.toLowerCase()
  const direct = glossary.words[w]
  if (direct !== undefined) return { words: direct.split(' '), known: true }
  if (glossary.keep.includes(w)) return { words: [w], known: true }
  const split = segment(w, glossary)
  if (split) return { words: split, known: true }
  return { words: [w], known: false }
}

// Greedy split into known words, longest first, with backtracking (short words: the shortest piece is 2 letters)
function segment(w, glossary) {
  if (w.length < 5) return null
  const memo = new Map()
  const known = (x) => glossary.words[x] !== undefined || glossary.keep.includes(x)
  const go = (i) => {
    if (i === w.length) return []
    if (memo.has(i)) return memo.get(i)
    let res = null
    for (let j = w.length; j > i + 1; j--) {
      const piece = w.slice(i, j)
      if (!known(piece)) continue
      const rest = go(j)
      if (rest) {
        res = [piece, ...rest]
        break
      }
    }
    memo.set(i, res)
    return res
  }
  const pieces = go(0)
  if (!pieces || pieces.length < 2) return null
  // A word is only a glued Dutch word when one of its pieces is a Dutch word of at least three letters (nummer + nav). Without
  // that evidence it is an English word that the glossary does not list, and splitting it would damage it: without is not
  // with + out, listen is not list + en (and), checkbox is not check + box, textarea is not text + area. It stays and is reported.
  if (!pieces.some((p) => p.length >= 3 && glossary.words[p] !== undefined)) return null
  return pieces.flatMap((p) =>
    glossary.words[p] !== undefined ? glossary.words[p].split(' ') : [p],
  )
}

// How a name that was one glued lower-case Dutch word and became several English words is written, per layer
const JOIN = {
  camel: ['identifier', 'contentKey', 'requestField', 'runtimeConfig'],
  snake: ['dbColumn', 'dbTable', 'dbIndex', 'errorCode'],
  kebab: [
    'class',
    'id',
    'file',
    'cssVar',
    'apiPath',
    'turnstileAction',
    'storageKey',
    'contentValue',
  ],
}
const joinStyleOf = (layer) =>
  Object.entries(JOIN).find(([, layers]) => layers.includes(layer))?.[0] ?? 'camel'

// Translates a whole name. `layer` selects the override table and the way glued words are joined; an override for the exact
// name wins over the word by word translation. Leading characters that are not letters or digits ($, _, .) are kept.
export function translateName(name, glossary, layer = 'any') {
  const ov = glossary.overrides?.[`${layer}:${name}`] ?? glossary.overrides?.[`any:${name}`]
  if (ov) return { name: ov, unknown: [] }
  const lead = name.match(/^[^A-Za-z0-9]*/)[0]
  const core = name.slice(lead.length)
  if (!core) return { name, unknown: [] }
  const parts = splitName(core)
  const unknown = []
  const style = joinStyleOf(layer)
  const out = parts.map((p) => {
    if (p.sep) return p
    const words = []
    for (const w of p.words) {
      const t = translateWord(w, glossary)
      if (!t.known) unknown.push(w.toLowerCase())
      // a word that stays is passed on as it was written (so an acronym keeps its capitals)
      if (t.words.length === 1 && t.words[0] === w.toLowerCase()) words.push(w)
      else words.push(...t.words)
    }
    // one glued Dutch word that became several words takes the style of its layer
    if (p.style === 'lower' && words.length > p.words.length) {
      if (style === 'camel') return { words, style: 'camel' }
      if (style === 'snake') return { words, style: 'snake' }
      return { words, style: 'kebab' }
    }
    return { words, style: p.style === 'lower' && words.length > 1 ? 'kebab' : p.style }
  })
  const joined = lead + joinName(out)
  // a name made only of words that stay is returned exactly as it was written
  const same = joined.toLowerCase().replace(/[-_]/g, '') === name.toLowerCase().replace(/[-_]/g, '')
  return { name: same && !/[-_]/.test(name + joined) ? name : joined, unknown }
}

// Checks the glossary against the approved table (approved.json): every approved term must translate to exactly the
// approved English, and every example name to exactly the approved name. Returns a list of problems (empty when fine).
export function checkApproved(glossary, approved) {
  const problems = []
  for (const { nl, en } of approved.terms) {
    const got = nl
      .split(' ')
      .flatMap((w) => translateWord(w, glossary).words)
      .join(' ')
    if (got !== en) problems.push(`term '${nl}': approved '${en}', glossary gives '${got}'`)
  }
  for (const { layer, name, expect } of approved.names) {
    const got = translateName(name, glossary, layer).name
    if (got !== expect)
      problems.push(`${layer} '${name}': approved '${expect}', glossary gives '${got}'`)
  }
  return problems
}
