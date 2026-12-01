// Het scrollen na een navigatie: vloeiend alleen naar een anker op dezelfde pagina, anders direct (zie app/utils/scroll-behavior.ts).
// De standaard van Nuxt blijft de basis; deze plugin zet alleen `behavior: 'instant'` waar vloeiend scrollen niet hoort.
// Nuxt zet bij de eerste navigatie zijn eigen `scrollBehavior` in de plaats van de functie die er nu staat: daarom pakt elke
// aanroep de functie die er dan staat opnieuw in.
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
  // vloeiend scrollen staat pas aan na het laden: de sprong naar een anker bij het openen van een adres is direct (zie base.css)
  nuxtApp.hook('app:mounted', () => document.documentElement.classList.add('smooth-scroll'))
  if (router.options.scrollBehavior)
    router.options.scrollBehavior = wrap(router.options.scrollBehavior)
})
