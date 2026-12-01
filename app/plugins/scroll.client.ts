// The scrolling after a navigation: smooth only to an anchor on the same page, otherwise direct (see app/utils/scroll-behavior.ts).
// The default of Nuxt stays the base; this plugin only sets `behavior: 'instant'` where smooth scrolling does not belong.
// At the first navigation Nuxt puts its own `scrollBehavior` in place of the function that is there now: that is why every
// call wraps the function that is there then again.
import { scrollPosition, type ScrollPosition } from '~/utils/scroll-behavior'

type ScrollBehaviorFn = NonNullable<ReturnType<typeof useRouter>['options']['scrollBehavior']>

export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter()
  const mine = new WeakSet<ScrollBehaviorFn>()
  const wrap = (original: ScrollBehaviorFn): ScrollBehaviorFn => {
    const wrapped: ScrollBehaviorFn = async (to, from, saved) => {
      const position = (await original(to, from, saved)) as ScrollPosition | false | undefined
      const current = router.options.scrollBehavior
      if (current && !mine.has(current)) router.options.scrollBehavior = wrap(current)
      return scrollPosition(position, to, from, saved) as never
    }
    mine.add(wrapped)
    return wrapped
  }
  // smooth scrolling is only on after loading: the jump to an anchor when opening an address is direct (see base.css)
  nuxtApp.hook('app:mounted', () => document.documentElement.classList.add('smooth-scroll'))
  if (router.options.scrollBehavior)
    router.options.scrollBehavior = wrap(router.options.scrollBehavior)
})
