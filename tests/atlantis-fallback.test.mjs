// The fallback font of the handwriting font Atlantis (app/assets/css/base.css, tokens.css): it must be in the font list right after
// Atlantis, carry the size and the vertical metrics (so that the handwriting lines break in the same places before and after the swap),
// and Atlantis itself must keep `font-display: swap` (what the visitor finally sees and when it swaps is not changed by the fallback).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

const base = readFileSync(new URL('../app/assets/css/base.css', import.meta.url), 'utf-8')
const tokens = readFileSync(new URL('../app/assets/css/tokens.css', import.meta.url), 'utf-8')
const face = (family) =>
  [...base.matchAll(/@font-face\s*{[^}]*}/g)].map((m) => m[0]).filter((b) => b.includes(`font-family: '${family}'`))

describe('Atlantis fallback font', () => {
  test('the font list: Atlantis, then the fallback, then the system script fonts', () => {
    const list = tokens.match(/--font-accent:\s*([^;]+);/)[1].split(',').map((f) => f.trim())
    assert.deepEqual(list.slice(0, 2), ["'Atlantis'", "'Atlantis Fallback'"])
    assert.equal(list.at(-1), 'cursive')
  })

  test('one face with local fonts only and all adjustments; no line gap', () => {
    const blocks = face('Atlantis Fallback')
    assert.equal(blocks.length, 1)
    const b = blocks[0]
    assert.ok(/local\('Arial'\)/.test(b) && /local\('Roboto'\)/.test(b))
    assert.ok(!/url\(/.test(b), 'a fallback must not download anything')
    const size = Number(b.match(/size-adjust:\s*([\d.]+)%/)[1])
    assert.ok(size > 30 && size < 60, `size-adjust ${size} (Atlantis is about 44 percent of Arial)`)
    // 90 above and 30 below the baseline per 100 px (measured), divided by the size-adjust
    assert.ok(Math.abs(Number(b.match(/ascent-override:\s*([\d.]+)%/)[1]) - (90 / size) * 100) < 0.1)
    assert.ok(Math.abs(Number(b.match(/descent-override:\s*([\d.]+)%/)[1]) - (30 / size) * 100) < 0.1)
    assert.match(b, /line-gap-override:\s*0%/)
  })

  test('Atlantis keeps font-display swap', () => {
    const [b] = face('Atlantis')
    assert.match(b, /font-display:\s*swap/)
  })
})
