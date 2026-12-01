// Maakt de WOFF2-subset van het handschriftlettertype Atlantis (licentie: webgebruik en omzetten zijn toegestaan).
// Het bron-TTF staat niet in deze repository. Gebruik: node scripts/font.mjs pad/naar/atlantis-Regular.ttf
import { readFile, writeFile } from 'node:fs/promises'
import subsetFont from 'subset-font'

const source = process.argv[2]
if (!source) {
  console.error('Geef het pad naar atlantis-Regular.ttf op.')
  process.exit(1)
}

// Alleen de tekens die we in Nederlandse tekst nodig hebben, met accenten en leestekens
const characters =
  ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?-–—’‘“”\'"()éëïöüáàäâêèîôûçÉËÏÖÜ'

const off = await subsetFont(await readFile(source), characters, { targetFormat: 'woff2' })
await writeFile(new URL('../app/assets/fonts/atlantis.woff2', import.meta.url), off)
console.log(`atlantis.woff2: ${Math.round(off.length / 1024)} KB`)
