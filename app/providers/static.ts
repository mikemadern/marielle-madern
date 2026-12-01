import { defineProvider } from '@nuxt/image/runtime'

// Verwijst naar de bestanden die scripts/images.mjs maakt, met gewone bestandsnamen:
// /covers/hart-van-glas.webp, breedte 384 wordt /afbeeldingen/covers/hart-van-glas-384.webp.
// De breedtes moeten kloppen met scripts/images.mjs.
const WIDTHS = [300, 384, 600, 768, 1280]

export default defineProvider({
  getImage(src, { modifiers }) {
    const requested = Number(modifiers?.width) || WIDTHS[WIDTHS.length - 1]!
    const width = WIDTHS.find((b) => b >= requested) ?? WIDTHS[WIDTHS.length - 1]!
    const withoutExtension = src.replace(/^\//, '').replace(/\.[^./]+$/, '')
    return { url: `/afbeeldingen/${withoutExtension}-${width}.webp` }
  },
})
