// The step from a form page to its thank-you page (a transition inside the app, with the state in history.state: see
// app/thanks-texts.ts). A form page is long and the thank-you page is short, so when the answer of the Worker comes later than about
// 0.5 seconds after the click (Turnstile, Resend and D1 are not always quicker), Chrome counts the swap as a layout shift of the form
// page: CLS 0.3 to 1.0 measured at 0.7 s. Whatever is hidden (`visibility: hidden`) does not count, so the content and the footer are
// hidden for the moment of the swap (class `is-swapping`, base.css; the header bar does not move and stays) and shown again as soon
// as the new page is in the document.
//
// That moment must be short, so the swap only starts when everything the thank-you page needs is here: its component (the chunk) and
// its data (the payload). The form fetches both as soon as it is used (prepareThanksPage). If they are not here within 2 seconds after
// the answer, the visitor is NOT sent to the page (a page that cannot load would reload the app and lose the state, and the visitor
// would see 'nothing sent' after a message that was sent): the form shows its own confirmation, as it did before.
import type { ThanksState } from '~/thanks-texts'

const SWAPPING = 'is-swapping'
const WAIT = 2000
const prepared = new Map<string, Promise<boolean>>()

// Loads the chunk(s) of the page of this address. Unlike preloadRouteComponents of Nuxt this does not swallow a failure: a chunk that
// does not load must be known here, because then the visitor is not sent to the page.
function loadChunk(path: string): Promise<unknown> {
  const { matched } = useRouter().resolve(path)
  if (!matched.length) return Promise.reject(new Error(`no page for ${path}`))
  return Promise.all(
    matched.map((route) => {
      const component = route.components?.default
      return typeof component === 'function' ? Promise.resolve((component as () => unknown)()) : undefined
    }),
  )
}

// Fetches the chunk and the payload of a thank-you page in advance. Gives true when both are here; the answer is kept per page, so
// calling it again (on every focus in the form) costs nothing. A failure is not kept: the next focus tries again.
export function prepareThanksPage(path: string): Promise<boolean> {
  const known = prepared.get(path)
  if (known) return known
  const promise = Promise.all([loadChunk(path), preloadPayload(path)]).then(
    () => true,
    () => {
      prepared.delete(path)
      return false
    },
  )
  prepared.set(path, promise)
  return promise
}

// Gives true when the visitor is now on the thank-you page. When the page is not ready, the navigation fails or an error occurs it
// gives false (the form then shows its inline confirmation) and the page is shown again. If the navigation itself takes more than
// 10 seconds the page is shown again anyway: a page that stays hidden is worse than a shift.
export async function goToThanksPage(path: string, state: ThanksState): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const ready = await Promise.race([
    prepareThanksPage(path),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), WAIT)
    }),
  ])
  clearTimeout(timer)
  if (!ready) return false
  const html = document.documentElement
  html.classList.add(SWAPPING)
  const safety = setTimeout(() => html.classList.remove(SWAPPING), 10000)
  try {
    const failure = await navigateTo({ path, state: { ...state } })
    if (failure !== undefined) return false
    // The new page is made after the next tick; show it in the frame in which it is drawn for the first time
    await nextTick()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    // The page is shown again first: a hidden element cannot take the focus. The heading gets it (ThanksPage.vue makes it focusable), so
    // that a screen reader reads it and Tab starts at the content.
    html.classList.remove(SWAPPING)
    document.querySelector<HTMLElement>('.thanks h1')?.focus({ preventScroll: true })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(safety)
    html.classList.remove(SWAPPING)
  }
}
