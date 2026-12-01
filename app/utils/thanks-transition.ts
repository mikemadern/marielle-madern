// The step from a form page to its thank-you page (a transition inside the app, with the state in history.state: see
// app/thanks-texts.ts). A form page is long and the thank-you page is short, so when the answer of the Worker comes later than about
// 0.5 seconds after the click (Turnstile, Resend and D1 are not always quicker), Chrome counts the swap as a layout shift of the form
// page: CLS 0.3 to 1.0 measured at 0.7 s. Whatever is hidden (`visibility: hidden`) does not count, so the whole page is hidden for
// the moment of the swap (class `is-swapping`, base.css) and shown again as soon as the new page is in the document. That takes
// a few tens of milliseconds, with the thank-you page already fetched (the form does that when it is used).
import type { ThanksState } from '~/thanks-texts'

const SWAPPING = 'is-swapping'

// Gives true when the visitor is now on the thank-you page. On a failed navigation or an error it gives false (the form then shows its
// inline confirmation) and the page is shown again. The hidden state never lasts longer than 3 seconds.
export async function goToThanksPage(path: string, state: ThanksState): Promise<boolean> {
  const html = document.documentElement
  html.classList.add(SWAPPING)
  const safety = setTimeout(() => html.classList.remove(SWAPPING), 3000)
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
