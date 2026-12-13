<script setup lang="ts">
import { site as T } from '~/texts.generated'

const open = ref(false)
const route = useRoute()

// The menu closes again after choosing a page
watch(
  () => route.path,
  () => {
    open.value = false
  },
)

// Escape closes the menu and puts the focus back on the menu button
const menuButton = ref<HTMLButtonElement | null>(null)
function atKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !open.value) return
  open.value = false
  menuButton.value?.focus()
}

// A tap outside the menu closes it too. composedPath and not event.target: Vue swaps the icon in the button on a
// click, after which the clicked element is already out of the page and the menu would close again at once.
const menu = ref<HTMLElement | null>(null)
function atClick(e: MouseEvent) {
  if (!open.value) return
  const path = e.composedPath()
  if (!path.includes(menu.value as EventTarget) && !path.includes(menuButton.value as EventTarget)) open.value = false
}
onMounted(() => {
  document.addEventListener('keydown', atKey)
  document.addEventListener('click', atClick)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', atKey)
  document.removeEventListener('click', atClick)
})

const links = [
  { to: '/over-mij/', text: T.navAbout },
  { to: '/over-de-muziek/', text: T.navMusic },
  { to: '/contact/', text: T.navContact },
]

// A track page (/over-de-muziek/<track>/) belongs to 'Over de muziek': the router sees the overview page and a
// track page as separate pages and sets no router-link-active there, so we decide it ourselves on the path. 'page'
// on the page itself, 'true' on the item that the page belongs to. Other pages (also the 404) give nothing.
function current(to: string): 'page' | 'true' | undefined {
  const path = route.path.endsWith('/') ? route.path : `${route.path}/`
  if (path === to) return 'page'
  return path.startsWith(to) ? 'true' : undefined
}
</script>

<template>
  <header class="site-header">
    <div class="site-header__inside">
      <NuxtLink to="/" class="site-header__logo" :aria-label="T.homeLink">
        <img src="/logo/mariellemadern-logo-donker.svg" alt="" width="175" height="45" />
      </NuxtLink>

      <button
        ref="menuButton"
        type="button"
        class="site-header__button"
        :aria-expanded="open"
        aria-controls="main-menu"
        @click="open = !open"
      >
        <span class="visually-hidden">{{ T.menuButton }}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="site-header__icon">
          <path
            v-if="!open"
            d="M3 6h18M3 12h18M3 18h18"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            fill="none"
          />
          <path
            v-else
            d="M5 5l14 14M19 5L5 19"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            fill="none"
          />
        </svg>
      </button>

      <nav
        id="main-menu"
        ref="menu"
        :class="['site-header__menu', open && 'site-header__menu--open']"
        :aria-label="T.mainMenu"
      >
        <ul>
          <li v-for="link in links" :key="link.to">
            <NuxtLink :to="link.to" :aria-current="current(link.to)">{{ link.text }}</NuxtLink>
          </li>
        </ul>
      </nav>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: relative;
  z-index: 2;
  block-size: var(--heading-height);
  /* Plain white, so that the leaf drawing behind the menu never affects the contrast of the menu text */
  background: var(--background);
}

.site-header__inside {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  inline-size: min(100% - 2.5rem, 58.75rem);
  block-size: 100%;
  margin-inline: auto;
}

.site-header__logo {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
}

.site-header__button {
  display: none;
  align-items: center;
  justify-content: center;
  inline-size: var(--target-min);
  block-size: var(--target-min);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  cursor: pointer;
}

/* Pressed: a cream fill over the whole touch area */
.site-header__button {
  transition: background-color 100ms;
}

.site-header__button:active {
  background: var(--color-cream);
}

.site-header__icon {
  inline-size: 1.75rem;
  block-size: 1.75rem;
}

.site-header__menu ul {
  display: flex;
  gap: 1.15rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.site-header__menu a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
  color: var(--text);
  font-weight: 400;
  /* The line is always there but transparent: under the mouse it fades in, and nothing moves */
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 0.3em;
  transition:
    color var(--duration-hover) var(--ease-hover),
    text-decoration-color var(--duration-hover) var(--ease-hover);
}

@media (hover: hover) {
  .site-header__menu a:hover {
    text-decoration-color: currentcolor;
  }
}

/* The current page in gold, with a thin gold line below it (proposal of the Designer): not only the color
   but also the line shows where you are. Gold text reaches 4.89:1 on white, the original gold 2.40:1.
   aria-current="true" is on the item that a track page belongs to. */
.site-header__menu a[aria-current] {
  color: var(--color-gold-text);
  text-decoration: underline;
  text-decoration-color: var(--color-gold-text);
  text-decoration-thickness: 2px;
  text-underline-offset: 0.3em;
}

@media (max-width: 47.9375rem) {
  .site-header {
    block-size: 5.1875rem;
  }

  .site-header__button {
    display: inline-flex;
  }

  /* The menu is always present and becomes visible with visibility and opacity (instead of display), so that it can
     transition. visibility: hidden keeps the links unreachable with Tab and screen reader as long as the menu is closed. */
  .site-header__menu {
    display: block;
    visibility: hidden;
    opacity: 0;
    position: absolute;
    inset-block-start: 100%;
    inset-inline: -1.25rem;
    padding: 0.5rem 1.25rem 1rem;
    background: var(--color-white);
    box-shadow: 0 0.75rem 1.5rem rgb(65 66 60 / 0.12);
  }

  .site-header__menu--open {
    visibility: visible;
    opacity: 1;
  }

  /* Opening 150 ms (ease-out): opacity 0 to 1, 8 px down to its place. Closing 100 ms (ease-in): the other way round.
     Whoever has set 'reduced motion' gets no transition: the menu appears and disappears at once, as before. */
  @media (prefers-reduced-motion: no-preference) {
    .site-header__menu {
      translate: 0 -0.5rem;
      transition:
        opacity 100ms ease-in,
        translate 100ms ease-in,
        visibility 0s linear 100ms;
    }

    .site-header__menu--open {
      translate: 0 0;
      transition:
        opacity 150ms ease-out,
        translate 150ms ease-out,
        visibility 0s;
    }
  }

  .site-header__menu ul {
    flex-direction: column;
    gap: 0;
  }
}

/* Pressed: deep terracotta (4.89:1 on white) and underlined, at once (100 ms) */
.site-header__menu a:active {
  color: var(--color-terracotta-deep);
  text-decoration: underline;
  text-underline-offset: 0.3em;
  transition-duration: 100ms;
}
</style>
