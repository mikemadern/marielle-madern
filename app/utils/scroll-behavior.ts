// Wanneer scrollt de pagina vloeiend? Alleen bij een sprong naar een anker op dezelfde pagina (een klik op 'Bladmuziek van dit nummer').
// Een routewissel, de terugknop en de skip-link 'Ga naar de inhoud' springen direct (de skip-link: alleen de browser scrolt), ook als `html` `scroll-behavior: smooth` heeft
// (app/assets/css/base.css): anders zou elke nieuwe pagina vanaf de oude plek naar boven glijden.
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
