// Makes worker/sheet-music.json: the tracks that have `sheetMusic: true` in the content, with their title.
// The Worker reads that to know for which tracks it may send sheet music and which title goes in the mail
// (so the title never comes from the visitor). The file is not in git; it is made on every build.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('..', import.meta.url))
const map = join(root, 'content', 'tracks')
const list = {}
for (const f of readdirSync(map)
  .filter((f) => f.endsWith('.md'))
  .sort()) {
  const m = readFileSync(join(map, f), 'utf-8').match(/^---\n([\s\S]*?)\n---/)
  const d = parse(m?.[1] ?? '') ?? {}
  if (d.sheetMusic === true) list[f.replace(/\.md$/, '')] = { title: String(d.title) }
}
mkdirSync(join(root, 'worker'), { recursive: true })
writeFileSync(join(root, 'worker', 'sheet-music.json'), JSON.stringify(list, null, 2) + '\n')
console.log(`Sheet music: ${Object.keys(list).length} track(s) with sheet music.`)
