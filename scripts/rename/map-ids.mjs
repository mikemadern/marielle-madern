// Writes a recording of interactions.mjs with its ids translated by the id step (plan/applied-id-map.json), so a recording of the
// old site can be compared with one of the new site. Only whole ids in strings are translated (also as '#id').
// Usage: node scripts/rename/map-ids.mjs <recording.json> <applied-id-map.json> > translated.json
import { readFileSync } from 'node:fs'

const [, , file, mapFile] = process.argv
if (!file || !mapFile) {
  console.error('Usage: node scripts/rename/map-ids.mjs <recording.json> <applied-id-map.json>')
  process.exit(2)
}
const { ids } = JSON.parse(readFileSync(mapFile, 'utf8'))
// 'bladmuziek' is also an ordinary word, a content flag and a path: it is only translated as '#bladmuziek'
const AMBIGUOUS = new Set(['bladmuziek'])
const map = new Map(ids.map((e) => [e.old, e.new]))
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const re = new RegExp(
  `(?<![\\w-])(?:${[...map.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')})(?![\\w-])`,
  'g',
)
// A text with spaces (a message for a visitor) only gets its compound ids translated (`footer-quick`), not a one-word id like
// 'inhoud' that is also an ordinary word ('Ga naar de inhoud')
const text = (v) =>
  v
    .replace(re, (m) => (AMBIGUOUS.has(m) || (/\s/.test(v) && !m.includes('-')) ? m : map.get(m)))
    .replace(/#bladmuziek(?![\w-])/g, '#sheet-music')
const translate = (v) =>
  typeof v === 'string'
    ? text(v)
    : Array.isArray(v)
      ? v.map(translate)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v).map(([k, x]) => [k.replace(re, (m) => map.get(m)), translate(x)]),
          )
        : v
console.log(JSON.stringify(translate(JSON.parse(readFileSync(file, 'utf8'))), null, 2))
