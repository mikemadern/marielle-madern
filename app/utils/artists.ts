// Who made a track, for the data for search engines (MusicRecording.byArtist): always Mariëlle (the Person `/#identity` of the site) and,
// for a collaboration, the second artist by name only (`coArtist` in the track file): no link and no other data. The second Person is
// written in the MusicRecording itself, not as a node of its own, so the page keeps its one Person.
export function byArtist(site: string, coArtist?: string) {
  const mariëlle = { '@id': `${site}/#identity` }
  return coArtist ? [mariëlle, { '@type': 'Person', name: coArtist }] : mariëlle
}
