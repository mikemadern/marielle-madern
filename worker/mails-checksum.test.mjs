// The checksum of the mails: every mail of the Worker for fixed, made-up input, as a hash of its subject, plain text and HTML. A change in
// a mail (also by moving a text to texts/mails.yml) shows up here by name. When a text is changed on purpose, run this file, copy the new
// hashes from the failure into EXPECTED in the same PR, and say in the PR which mail changed. Run: pnpm test:worker
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, test } from 'node:test'
import { mailContactConfirmation, mailContactMarielle, mailVisitor, mailWeeklyCount } from './texts.mjs'

const BOOKING = {
  dateTime: 'zaterdag 3 april, 14:00',
  place: 'Utrecht',
  occasion: 'Huwelijk',
  audience: '80',
  playTimes: '14:00 tot 15:30',
  budget: 'Nader te bespreken',
}

const MAILS = {
  'visitor, name, no newsletter': mailVisitor({ name: 'Anna', title: 'Spiegel', newsletter: false }),
  'visitor, name, newsletter': mailVisitor({ name: 'Anna', title: 'Spiegel', newsletter: true }),
  'visitor, no name': mailVisitor({ name: '', title: 'Hart van glas', newsletter: false }),
  'visitor, address as name': mailVisitor({ name: 'http://kwaad.example', title: 'Wat een liefde', newsletter: true }),
  'visitor, html in name and title': mailVisitor({ name: '<b>X</b>', title: 'U & ik "samen"', newsletter: false }),
  'weekly, one': mailWeeklyCount({ total: 1, list: 'Spiegel 1', sinceLabel: 'zondag 6 december, 20:00' }),
  'weekly, several': mailWeeklyCount({ total: 7, list: 'Hart van glas 4, Wat een liefde 3', sinceLabel: 'zondag 29 november, 20:00' }),
  confirmation: mailContactConfirmation(),
  'contact, question': mailContactMarielle({ name: 'Anna', email: 'anna@voorbeeld.example', subject: 'question', message: 'Hallo\nTweede regel & <b>meer</b>', booking: {}, newsletter: false }),
  'contact, question, newsletter': mailContactMarielle({ name: 'Anna', email: 'anna@voorbeeld.example', subject: 'question', message: 'Hallo', booking: {}, newsletter: true }),
  'contact, booking, all fields': mailContactMarielle({ name: 'Bram', email: 'bram@voorbeeld.example', subject: 'booking', message: 'Graag een offerte', booking: BOOKING, newsletter: true }),
  'contact, booking, some fields': mailContactMarielle({ name: 'Bram\nde Vries', email: 'bram@voorbeeld.example', subject: 'booking', message: 'Hallo', booking: { place: 'Zwolle', budget: '' }, newsletter: false }),
}

// Made on the code before the texts moved to texts/mails.yml (the mails of #264)
const EXPECTED = {
  'visitor, name, no newsletter': '140c457a9ca95833',
  'visitor, name, newsletter': '59a7bbae4561aefa',
  'visitor, no name': '7cf8c8d3df3b56f5',
  'visitor, address as name': 'b484dc2e4e38d639',
  'visitor, html in name and title': '92f7de4b802fcb0f',
  'weekly, one': '6c6b4efa619ad9f7',
  'weekly, several': '55beea83bfdd95f1',
  confirmation: '303cfcc42c4296fb',
  'contact, question': 'b72b2fef915af625',
  'contact, question, newsletter': 'e2cd3cd215dc2ae4',
  'contact, booking, all fields': 'c194a39b6d8ebcbe',
  'contact, booking, some fields': 'd9eff86b4839f95f',
}

const hash = (mail) => createHash('sha256').update(JSON.stringify({ subject: mail.subject, text: mail.text, html: mail.html })).digest('hex').slice(0, 16)

describe('the checksum of the mails', () => {
  test('every mail for fixed input is the same as before', () => {
    const got = Object.fromEntries(Object.entries(MAILS).map(([name, mail]) => [name, hash(mail)]))
    assert.deepEqual(got, EXPECTED, `new hashes:\n${JSON.stringify(got, null, 2)}`)
  })
})
