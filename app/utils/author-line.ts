// The author line of a song text: the last line of `lyrics` in a track file, in the form `*© name*` (one asterisk on each side,
// which makes it italic). A track without an author may have no line at all; a line with a © in it must have the right form.
const AUTHOR_LINE = /^\*© [^*\s][^*]*\*$/

// A message for a wrong author line, or undefined when it is right or absent. `lyrics` is the text as the page gets it.
export function authorLineProblem(lyrics: string): string | undefined {
  const lines = lyrics.trim().split('\n').map((l) => l.trim())
  const last = lines[lines.length - 1] ?? ''
  const withCopyright = lines.filter((l) => l.includes('©'))
  if (!withCopyright.length) return undefined
  if (withCopyright.length > 1) return 'more than one line with a © in the lyrics'
  if (last !== withCopyright[0]) return 'the line with © must be the last line of the lyrics'
  if (!AUTHOR_LINE.test(last)) return `the author line must look like *© name*, not ${last}`
  return undefined
}
