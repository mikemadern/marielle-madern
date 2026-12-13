// The logic of the video in the header, apart from the page so that it can be tested (tests/hero-video.test.mjs).
//
// What matters on a phone (iOS Safari first): a video that was asked to play is not a video that plays. After play() the video is `paused: false`
// at once, but with a slow or stalled file or a refused autoplay nothing moves. So the state of the button follows what really happens (the event
// `playing`), and a tap on a video that is not really playing starts it again instead of pausing it.
import { labels as T } from '../texts-generated/labels.ts'

export const VIDEO_SRC = '/video/hero.mp4'

export interface HeroState {
  // The page has tried to start the video (or the visitor has started it with the button)
  started: boolean
  // The visitor paused the video with the button
  userPaused: boolean
  // The visitor has a preference for reduced motion (then the video never starts by itself)
  lessMotion: boolean
  // The video is really playing now (the event `playing` came and it was not paused since)
  playing: boolean
  // The page is not visible
  hidden: boolean
}

// Should the video be started again now that the page is back (visible again, shown again from the back/forward cache, resumed after being frozen)?
// Only if it was started before, the visitor did not pause it, there is no preference for reduced motion, and it is not really playing now (the browser
// paused it, or it never got going). Asking a video that already plays to play is harmless.
export const shouldResumeHero = (s: HeroState): boolean =>
  s.started && !s.userPaused && !s.lessMotion && !s.playing && !s.hidden

// What a tap on the button does: pause a video that really plays, start (again) one that does not.
export const tapAction = (playing: boolean): 'pause' | 'play' => (playing ? 'pause' : 'play')

// Does a tap that starts the video have to load it again (`load()`)? Without a source yet it needs the source (the caller sets it); with a source that
// has failed or has stalled without any data it needs a fresh request.
export const needsReload = (v: {
  readyState: number
  networkState: number
  failed: boolean
  stalled: boolean
}): boolean => v.readyState === 0 && (v.failed || v.stalled || v.networkState === 3)

// After the first start: if nothing plays after this time, try once more with a fresh request (once, and not while the visitor paused it or the page is hidden)
export const RETRY_AFTER_MS = 6000
export const shouldRetryStart = (s: {
  playing: boolean
  userPaused: boolean
  hidden: boolean
  retried: boolean
}): boolean => !s.playing && !s.userPaused && !s.hidden && !s.retried

// The label of the button follows what really happens
export const heroLabel = (playing: boolean): string => (playing ? T.heroPause : T.heroPlay)

// Autoplay that the browser refused (NotAllowedError) is tried again at the first touch or key press of the visitor: that is a user action. These are the events that
// count as one; a touch on the button itself is left to the button.
export const GESTURE_EVENTS = ['touchend', 'pointerup', 'click', 'keydown'] as const
