// Tests of the layout of the three mails of the Worker: the same as the mails of Brevo (the welcome mail and the default
// template). The texts themselves are tested with each form; here only the shape around them.
// Run: pnpm test:worker
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { mailContactConfirmation, mailContactMarielle, mailVisitor } from './texts.mjs'

const MAILS = {
  'the mail with the sheet music': mailVisitor({
    name: 'Anna',
    title: 'Spiegel',
    newsletter: true,
  }),
  'the confirmation of the contact form': mailContactConfirmation(),
  'the message to Mariëlle': mailContactMarielle({
    name: 'Anna',
    email: 'anna@example.org',
    subject: 'question',
    message: 'Dag Mariëlle',
    booking: {},
    newsletter: false,
  }),
}
// The two mails that Mariëlle sends herself close with 'Veel liefs,' and the logo
const WITH_LOGO = ['the mail with the sheet music', 'the confirmation of the contact form']

// The page without what changes per mail: the title and the content in the text block
const shell = (mail) =>
  mail.html
    .replace(/<title>.*<\/title>/, '<title></title>')
    .replace(/(<td class="pad"[^>]*>\n)[\s\S]*?(\n<\/td>)/, '$1$2')

describe('layout of the mails of the Worker', () => {
  for (const [name, mail] of Object.entries(MAILS)) {
    test(`${name}: a whole page, the whole background cream, also around the text`, () => {
      assert.ok(mail.html.startsWith('<!DOCTYPE html>\n<html lang="nl"'))
      assert.match(mail.html, /<body bgcolor="#FAF5EF" style="[^"]*background-color:#FAF5EF;/)
      assert.match(mail.html, /html, body \{[^}]*background-color: #FAF5EF/)
      // the outer table, the cell around the column and the column itself: all cream, no white block
      const tables = mail.html.match(/<table [^>]*>/g)
      assert.equal(tables.length, 2)
      for (const tag of tables) assert.match(tag, /bgcolor="#FAF5EF"/)
      assert.ok(!/background-color:\s*(#fff|#ffffff|white)\b/i.test(mail.html))
    })

    test(`${name}: one column of 600 px aligned left, margins of 24 px (16 px on a phone), Tahoma 16 px`, () => {
      assert.match(
        mail.html,
        /<table [^>]*class="column" width="600" align="left"[^>]*max-width:100%/,
      )
      assert.match(mail.html, /<td class="pad" align="left" style="padding:24px 24px 32px 24px;/)
      assert.match(
        mail.html,
        /font-family:Tahoma,Geneva,sans-serif;font-size:16px;line-height:1\.5;color:#41423C;/,
      )
      assert.match(
        mail.html,
        /@media \(max-width: 620px\)[\s\S]*\.pad \{ padding-left: 16px !important; padding-right: 16px !important; \}/,
      )
      // everything stands left, nothing is centred
      assert.ok(!/align="center"|text-align:\s*center|margin:\s*0 auto/.test(mail.html))
    })

    test(`${name}: no empty line, no empty paragraph, no other resources than the logo`, () => {
      assert.ok(!/\n\n/.test(mail.html))
      assert.ok(!mail.html.includes('<p></p>'))
      assert.ok(!/<link|<script|@import|url\(|<iframe|<form/i.test(mail.html))
      const images = mail.html.match(/<img [^>]*>/g) ?? []
      for (const tag of images)
        assert.match(tag, /src="https:\/\/mariellemadern\.nl\/mail\/logo-mariellemadern\.png"/)
    })

    test(`${name}: the plain-text part is plain text`, () => {
      assert.ok(!/<\/?(p|br|img|table|tr|td|html|body|style|title)\b/i.test(mail.text))
    })
  }

  test('the pages of the three mails are exactly the same around the text (only the title and the content differ)', () => {
    const [first, ...others] = Object.values(MAILS).map(shell)
    for (const other of others) assert.equal(other, first)
  })

  for (const name of WITH_LOGO) {
    test(`${name}: the logo (200 px, the name as alt text) stands under 'Veel liefs,', the name is not a line of text`, () => {
      const { html, text } = MAILS[name]
      const images = html.match(/<img [^>]*>/g)
      assert.equal(images.length, 1)
      assert.match(images[0], / width="200" alt="Mariëlle Madern" /)
      assert.match(images[0], /style="display:block;width:200px;max-width:100%;height:auto;/)
      assert.match(html, /<p>Veel liefs,<\/p>\n<img [^>]*>\n<\/td>/)
      assert.ok(!html.includes('<p>Mariëlle Madern</p>'))
      // in the plain text the name does stand there
      assert.match(text, /\n\nVeel liefs,\n\nMariëlle Madern$/)
    })
  }

  test('the logo of the mails is a file of the site: a small PNG of 400 px (shown at 200 px) on the address in the mail', () => {
    const src = MAILS['the mail with the sheet music'].html.match(/<img src="([^"]+)"/)[1]
    const { origin, pathname } = new URL(src)
    assert.equal(origin, 'https://mariellemadern.nl')
    // the address on the domain is the path in public/, so the file is there once the site is on the domain
    const file = readFileSync(new URL(`../public${pathname}`, import.meta.url))
    assert.deepEqual([...file.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]) // PNG signature
    assert.equal(file.readUInt32BE(16), 400) // width, in the IHDR chunk
    assert.equal(file.readUInt32BE(20), 104) // height
    assert.ok(file.length < 20_000, `the logo is ${file.length} bytes`)
    // the rule for the cache of this folder is in public/_headers
    const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
    assert.match(headers, /^\/mail\/\*\n {2}Cache-Control: public, max-age=\d+$/m)
  })

  test('the message to Mariëlle has no closing, so no logo either', () => {
    const { html } = MAILS['the message to Mariëlle']
    assert.ok(!html.includes('<img'))
    assert.ok(!html.includes('Veel liefs'))
  })

  test('the title of the message to Mariëlle is fixed text; what the visitor types does not end up in it', () => {
    const mail = mailContactMarielle({
      name: '<script>alert(1)</script>',
      email: 'anna@example.org',
      subject: 'booking',
      message: '</title><img src=x>',
      booking: { place: '<b>Utrecht</b>' },
      newsletter: true,
    })
    assert.match(mail.html, /<title>Contactformulier<\/title>/)
    assert.ok(
      !mail.html.includes('<script>') && !mail.html.includes('<img') && !mail.html.includes('<b>'),
    )
    assert.ok(!mail.html.includes('</title><img'))
  })

  test('the titles of the other two mails are their subjects', () => {
    const visitor = mailVisitor({ name: 'Anna', title: 'Spiegel', newsletter: false })
    assert.ok(visitor.html.includes(`<title>${visitor.subject}</title>`))
    const confirmation = mailContactConfirmation()
    assert.ok(confirmation.html.includes(`<title>${confirmation.subject}</title>`))
  })
})
