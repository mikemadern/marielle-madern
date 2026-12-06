// The AVIF files of the stills (app/bronafbeeldingen/videos), made by scripts/images.mjs next to the WebP files:
// /videos/spiegel.webp, width 768 becomes /afbeeldingen/videos/spiegel-768.avif. The widths must match AVIF_WIDTHS in scripts/images.mjs.
// The card and the player show an <img> with the WebP (app/providers/static.ts) inside a <picture>, and the browser takes the
// AVIF source first when it can read it (about 45% smaller).
export const AVIF_WIDTHS = [384, 768, 1280] as const

const avifBase = (src: string) => `/afbeeldingen/${src.replace(/^\//, '').replace(/\.[^./]+$/, '')}`

// srcset with widths (the player): '<url> 384w, <url> 768w, <url> 1280w'
export const avifSrcset = (src: string) =>
  AVIF_WIDTHS.map((w) => `${avifBase(src)}-${w}.avif ${w}w`).join(', ')

// srcset with densities (the cards): '<url> 1x, <url> 2x', for an image of 364 css pixels (384 and 768 wide)
export const avifSrcsetDensity = (src: string) =>
  `${avifBase(src)}-384.avif 1x, ${avifBase(src)}-768.avif 2x`
