import { byArtist } from './artists'
import { isoDuration } from './iso-duration'
import { trackVideo } from './track-video'

// One place for the schema.org data of a track, for the track page and for the featured track
// on the home page. Only data from the content: no release date, no original track and no lyrics,
// because those are not confirmed yet. The EP is in it if the track is in content/releases.
interface TrackForSchema {
  path: string
  title: string
  duration: string
  cover: { src: string }
  spotify: string
  youtube: string
  videoStill: string
  videoPublished: string
  cardLine: string
  appleMusic: string
  coArtist?: string
}

export function trackSchema(
  site: string,
  nummer: TrackForSchema,
  release?: { title: string; tracks: string[] } | null,
) {
  const url = `${site}${nummer.path}/`
  const slug = nummer.path.split('/').pop() ?? ''
  const cover = nummer.cover.src.replace(/^\//, '').replace(/\.[^./]+$/, '')
  return {
    '@id': `${url}#nummer`,
    name: nummer.title,
    url,
    inLanguage: 'nl',
    duration: isoDuration(nummer.duration),
    image: `${site}/afbeeldingen/${cover}-600.webp`,
    byArtist: byArtist(site, nummer.coArtist),
    sameAs: [
      `https://open.spotify.com/track/${nummer.spotify}`,
      `https://www.youtube.com/watch?v=${nummer.youtube}`,
      nummer.appleMusic,
    ],
    // The YouTube video that is on the page (VideoPlayer): on the track page and, for the featured track, on the home page
    video: trackVideo(site, nummer, isoDuration(nummer.duration)),
    ...(release?.tracks.includes(slug)
      ? { inAlbum: { '@type': 'MusicAlbum', name: release.title, url: `${site}/bestel-de-ep/` } }
      : {}),
  }
}
