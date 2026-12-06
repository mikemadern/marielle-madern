// A click on a link that points to the page you are already on (the footer link 'Privacy' on /privacy/). The router does nothing then,
// so without help the click seems dead. The page scrolls to the top instead (smooth only without 'reduced motion', see
// scrollToTopOfPage) and the focus moves to the heading.
interface ClickLike {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

// '/privacy' and '/privacy/' are the same page
const clean = (path: string) => path.replace(/\/+$/, '') || '/'

// Only a plain click with the main button on a link to the current page. A click with a key held (new tab, new window) is left alone.
// `defaultPrevented` is not checked: the router has already called preventDefault for a plain click by the time this runs.
export function isSamePageClick(event: ClickLike, currentPath: string, target: string): boolean {
  if (event.button !== 0) return false
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  return clean(currentPath) === clean(target)
}

// Smooth only for those who do not ask for reduced motion; otherwise at once
export function scrollBehaviorFor(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? 'auto' : 'smooth'
}

// Scrolls to the top and puts the focus on the h1 (or, without an h1, on the skip target of the page). `preventScroll` because
// the scrolling is done here, and a focus that scrolls by itself would jump before the smooth scroll starts.
export function scrollToTopOfPage(doc: Document = document, win: Window = window) {
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)').matches
  win.scrollTo({ top: 0, left: 0, behavior: scrollBehaviorFor(reduced) })
  const target = doc.querySelector<HTMLElement>('main h1') ?? doc.getElementById('main-content')
  if (!target) return
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
}
