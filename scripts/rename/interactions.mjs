// Behaviour proof for the rename: drives the forms, the cookie banner and the player of a generated site in Chrome and writes down
// what a visitor would see (messages, states) and what the page sends to the Worker (the request bodies). Run it on the site before a
// step and after it: the two files must be equal. The selectors use ids, input names, roles and texts, not classes, so they work
// before and after a step that renames classes. The Worker is simulated: the name that is typed decides the answer.
//
//   node scripts/rename/interactions.mjs <output dir> <result.json> [<screenshot dir>] [--vocabulary old|new]
// --vocabulary old: the simulated Worker answers in the names before step 4 (for a build of main ce42397 or earlier)
// With a screenshot dir, the state at the end of every step is also saved as a picture (compare two sets with shots.mjs diff).
// Needs PUPPETEER_CORE and CHROME_PATH like shots.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pagesOf, serve } from './shots.mjs'

// The simulated Worker answers in the names of the Worker that the site was built for: 'new' since step 4 (the default), 'old' for a site before it
const VOCABULARY = {
  old: {
    error: 'fout',
    field: 'veld',
    delayed: 'later',
    name: 'naam',
    firstName: 'voornaam',
    codes: {
      tooMany: 'te_vaak',
      unavailable: 'tijdelijk_niet_beschikbaar',
      sendFailed: 'verzenden_mislukt',
      invalid: 'ongeldig',
    },
  },
  new: {
    error: 'error',
    field: 'field',
    delayed: 'delayed',
    name: 'name',
    firstName: 'firstName',
    codes: {
      tooMany: 'too_many_requests',
      unavailable: 'unavailable',
      sendFailed: 'send_failed',
      invalid: 'invalid',
    },
  },
}
const answersFor = (v) => [
  [/^Vaak/, 429, { [v.error]: v.codes.tooMany }],
  [/^Druk/, 503, { [v.error]: v.codes.unavailable }],
  [/^Mis/, 502, { [v.error]: v.codes.sendFailed }],
  [/^Ongeldig/, 400, { [v.error]: v.codes.invalid, [v.field]: 'email' }],
  [/^Later/, 200, { ok: true, [v.delayed]: true }],
]
const TURNSTILE_STUB =
  "window.turnstile={render(el,o){setTimeout(()=>o.callback('proef-token'),10);return 'w'},reset(){},remove(){}}"
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

// Every reference to an id in the page (aria-labelledby, aria-describedby, aria-controls, label for, href="#x") that has no element
const referenceProblems = (page) =>
  page.evaluate(() => {
    const problems = []
    const exists = (id) => Boolean(document.getElementById(id))
    for (const el of document.querySelectorAll(
      '[aria-labelledby], [aria-describedby], [aria-controls], [aria-owns], label[for]',
    ))
      for (const attribute of [
        'aria-labelledby',
        'aria-describedby',
        'aria-controls',
        'aria-owns',
        'for',
      ])
        for (const id of (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean))
          if (!exists(id)) problems.push(`${el.tagName.toLowerCase()}[${attribute}]=${id}`)
    for (const a of document.querySelectorAll('a[href^="#"]')) {
      const id = decodeURIComponent(a.getAttribute('href').slice(1))
      if (id && !exists(id)) problems.push(`a[href]=#${id}`)
    }
    return problems
  })

