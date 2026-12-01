import { isoDuration } from './iso-duration'

// Eén plek voor de schema.org-gegevens van een nummer, voor de nummerpagina en voor het uitgelichte nummer
// op de homepage. Alleen gegevens uit de content: geen uitgavedatum, geen origineel nummer en geen liedtekst,
// want die zijn nog niet bevestigd. De EP staat erin als het nummer in content/uitgaven staat.
interface TrackForSchema {
  path: string
  title: string
  duration: string
  cover: { src: string }
  spotify: string
  youtube: string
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
    byArtist: { '@id': `${site}/#identity` },
    sameAs: [
      `https://open.spotify.com/track/${nummer.spotify}`,
      `https://www.youtube.com/watch?v=${nummer.youtube}`,
    ],
    ...(release?.tracks.includes(slug)
      ? { inAlbum: { '@type': 'MusicAlbum', name: release.title, url: `${site}/bestel-de-ep/` } }
      : {}),
  }
}
