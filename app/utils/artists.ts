// Who made a track, for the data for search engines (MusicRecording.byArtist): always Mariëlle (the Person `/#identity` of the site) and,
// for a collaboration, the second artist by name only (`coArtist` in the track file): no link and no other data. The second Person is
// written in the MusicRecording itself, not as a node of its own, so the page keeps its one Person.
export function byArtist(site: string, coArtist?: string) {
  const mariëlle = { '@id': `${site}/#identity` }
  return coArtist ? [mariëlle, { '@type': 'Person', name: coArtist }] : mariëlle
}

// The problem with the name of a second artist (`coArtist`), or undefined when it is right: a short plain name, no marks, no
// e-mail address, no long dash, no line break. It ends up in the data for search engines, on the card and on the page.
export function coArtistProblem(name: unknown): string | undefined {
  if (typeof name !== 'string' || !name.trim()) return 'coArtist must be a name'
  if (name !== name.trim() || / {2,}/.test(name)) return 'coArtist has a space at the start or end or a double space'
  if ([...name].length > 60) return 'coArtist is longer than 60 characters'
  if (/[*[\]()<>@|{}\n\r\t]/.test(name)) return 'coArtist has a character that does not belong in a name (a mark, a bracket, @, |, a line break)'
  if (name.includes(String.fromCharCode(0x2014))) return 'coArtist has a long dash (em dash)'
  if (/TE BEVESTIGEN/.test(name)) return "coArtist still has 'TE BEVESTIGEN'"
  return undefined
}

// The card line of a collaboration is 'Samen met {coArtist}.' (decision of the owner, 2026-12-12), and no other track starts its card line
// with those words. Returns the problem, or undefined when it is right.
export function cardLineProblem(cardLine: unknown, coArtist?: string): string | undefined {
  if (typeof cardLine !== 'string') return undefined
  if (coArtist) {
    const want = `Samen met ${coArtist}.`
    return cardLine === want ? undefined : `cardLine of a track with a coArtist must be "${want}", it is "${cardLine}"`
  }
  return cardLine.startsWith('Samen met ') ? 'cardLine starts with "Samen met " but the track has no coArtist' : undefined
}
