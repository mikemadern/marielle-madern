// Tests of the invitation to share a recording in the mail with the sheet music, and of the links in a mail paragraph (worker/texts.mjs).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  SHARE_PARAGRAPH,
  mailVisitor,
  paragraphHtml,
  paragraphText,
} from './texts.mjs'

// The addresses in the invitation (texts/mails.yml, visitorShare): the mail address, Facebook and Instagram
const [, FACEBOOK_URL, INSTAGRAM_URL] = SHARE_PARAGRAPH.filter((p) => typeof p !== 'string').map((p) => p.href)

describe('the addresses in the invitation', () => {
  test('they are the addresses of the footer of the site (app/data/channels.ts)', () => {
    const channels = readFileSync(new URL('../app/data/channels.ts', import.meta.url), 'utf8')
    const link = (name) => channels.match(new RegExp(`naam: '${name}',\\s*link: '([^']+)'`))?.[1]
    assert.equal(FACEBOOK_URL, link('Facebook'))
    assert.equal(INSTAGRAM_URL, link('Instagram'))
  })
})

describe('a paragraph with links', () => {
  test('a https and a mailto link become links in the HTML; the plain text has the words and the address', () => {
    const p = ['Zie ', { link: 'Facebook', href: 'https://www.facebook.com/x' }, ' of ', { link: 'a@b.example', href: 'mailto:a@b.example' }, '.']
    assert.equal(paragraphHtml(p), '<p>Zie <a href="https://www.facebook.com/x">Facebook</a> of <a href="mailto:a@b.example">a@b.example</a>.</p>')
    assert.equal(paragraphText(p), 'Zie Facebook <https://www.facebook.com/x> of a@b.example.')
  })

  test('any other kind of address stays plain, made-safe text: javascript, data, http, a space, a quote, a bracket, other capitals', () => {
    for (const href of ['javascript:alert(1)', 'data:text/html,x', 'http://x.example/', 'HTTPS://x.example/', 'https://x.example/ y', 'https://x.example/"onmouseover="x', "https://x.example/'", 'https://x.example/<b>', 'https://', 'mailto:', '//x.example/', '/pad/', '']) {
      const html = paragraphHtml([{ link: 'woorden', href }])
      assert.equal(html, '<p>woorden</p>', href)
    }
  })

  test('text and the words of a link are made safe', () => {
    const html = paragraphHtml(['<b>x</b> & "y" ', { link: '<script>alert(1)</script>', href: 'https://x.example/ok' }])
    assert.equal(html, '<p>&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot; <a href="https://x.example/ok">&lt;script&gt;alert(1)&lt;/script&gt;</a></p>')
    assert.ok(!html.includes('<script>') && !html.includes('<b>'))
  })

  test('a plain string paragraph is as before: made safe, no link', () => {
    assert.equal(paragraphHtml('Dag <b>Anna</b>'), '<p>Dag &lt;b&gt;Anna&lt;/b&gt;</p>')
    assert.equal(paragraphText('Dag Anna'), 'Dag Anna')
  })
})

describe('the mail with the sheet music', () => {
  const INPUTS = [
    { name: 'Anna', title: 'Spiegel', newsletter: false },
    { name: 'Anna', title: 'Spiegel', newsletter: true },
    { name: '', title: 'Spiegel', newsletter: false },
    { name: '"><script>alert(1)</script>', title: 'Spiegel', newsletter: true },
    { name: 'http://kwaad.example', title: 'Spiegel', newsletter: false },
    { name: 'anna@voorbeeld.example', title: 'Spiegel', newsletter: true },
  ]

  test('the invitation is always there, after "Ik hoop dat het nummer..." and before the newsletter paragraph and "Veel liefs,"', () => {
    for (const input of INPUTS) {
      const mail = mailVisitor(input)
      const hope = mail.text.indexOf('Ik hoop dat het nummer')
      const invitation = mail.text.indexOf('Als je dit nummer hebt gespeeld of gezongen')
      const newsletter = mail.text.indexOf('Je bent ook aangemeld')
      const closing = mail.text.indexOf('Veel liefs,')
      assert.ok(hope < invitation && invitation < closing, JSON.stringify(input))
      if (input.newsletter) assert.ok(invitation < newsletter && newsletter < closing)
      assert.ok(mail.html.indexOf('Als je dit nummer') < mail.html.indexOf('<p>Veel liefs,</p>'))
    }
  })

  test('the links in the HTML are exactly the three of the invitation, whatever the visitor typed', () => {
    for (const input of INPUTS) {
      const hrefs = [...mailVisitor(input).html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1])
      assert.deepEqual(hrefs, ['mailto:hallo@mariellemadern.nl', FACEBOOK_URL, INSTAGRAM_URL], JSON.stringify(input))
    }
  })

  test('the subject and the rest of the mail are unchanged, and there is no em dash and no empty paragraph', () => {
    const mail = mailVisitor(INPUTS[0])
    assert.equal(mail.subject, 'De bladmuziek van Spiegel')
    assert.ok(!mail.text.includes(String.fromCharCode(0x2014)) && !mail.html.includes(String.fromCharCode(0x2014)))
    assert.ok(!mail.html.includes('<p></p>') && !/\n{3,}/.test(mail.text))
    assert.equal(SHARE_PARAGRAPH.filter((p) => typeof p !== 'string').length, 3)
  })
})
