// The order of the tracks on the home page (the cards and the JSON-LD list) and in the footer: by the day the track came out on Spotify
// (`released` in the file of the track, YYYY-MM-DD), the newest first; with the same day the higher `order` first. The same
// function is used by the build checks, so a list in the page and in the structured data cannot differ.
// Over de muziek and the previous/next links of a track page keep their own order (see app/utils/track-order.ts).
export interface Releasable {
  path: string
  order: number
  released?: Date | string | null
}

// The day as a number (milliseconds, UTC); NaN when it is missing or not a date
export function releaseTime(value: Date | string | null | undefined): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return Number.NaN
  return Date.parse(value.slice(0, 10))
}

// All tracks, the newest first. A track without a valid date goes last (the content check refuses that).
export function sortByRelease<T extends Releasable>(tracks: T[]): T[] {
  const time = (t: T) => {
    const x = releaseTime(t.released)
    return Number.isNaN(x) ? Number.NEGATIVE_INFINITY : x
  }
  return [...tracks].sort((a, b) => time(b) - time(a) || b.order - a.order)
}

// The tracks of a list (file names without .md; a name that does not exist is skipped) in the order of the release day
export function listByRelease<T extends Releasable>(slugs: string[], tracks: T[]): T[] {
  const chosen = slugs.flatMap((slug) => {
    const n = tracks.find((x) => x.path.endsWith(`/${slug}`))
    return n ? [n] : []
  })
  return sortByRelease(chosen)
}
