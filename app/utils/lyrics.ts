// The lyrics of a track (`lyrics` in a track file): verses separated by a blank line, a line break after every line. A line of the
// refrain is written as `*the line*` (one asterisk on each side) and is shown in italics. The same goes for the author line `*© name*`.
// No other asterisk belongs in the lyrics; lyricsProblem (used by scripts/check.mjs) reports it, so no literal `*` can end up on a page.
export interface LyricLine {
  text: string
  italic: boolean
}

const ITALIC_LINE = /^\*([^*\s][^*]*)\*$/

// One verse as lines, for the page: `*text*` becomes an italic line, the rest stays as it is
export function lyricLines(verse: string): LyricLine[] {
  return verse.split('\n').map((raw) => {
    const line = raw.trim()
    const m = line.match(ITALIC_LINE)
    return m ? { text: m[1]!.trim(), italic: true } : { text: line, italic: false }
  })
}

// A message for the first line that has an asterisk in the wrong place, or undefined when the lyrics are right
export function lyricsProblem(lyrics: string): string | undefined {
  for (const raw of lyrics.split('\n')) {
    const line = raw.trim()
    if (line.includes('*') && !ITALIC_LINE.test(line))
      return `the line ${JSON.stringify(line)} has an asterisk in the wrong place: use *the whole line* or no asterisk`
  }
  return undefined
}
