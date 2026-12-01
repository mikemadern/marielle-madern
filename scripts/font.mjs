// Makes the WOFF2 subset of the handwriting font Atlantis (license: web use and conversion are allowed).
// The source TTF is not in this repository. Usage: node scripts/font.mjs path/to/atlantis-Regular.ttf
import { readFile, writeFile } from 'node:fs/promises'
import subsetFont from 'subset-font'

const source = process.argv[2]
if (!source) {
  console.error('Geef het pad naar atlantis-Regular.ttf op.')
  process.exit(1)
}

// Only the characters that we need in Dutch text, with accents and punctuation
const characters =
  ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?-–—’‘“”\'"()éëïöüáàäâêèîôûçÉËÏÖÜ'

const off = await subsetFont(await readFile(source), characters, { targetFormat: 'woff2' })
await writeFile(new URL('../app/assets/fonts/atlantis.woff2', import.meta.url), off)
console.log(`atlantis.woff2: ${Math.round(off.length / 1024)} KB`)
