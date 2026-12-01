// Translates a record of the old Worker (worker-golden.mjs --vocabulary old) into the names of the new Worker (step 4), so that it can
// be compared with a record of the new Worker. The names come from worker-names.mjs, the same tables that the codemod used; the mails
// are not translated at all: they have to be equal byte for byte.
//
//   node scripts/rename/map-worker.mjs <old record> [--against <new record>] [--out <file>]
//   node scripts/rename/map-worker.mjs --interactions <old recording> [--against <new recording>] [--out <file>]
// The second form translates a recording of interactions.mjs (the request bodies that the forms send, and the ids of the booking fields).
//
// With --against the translated record is compared with the new one: the exit code is 1 when anything differs, and the differences are
// listed. The only things that are different by design (and are translated here, in one place each) are written down in CHANGES below.
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import {
  ERROR_CODES,
  FIELD_STRINGS,
  IDENTIFIERS,
  KINDS,
  PATHS,
  SQL_VALUES,
  SQL_WORDS,
  STORAGE_KEYS,
  VALUE_STRINGS,
} from './worker-names.mjs'

// What is different by design, besides the names of the tables: one line per case
export const CHANGES = [
  'names of the fields of the request and of the answer (naam, bericht, ... and fout, veld, later, ...)',
  'the codes of the errors (te_vaak, ...)',
  'the table, its columns, its indexes and the values in it (kind, status)',
  'the attributes in Brevo: SOURCE and SUBSCRIBED_AT, with the values sheet-music:<track> and form',
  'the Idempotency-Key of a mail: -primary and -secondary',
  'the place of the pdf in the bucket: sheet-music/ first, bladmuziek/ as the second place when the first has nothing',
]

const STATUS = { wacht: 'pending', verzonden: 'sent', mislukt: 'failed', nvt: 'not_applicable' }
const SUBJECT_VALUES = { vraag: 'question', boeking: 'booking', formulier: 'form' }
const ANSWER_KEYS = { fout: 'error', veld: 'field', later: 'delayed' }

const renameKeys = (object, table) =>
  Object.fromEntries(Object.entries(object).map(([k, v]) => [table[k] ?? k, v]))

// the body of an answer of the Worker (a JSON text)
function answer(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return text
  }
  if (typeof data !== 'object' || data === null) return text
  const out = {}
  for (const [key, value] of Object.entries(data)) {
    const name = ANSWER_KEYS[key] ?? IDENTIFIERS[key] ?? key
    let next = value
    if (key === 'fout') next = ERROR_CODES[value] ?? value
    if (key === 'veld') next = FIELD_STRINGS[value] ?? value
    out[name] = next
  }
  return JSON.stringify(out)
}

// the text of a SQL statement
const SQL_WORD_RE = new RegExp(`(?<![\\w$'])(${Object.keys(SQL_WORDS).join('|')})(?![\\w'])`, 'g')
const SQL_VALUE_RE = new RegExp(`'(${Object.keys(SQL_VALUES).join('|')})'`, 'g')
const sql = (text) =>
  text
    .replace(SQL_VALUE_RE, (m, v) => `'${SQL_VALUES[v]}'`)
    .replace(SQL_WORD_RE, (m, w) => SQL_WORDS[w])

// the column named by the placeholder ?n of an INSERT
function insertColumns(text) {
  const m = text.match(/^INSERT INTO \w+ \(([^)]*)\)/)
  return m ? m[1].split(',').map((c) => c.trim()) : null
}

// the JSON text of the column extra: {"nieuwsbrief":true}
function extra(value) {
  try {
    const data = JSON.parse(value)
    if (data && typeof data === 'object' && !Array.isArray(data))
      return JSON.stringify(renameKeys(data, FIELD_STRINGS))
  } catch {
    /* not JSON */
  }
  return value
}

function bind(value, column) {
  if (typeof value !== 'string') return value
  if (column === 'soort') return KINDS[value] ?? value
  if (column === 'onderwerp') return SUBJECT_VALUES[value] ?? value
  if (column === 'extra') return extra(value)
  return STATUS[value] ?? value
}

function statement(entry) {
  const columns = insertColumns(entry.sql)
  const out = { ...entry, sql: sql(entry.sql) }
  if (entry.binds) out.binds = entry.binds.map((value, i) => bind(value, columns?.[i]))
  return out
}

function row(old) {
  const out = {}
  for (const [key, value] of Object.entries(old)) {
    out[SQL_WORDS[key] ?? key] =
      key === 'soort' || key === 'onderwerp' || key === 'extra' || /^status_/.test(key)
        ? bind(value, key)
        : value
  }
  return out
}

