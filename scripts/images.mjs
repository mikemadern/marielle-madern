// Maakt van de bronafbeeldingen in app/bronafbeeldingen vaste, kleine WebP-bestanden in public/afbeeldingen.
// Waarom niet tijdens het bouwen door Nuxt Image? Op Cloudflare geven bestandsnamen met een & in het pad
// een extra doorverwijzing (307) per afbeelding. Met gewone bestandsnamen is dat niet nodig.
// De breedtes moeten kloppen met app/providers/static.ts.
import { mkdir, readdir, stat } from 'node:fs/promises'
import { dirname, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const WIDTHS = [300, 384, 600, 768, 1280]
const QUALITY = 80
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'app', 'bronafbeeldingen')
const target = join(root, 'public', 'afbeeldingen')

async function* files(map) {
  for (const item of await readdir(map, { withFileTypes: true })) {
    const path = join(map, item.name)
    if (item.isDirectory()) yield* files(path)
    else if (/\.(webp|jpe?g|png)$/i.test(item.name)) yield path
  }
}

async function newer(a, b) {
  try {
    return (await stat(a)).mtimeMs > (await stat(b)).mtimeMs
  } catch {
    return true
  }
}

let made = 0
let skipped = 0

for await (const path of files(source)) {
  const relativePath = relative(source, path).replace(extname(path), '')
  const { width } = await sharp(path).metadata()
  if (!width || width < WIDTHS[0]) {
    console.warn(`Overgeslagen, te klein (${width}px): ${relativePath}`)
    continue
  }
  // Een bron van 767 px telt als 768: een pixel verschil is geen reden om een formaat over te slaan
  for (const targetWidth of WIDTHS.filter((b) => b <= width * 1.01)) {
    const off = join(target, `${relativePath}-${targetWidth}.webp`)
    if (!(await newer(path, off))) {
      skipped++
      continue
    }
    await mkdir(dirname(off), { recursive: true })
    await sharp(path).resize({ width: targetWidth }).webp({ quality: QUALITY }).toFile(off)
    made++
  }
}

console.log(`Afbeeldingen: ${made} gemaakt, ${skipped} al actueel.`)
