import { defineProvider } from '@nuxt/image/runtime'

// Points to the files that scripts/images.mjs makes, with normal file names:
// /covers/hart-van-glas.webp, width 384 becomes /afbeeldingen/covers/hart-van-glas-384.webp.
// The widths must match scripts/images.mjs.
const WIDTHS = [300, 384, 600, 768, 1280]

export default defineProvider({
  getImage(src, { modifiers }) {
    const requested = Number(modifiers?.width) || WIDTHS[WIDTHS.length - 1]!
    const width = WIDTHS.find((b) => b >= requested) ?? WIDTHS[WIDTHS.length - 1]!
    const withoutExtension = src.replace(/^\//, '').replace(/\.[^./]+$/, '')
    return { url: `/afbeeldingen/${withoutExtension}-${width}.webp` }
  },
})