export async function recordInteractions(dir, shotsDir = null, vocabulary = 'new') {
  const V = VOCABULARY[vocabulary]
  const ANSWERS = answersFor(V)
  if (shotsDir) mkdirSync(shotsDir, { recursive: true })
  let currentStep = ''
  const core = process.env.PUPPETEER_CORE
  const chrome = process.env.CHROME_PATH
  if (!core || !chrome) throw new Error('Set PUPPETEER_CORE and CHROME_PATH (see shots.mjs)')
  const puppeteer = (await import(pathToFileURL(core).href)).default
  const requests = []
  const server = await serve(dir, async (req, res, url) => {
    let body = ''
    for await (const chunk of req) body += chunk
    let parsed = null
    try {
      parsed = JSON.parse(body)
    } catch {
      /* not JSON */
    }
    requests.push({ method: req.method, path: url.pathname, body: parsed ?? body })
    const name = String(parsed?.[V.name] ?? parsed?.[V.firstName] ?? parsed?.email ?? '')
    const [, status, answer] = ANSWERS.find(([re]) => re.test(name)) ?? [null, 200, { ok: true }]
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const browser = await puppeteer.launch({
    executablePath: chrome,
    args: ['--no-sandbox'],
    headless: true,
  })
  const result = {}
  const open = async (path, width = 1280) => {
    // a fresh browser context for every step: nothing from an earlier step (a stored choice) is left
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    await page.setViewport({ width, height: 900 })
    await page.setRequestInterception(true)
    page.on('request', (r) => {
      const u = r.url()
      if (u.startsWith('https://challenges.cloudflare.com'))
        r.respond({ status: 200, contentType: 'text/javascript', body: TURNSTILE_STUB })
      else if (/\.(mp4|webm)(\?|$)/.test(u) || !u.startsWith(base)) r.abort()
      else r.continue()
    })
    await page.goto(base + path, { waitUntil: 'networkidle0' })
    // no spell-check underline in the pictures: it appears or not, depending on timing
    await page.evaluate(() =>
      document.querySelectorAll('input, textarea').forEach((el) => (el.spellcheck = false)),
    )
    await pause(300)
    return page
  }
  const textOf = (page, selector) =>
    page.$eval(selector, (el) => el.innerText.replace(/\s+/g, ' ').trim()).catch(() => null)
  const attr = (page, selector, name) =>
    page.$eval(selector, (el, n) => el.getAttribute(n), name).catch(() => null)
  const type = async (page, selector, text) => {
    // the fields are disabled until the page has been hydrated (a form in the footer: until it is scrolled into view)
    await page.$eval(selector, (el) => el.scrollIntoView({ block: 'center' })).catch(() => {})
    await page.waitForFunction(
      (q) => document.querySelector(q) && !document.querySelector(q).disabled,
      { timeout: 8000 },
      selector,
    )
    await page.click(selector, { clickCount: 3 }).catch(() => {})
    await page.keyboard.press('Backspace')
    if (text) await page.type(selector, text)
  }
  // closes a page; with a screenshot of its state when shotsDir is set (the pixels of every state that was driven)
  const done = async (page) => {
    if (shotsDir)
      await page.screenshot({
        path: join(shotsDir, `${currentStep.replace(/[^a-z0-9]+/gi, '-')}.png`),
        fullPage: true,
      })
    await page.close()
  }
  const step = async (name, fn) => {
    currentStep = name
    try {
      result[name] = await fn()
    } catch (error) {
      result[name] = `ERROR ${error.message}`
    }
  }

  // The forms: empty, wrong, and every answer of the Worker
  const forms = [
    {
      key: 'contact',
      path: '/contact/',
      fields: {
        '#contact-name': 'NAME',
        '#contact-email': 'MAIL',
        '#contact-message': 'Een verzonnen vraag.',
      },
    },
    {
      key: 'sheet-music',
      path: '/over-de-muziek/in-het-licht/',
      area: '#sheet-music',
      fields: { '#sheet-music-name': 'NAME', '#sheet-music-email': 'MAIL' },
    },
    {
      key: 'newsletter',
      path: '/',
      fields: { '#newsletter-first-name': 'NAME', '#newsletter-email': 'MAIL' },
    },
  ]
  for (const form of forms) {
    const submit = `form:has(${Object.keys(form.fields)[0]}) button[type=submit]`
    const area = form.area ?? `form:has(${Object.keys(form.fields)[0]})`
    await step(`${form.key}: empty`, async () => {
      const page = await open(form.path)
      await page.click(submit)
      await pause(400)
      const out = {
        text: await textOf(page, area),
        invalid: await page.$$eval(`${area} [aria-invalid=true]`, (els) => els.map((e) => e.id)),
        focus: await page.evaluate(
          () => document.activeElement?.id ?? document.activeElement?.tagName,
        ),
        broken: await referenceProblems(page),
      }
      await done(page)
      return out
    })
    for (const [label, name, mail] of [
      ['wrong email', 'Proef', 'geen-adres'],
      ['ok', 'Proef', 'a@example.org'],
      ['too often', 'Vaak', 'a@example.org'],
      ['busy', 'Druk', 'a@example.org'],
      ['failed', 'Mis', 'a@example.org'],
      ['later', 'Later', 'a@example.org'],
    ]) {
      await step(`${form.key}: ${label}`, async () => {
        const page = await open(form.path)
        const before = requests.length
        for (const [selector, value] of Object.entries(form.fields))
          await type(page, selector, value === 'NAME' ? name : value === 'MAIL' ? mail : value)
        await page.click(submit)
        await pause(1200)
        const out = {
          text: await textOf(page, area),
          invalid: await page.$$eval(`${area} [aria-invalid=true]`, (els) => els.map((e) => e.id)),
          sent: requests.slice(before),
          disabled: await page.$eval(submit, (b) => b.disabled).catch(() => null),
        }
        await done(page)
        return out
      })
    }
  }
  await step('contact: booking', async () => {
    const page = await open('/contact/')
    const before = requests.length
    await page.click('#contact-subject-booking')
    await type(page, '#contact-name', 'Proef')
    await type(page, '#contact-email', 'a@example.org')
    await type(page, '#contact-message', 'Een boeking.')
    const fields = await page.$$eval('form input[type=text], form textarea', (els) =>
      els.map((e) => e.id),
    )
    for (const id of fields)
      if (
        /contact-(datumtijd|dateTime|plaats|place|gelegenheid|occasion|aantal|audience|speeltijden|playTimes|budget)/.test(
          id,
        )
      )
        await type(page, `#${id}`, `waarde ${id}`)
    await page.click('form:has(#contact-name) button[type=submit]')
    await pause(1200)
    const out = {
      fields,
      sent: requests.slice(before),
      text: await textOf(page, 'form:has(#contact-name)'),
    }
    await done(page)
    return out
  })

  // Keyboard: the skip link is the first stop, Enter moves the focus to the main content, and no reference points at nothing
  await step('skip link: keyboard', async () => {
    const page = await open('/over-mij/')
    await page.keyboard.press('Tab')
    const first = await page.evaluate(() => ({
      text: document.activeElement.textContent.trim(),
      href: document.activeElement.getAttribute('href'),
    }))
    await page.keyboard.press('Enter')
    await pause(300)
    const after = await page.evaluate(() => ({
      active: document.activeElement.tagName.toLowerCase(),
      activeId: document.activeElement.id,
      hash: location.hash,
      mainTop: Math.round(document.querySelector('main').getBoundingClientRect().top),
    }))
    await done(page)
    return { first, after }
  })
  await step('anchors: no reference points at nothing, on every page', async () => {
    const out = {}
    for (const path of pagesOf(dir)) {
      const page = await open(path, 375)
      // let the lazily hydrated forms and the menu get their ids
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await pause(400)
      out[path] = await referenceProblems(page)
      await page.close()
    }
    return out
  })

  // The cookie banner: first visit, accept, reject, settings
  await step('cookies: first visit', async () => {
    const page = await open('/')
    await pause(3500)
    const out = {
      text: await textOf(page, '[role=dialog], [aria-label*=ookie], .cookie'),
      buttons: await page.$$eval('[role=dialog] button, .cookie button', (b) =>
        b.map((x) => x.innerText.trim()),
      ),
      stored: await page.evaluate(() => JSON.stringify(Object.entries(localStorage))),
    }
    await done(page)
    return out
  })
  for (const label of ['Accepteren', 'Weigeren']) {
    await step(`cookies: ${label}`, async () => {
      const page = await open('/')
      await pause(3500)
      const [button] = await page.$$(`xpath/.//button[normalize-space()='${label}']`)
      await button.click()
      await pause(600)
      const out = {
        text: await textOf(page, '[role=dialog], [aria-label*=ookie], .cookie'),
        stored: await page.evaluate(() =>
          JSON.stringify(
            Object.entries(localStorage).map(([k, v]) => [k, v.replace(/"t":\d+/, '"t":T')]),
          ),
        ),
        google: await page.evaluate(() => Boolean(window.dataLayer)),
      }
      await page.reload({ waitUntil: 'networkidle0' })
      await pause(3500)
      out.afterReload = await textOf(page, '[role=dialog], [aria-label*=ookie], .cookie')
      await done(page)
      return out
    })
  }
  await step('cookies: settings', async () => {
    const page = await open('/')
    await pause(3500)
    await page.click('#privacy-choices-button')
    await pause(600)
    const out = { text: await textOf(page, '[role=dialog], [aria-label*=ookie], .cookie') }
    const toggle = await page.$('[role=switch]')
    if (toggle) {
      await toggle.click()
      await pause(500)
      out.afterToggle = await textOf(page, '[role=dialog], [aria-label*=ookie], .cookie')
      out.checked = await page.$eval('[role=switch]', (el) => el.checked)
    }
    await done(page)
    return out
  })

  // The track player on the home page and the page of a track
  await step('player: buttons', async () => {
    const page = await open('/')
    const out = await page.$$eval('button[aria-label^="Speel af"]', (b) =>
      b.map((x) => x.getAttribute('aria-label')),
    )
    await done(page)
    return out
  })
  await step('menu: open and close', async () => {
    const page = await open('/', 375)
    const expanded = async () => attr(page, 'button[aria-controls=main-menu]', 'aria-expanded')
    const out = { before: await expanded() }
    await page.click('button[aria-controls=main-menu]')
    await pause(300)
    out.open = await expanded()
    await page.keyboard.press('Escape')
    await pause(300)
    out.afterEscape = await expanded()
    await done(page)
    return out
  })

  await browser.close()
  server.close()
  return result
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2)
  const at = argv.indexOf('--vocabulary')
  const vocabulary = at === -1 ? 'new' : argv.splice(at, 2)[1]
  if (!(vocabulary in VOCABULARY)) throw new Error('--vocabulary is old or new')
  const [dir, out, shots] = argv
  if (!dir || !out) {
    console.error('Usage: node scripts/rename/interactions.mjs <output dir> <result.json>')
    process.exit(2)
  }
  const result = await recordInteractions(dir, shots ?? null, vocabulary)
  writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`)
  const errors = Object.entries(result).filter(
    ([, v]) => typeof v === 'string' && v.startsWith('ERROR'),
  )
  console.log(
    `${Object.keys(result).length} steps recorded in ${out}${errors.length ? `, ${errors.length} with an error` : ''}`,
  )
  for (const [k, v] of errors) console.log(`  ${k}: ${v}`)
}
