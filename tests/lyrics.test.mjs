// Tests of the lyrics format (app/utils/lyrics.ts).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { lyricLines, lyricsProblem } from '../app/utils/lyrics.ts'

describe('lyricLines', () => {
  test('*the line* is an italic line, the other lines stay as they are', () => {
    assert.deepEqual(lyricLines('Gewone regel\n*Refrein regel*\n*© Adam Dekker*'), [
      { text: 'Gewone regel', italic: false },
      { text: 'Refrein regel', italic: true },
      { text: '© Adam Dekker', italic: true },
    ])
  })

  test('the words of the italic line keep their punctuation and inner spaces', () => {
    assert.deepEqual(lyricLines('*Zal ik, m’n Heer, zoeken?*'), [
      { text: 'Zal ik, m’n Heer, zoeken?', italic: true },
    ])
  })
})

describe('lyricsProblem', () => {
  test('lines without asterisks and whole italic lines are fine', () => {
    assert.equal(lyricsProblem('Eerste\n\n*Refrein*\n*Nog een*\n\n*© A. B.*'), undefined)
  })

  test('an asterisk anywhere else is reported: double, lone, open, closed, inside a word, spaces', () => {
    for (const line of ['**Dubbel**', '*', '* *', '*Open', 'Dicht*', 'ster**ker', 'a *b* c', '* tekst*', '*tekst *x']) {
      assert.ok(lyricsProblem(`Eerste\n${line}`), line)
    }
  })

  test('the message names the line', () => {
    assert.match(lyricsProblem('*Open') ?? '', /\*Open/)
  })
})
