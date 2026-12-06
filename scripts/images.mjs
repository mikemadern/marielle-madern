// Makes fixed, small WebP files in public/afbeeldingen from the source images in app/bronafbeeldingen.
// Why not by Nuxt Image during the build? On Cloudflare file names with a & in the path
// give an extra redirect (307) per image. With normal file names that is not needed.
// The widths must match app/providers/static.ts.
import { mkdir, readdir, stat } from 'node:fs/promises'
import { dirname, extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const WIDTHS = [300, 384, 600, 768, 1280]
const QUALITY = 80
// The stills (videos/) also get AVIF, about 45% smaller than WebP at the same look (card and player show it in a <picture>).
// The widths must match AVIF_WIDTHS in app/utils/avif.ts.
const AVIF_FOLDER = 'videos'
const AVIF_WIDTHS = [384, 768, 1280]
const AVIF_QUALITY = 45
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
  // A source of 767 px counts as 768: a difference of one pixel is no reason to skip a size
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
  if (relativePath.split(sep)[0] === AVIF_FOLDER) {
    for (const targetWidth of AVIF_WIDTHS.filter((b) => b <= width * 1.01)) {
      const off = join(target, `${relativePath}-${targetWidth}.avif`)
      if (!(await newer(path, off))) {
        skipped++
        continue
      }
      await sharp(path)
        .resize({ width: targetWidth })
        .avif({ quality: AVIF_QUALITY, effort: 4 })
        .toFile(off)
      made++
    }
  }
}

console.log(`Afbeeldingen: ${made} gemaakt, ${skipped} al actueel.`)
