// Should the video in the header be started again now that the page is back (visible again, shown again from the back/forward cache,
// or resumed after being frozen)? Only if it was started before, the visitor did not pause it, the visitor has no preference for reduced
// motion, it is paused now (the browser paused it) and the page is not hidden.
export interface HeroState {
  started: boolean
  userPaused: boolean
  lessMotion: boolean
  paused: boolean
  hidden: boolean
}

export const shouldResumeHero = (s: HeroState): boolean =>
  s.started && !s.userPaused && !s.lessMotion && s.paused && !s.hidden
