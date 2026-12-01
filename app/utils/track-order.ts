// De volgorde van de nummers zoals op Over de muziek: eerst de EP in de volgorde van de cd (content/uitgaven),
// daarna de singles, de nieuwste (hoogste volgorde) eerst.
interface TrackOrder {
  path: string
  release: string
  order: number
}

export function trackOrder<T extends TrackOrder>(tracks: T[], epTracks: string[]): T[] {
  const ep = epTracks.flatMap((slug) => {
    const n = tracks.find((x) => x.path.endsWith(`/${slug}`))
    return n ? [n] : []
  })
  const singles = tracks.filter((n) => n.release === 'single').sort((a, b) => b.order - a.order)
  return [...ep, ...singles]
}
