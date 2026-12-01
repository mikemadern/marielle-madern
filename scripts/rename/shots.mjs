// Pixel proof for the rename: screenshots of every page at three widths from a generated site, and a pixel comparison of
// two sets. Needs puppeteer-core and a Chrome that are not dependencies of the project, so their places are given in the
// environment: PUPPETEER_CORE (path to puppeteer-core.js or its package folder) and CHROME_PATH (the Chrome binary).
//
//   node scripts/rename/shots.mjs shoot <output dir> <screenshot dir>
//   node scripts/rename/shots.mjs diff <screenshot dir A> <screenshot dir B>      (exit 1 on any different pixel)
//
// The pages are served from a small local server (the form endpoints answer 503 so a form is never really submitted),
// animations and transitions are off, motion is reduced, and video requests are blocked so the poster is what shows.
import { createServer } from 'node:http'
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'

export const WIDTHS = [375, 768, 1280]
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
}

export function pagesOf(dir) {
  const pages = []
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (name === 'index.html') {
        const rel = relative(dir, d).split('\\').join('/')
        pages.push(rel ? `/${rel}/` : '/')
      }
    }
  }
  walk(dir)
  return pages
}

const fileNameOf = (path, width) =>
  `${path === '/' ? 'home' : path.replace(/^\/|\/$/g, '').replace(/\//g, '_')}-${width}.png`

export function serve(dir, api = null) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname.startsWith('/api/')) {
      if (api) return api(req, res, url)
      return res.writeHead(503, { 'content-type': 'application/json' }).end('{}')
    }
    let file = join(dir, decodeURIComponent(url.pathname))
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html')
      res
        .writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
        .end(readFileSync(file))
    } catch {
      res.writeHead(404).end('not found')
    }
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

async function shoot(dir, out) {
  const core = process.env.PUPPETEER_CORE
  const chrome = process.env.CHROME_PATH
  if (!core || !chrome)
    throw new Error('Set PUPPETEER_CORE and CHROME_PATH (see the top of this file)')
  const puppeteer = (await import(pathToFileURL(core).href)).default
  mkdirSync(out, { recursive: true })
  const server = await serve(dir)
  const base = `http://127.0.0.1:${server.address().port}`
  const browser = await puppeteer.launch({
    executablePath: chrome,
    args: ['--no-sandbox'],
    headless: true,
  })
  let count = 0
  try {
    for (const path of pagesOf(dir)) {
      for (const width of WIDTHS) {
        const page = await browser.newPage()
        await page.setViewport({ width, height: 900 })
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
        await page.setRequestInterception(true)
        page.on('request', (r) => {
          const u = r.url()
          // Typekit is an outside service: blocked, so the fallback font shows the same way on every run
          if (/\.(mp4|webm)(\?|$)/.test(u) || !u.startsWith(base)) r.abort()
          else r.continue()
        })
        await page.goto(base + path, { waitUntil: 'networkidle0' })
        await page.addStyleTag({
          content:
            '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
        })
        await new Promise((r) => setTimeout(r, 400))
        await page.screenshot({ path: join(out, fileNameOf(path, width)), fullPage: true })
        await page.close()
        count++
      }
    }
  } finally {
    await browser.close()
    server.close()
  }
  return count
}

export async function diffShots(a, b) {
  const result = { equal: 0, different: [] }
  const names = new Set([...readdirSync(a), ...readdirSync(b)].filter((f) => f.endsWith('.png')))
  for (const f of [...names].sort()) {
    let A
    let B
    try {
      A = await sharp(join(a, f)).raw().toBuffer({ resolveWithObject: true })
      B = await sharp(join(b, f)).raw().toBuffer({ resolveWithObject: true })
    } catch {
      result.different.push({ file: f, why: 'missing in one of the sets' })
      continue
    }
    if (A.info.width !== B.info.width || A.info.height !== B.info.height) {
      result.different.push({
        file: f,
        why: `size ${A.info.width}x${A.info.height} against ${B.info.width}x${B.info.height}`,
      })
      continue
    }
    if (A.data.equals(B.data)) {
      result.equal++
      continue
    }
    let pixels = 0
    let max = 0
    const c = A.info.channels
    for (let i = 0; i < A.data.length; i += c) {
      let d = 0
      for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(A.data[i + k] - B.data[i + k]))
      if (d) {
        pixels++
        max = Math.max(max, d)
      }
    }
    result.different.push({
      file: f,
      why: `${pixels} different pixels, largest channel difference ${max}`,
    })
  }
  return result
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , command, first, second] = process.argv
  if (command === 'shoot' && first && second) {
    console.log(`${await shoot(first, second)} screenshots in ${second}`)
  } else if (command === 'diff' && first && second) {
    const r = await diffShots(first, second)
    console.log(`pixel-equal: ${r.equal}, different: ${r.different.length}`)
    for (const d of r.different) console.log(`  ${d.file}: ${d.why}`)
    process.exit(r.different.length ? 1 : 0)
  } else {
    console.error(
      'Usage: node scripts/rename/shots.mjs shoot <output dir> <dir> | diff <dir A> <dir B>',
    )
    process.exit(2)
  }
}