// a call to Resend, Brevo or Turnstile: the mails are not touched (byte for byte), the Idempotency-Key and the attributes of Brevo are
function call(entry) {
  const out = { ...entry, headers: { ...entry.headers } }
  const key = out.headers['idempotency-key']
  if (key)
    out.headers['idempotency-key'] = key
      .replace(/-hoofd$/, '-primary')
      .replace(/-tweede$/, '-secondary')
  if (entry.url === 'https://api.brevo.com/v3/contacts' && typeof entry.body === 'string') {
    const body = JSON.parse(entry.body)
    if (body.attributes) {
      const attributes = {}
      for (const [name, value] of Object.entries(body.attributes)) {
        if (name === 'BRON')
          attributes.SOURCE = value
            .replace(/^bladmuziek:/, 'sheet-music:')
            .replace(/^formulier$/, 'form')
        else if (name === 'AANGEMELD_OP') attributes.SUBSCRIBED_AT = value
        else attributes[name] = value
      }
      body.attributes = attributes
    }
    out.body = JSON.stringify(body)
  }
  return out
}

export function mapScenario(old) {
  const out = { ...old }
  // the maintenance run has no response
  if (old.response) out.response = { ...old.response, body: answer(old.response.body) }
  if (old.calls) out.calls = old.calls.map(call)
  if (old.sql) out.sql = old.sql.map(statement)
  if (old.rows) out.rows = old.rows.map(row)
  // the second place in the bucket is read when the first one has nothing: a request for a pdf that is not there reads both
  const missing =
    old.response?.status === 404 && JSON.parse(old.response.body).fout === 'geen_bestand'
  if (old.bucketKeys)
    out.bucketKeys = old.bucketKeys.flatMap((k) => {
      const next = k.replace(/^bladmuziek\//, 'sheet-music/')
      return missing && next !== k ? [next, k] : [next]
    })
  return out
}

// A recording of interactions.mjs: what the forms send to the Worker (the path, the names of the fields, the value of the subject) and the
// ids of the fields of a booking (contact-datumtijd); the texts for the visitor are not touched
export function mapInteractions(recording) {
  // the test types 'waarde <id>' into a field of a booking: the id has the new name of the field
  const fieldValue = (v) =>
    typeof v === 'string'
      ? v.replace(/^waarde contact-(\w+)$/, (m, f) => `waarde contact-${FIELD_STRINGS[f] ?? f}`)
      : v
  const body = (b) =>
    b && typeof b === 'object' && !Array.isArray(b)
      ? Object.fromEntries(
          Object.entries(b).map(([k, v]) => [
            FIELD_STRINGS[k] ?? k,
            k === 'onderwerp' ? (VALUE_STRINGS[v] ?? v) : fieldValue(v),
          ]),
        )
      : b
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key))
    if (v && typeof v === 'object') {
      if ('path' in v && 'method' in v && 'body' in v)
        return { ...v, path: PATHS[v.path] ?? v.path, body: body(v.body) }
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]))
    }
    // what is in the browser of the visitor: the key of the stored consent is renamed
    if (typeof v === 'string' && key === 'stored')
      return v.replace(/"([\w-]+)"/, (m, name) => `"${STORAGE_KEYS[name] ?? name}"`)
    if (typeof v === 'string' && key === 'fields')
      return v.replace(/^contact-(\w+)$/, (m, f) => `contact-${FIELD_STRINGS[f] ?? f}`)
    return v
  }
  return walk(recording)
}

export const mapRecord = (record) => record.map(mapScenario)

// the differences between two records, as lines
export function differences(a, b, path = '') {
  if (isDeepStrictEqual(a, b)) return []
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
    return [`${path}: ${JSON.stringify(a)?.slice(0, 160)} != ${JSON.stringify(b)?.slice(0, 160)}`]
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].flatMap((k) => differences(a[k], b[k], `${path}/${k}`))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const flag = (name) => {
    const at = args.indexOf(name)
    return at === -1 ? null : args[at + 1]
  }
  if (!args[0] || (args[0].startsWith('--') && args[0] !== '--interactions')) {
    console.error(
      'Usage: node scripts/rename/map-worker.mjs <old record> [--against <new record>] [--out <file>]',
    )
    process.exit(2)
  }
  const interactions = args[0] === '--interactions'
  const source = interactions ? args[1] : args[0]
  const mapped = (interactions ? mapInteractions : mapRecord)(
    JSON.parse(readFileSync(source, 'utf8')),
  )
  if (flag('--out')) writeFileSync(flag('--out'), `${JSON.stringify(mapped, null, 2)}\n`)
  const against = flag('--against')
  if (against) {
    const next = JSON.parse(readFileSync(against, 'utf8'))
    const lines = differences(mapped, next).map((l) => {
      const n = Number(l.match(/^\/(\d+)/)?.[1])
      return Number.isNaN(n) || interactions ? l : `${l}   [${next[n]?.title}]`
    })
    if (lines.length) {
      console.log(`${lines.length} differences:\n${lines.join('\n')}`)
      process.exit(1)
    }
    if (interactions) console.log(`equal after translation (${Object.keys(mapped).length} steps)`)
    else {
      // the mails: byte for byte
      const mails = (record) =>
        record.flatMap((s) =>
          s.calls.filter((c) => c.url === 'https://api.resend.com/emails').map((c) => c.body),
        )
      console.log(
        `equal after translation (${mapped.length} scenarios, ${mails(next).length} mails equal byte for byte)`,
      )
    }
  }
}
