// The schema.org VideoObject of the YouTube video of a track: the video that the VideoPlayer shows on the track page and, for the
// featured track, on the home page. Google asks for name, thumbnailUrl, uploadDate and (for an embedded video) embedUrl. Nothing
// here loads YouTube: the player still waits for a click. No imports, so that scripts/check.mjs and the tests can use it directly.

// The moment the video came out on YouTube (`videoPublished` in content/tracks): date, time and time zone, for example
// 2025-06-18T00:00:50+02:00
export const VIDEO_PUBLISHED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/

// The still of the video in its largest size (made by scripts/images.mjs): /videos/spiegel.webp becomes /afbeeldingen/videos/spiegel-1280.webp
export const videoThumbnail = (videoStill: string) =>
  `/afbeeldingen/${videoStill.replace(/^\//, '').replace(/\.[^./]+$/, '')}-1280.webp`

export interface TrackForVideo {
  path: string
  title: string
  cardLine: string
  videoStill: string
  videoPublished: string
  youtube: string
}

// `duration` is the ISO 8601 duration of the track (PT4M0S): the videos are as long as the tracks, within a second
export function trackVideo(site: string, nummer: TrackForVideo, duration: string) {
  return {
    '@type': 'VideoObject',
    '@id': `${site}${nummer.path}/#video`,
    name: nummer.title,
    // The line of the track on its card on the home page, where the same video is
    description: nummer.cardLine,
    thumbnailUrl: `${site}${videoThumbnail(nummer.videoStill)}`,
    uploadDate: nummer.videoPublished,
    duration,
    // The player address without cookies, the same one the VideoPlayer loads after a click
    embedUrl: `https://www.youtube-nocookie.com/embed/${nummer.youtube}`,
    inLanguage: 'nl',
  }
}
