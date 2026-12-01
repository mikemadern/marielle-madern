// When does the page scroll smoothly? Only at a jump to an anchor on the same page (a click on 'Bladmuziek van dit nummer').
// A route change, the back button and the skip link 'Ga naar de inhoud' jump directly (the skip link: only the browser scrolls), even if `html` has `scroll-behavior: smooth`
// (app/assets/css/base.css): otherwise every new page would glide up from the old place.
export interface ScrollPosition {
  el?: string | Element
  top?: number
  left?: number
  behavior?: ScrollBehavior
}

interface Place {
  path: string
  hash: string
}

export function scrollPosition(
  position: ScrollPosition | false | null | undefined,
  to: Place,
  from: Place,
  saved: unknown,
): ScrollPosition | false | null | undefined {
  if (!position || typeof position !== 'object') return position
  // The skip link is a plain link: the browser has already jumped to the content. A second jump by the router could land a few pixels off.
  if (to.hash === '#main-content' && !saved) return false
  const samePage = to.path.replace(/\/$/, '') === from.path.replace(/\/$/, '')
  const smooth = Boolean(position.el) && samePage && !saved
  return smooth ? position : { ...position, behavior: 'instant' }
}
