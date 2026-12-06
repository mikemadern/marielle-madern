// Tests of the check for the author line of a song text (app/utils/author-line.ts).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { authorLineProblem } from '../app/utils/author-line.ts'

const text = 'Eerste regel\n\nTweede regel'

describe('authorLineProblem', () => {
  test('the right form as the last line is fine', () => {
    assert.equal(authorLineProblem(`${text}\n\n*© Adam Dekker*`), undefined)
    assert.equal(authorLineProblem(`${text}\n\n*© Adam Dekker*\n`), undefined)
  })

  test('no author line at all is allowed (a track without an author)', () => {
    assert.equal(authorLineProblem(text), undefined)
  })

  test('a double asterisk, a missing space or a missing asterisk is reported', () => {
    for (const line of ['*© Adam Dekker**', '**© Adam Dekker*', '*©Adam Dekker*', '© Adam Dekker', '*© Adam Dekker', '*©  *'])
      assert.ok(authorLineProblem(`${text}\n\n${line}`), line)
  })

  test('a © line that is not the last line, or a second one, is reported', () => {
    assert.match(authorLineProblem(`*© Adam Dekker*\n\n${text}`) ?? '', /last line/)
    assert.match(authorLineProblem(`${text}\n\n*© A*\n\n*© B*`) ?? '', /more than one/)
  })
})
