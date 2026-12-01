<script setup lang="ts">
const open = ref(false)
const route = useRoute()

// Het menu klapt weer dicht na het kiezen van een pagina
watch(
  () => route.path,
  () => {
    open.value = false
  },
)

// Escape sluit het menu en zet de focus terug op de menuknop
const menuButton = ref<HTMLButtonElement | null>(null)
function atKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !open.value) return
  open.value = false
  menuButton.value?.focus()
}

// Een tik buiten het menu sluit het ook. composedPath en niet event.target: Vue wisselt het icoon in de knop bij een
// klik, waarna het aangeklikte element al uit de pagina is en het menu meteen weer zou sluiten.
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
  { to: '/over-mij/', tekst: 'Over mij' },
  { to: '/over-de-muziek/', tekst: 'Over de muziek' },
  { to: '/contact/', tekst: 'Contact' },
]

// Een nummerpagina (/over-de-muziek/<nummer>/) hoort bij 'Over de muziek': de router ziet de overzichtspagina en een
// nummerpagina als losse pagina's en zet daar geen router-link-active, dus bepalen we het zelf op het pad. 'page'
// op de pagina zelf, 'true' op het onderdeel waar de pagina bij hoort. Andere pagina's (ook de 404) geven niets.
function current(to: string): 'page' | 'true' | undefined {
  const path = route.path.endsWith('/') ? route.path : `${route.path}/`
  if (path === to) return 'page'
  return path.startsWith(to) ? 'true' : undefined
}
</script>

<template>
  <header class="site-header">
    <div class="site-header__inside">
      <NuxtLink to="/" class="site-header__logo" aria-label="Mariëlle Madern, naar de homepage">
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
        <span class="visually-hidden">Menu</span>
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
        aria-label="Hoofdmenu"
      >
        <ul>
          <li v-for="link in links" :key="link.to">
            <NuxtLink :to="link.to" :aria-current="current(link.to)">{{ link.tekst }}</NuxtLink>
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
  /* Effen wit, zodat de bladtekening achter het menu nooit het contrast van de menutekst beinvloedt */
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

/* Ingedrukt: een crème vlak over het hele tikvlak */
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
  text-decoration: none;
  transition: color 100ms;
}

.site-header__menu a:hover {
  text-decoration: underline;
  text-underline-offset: 0.3em;
}

/* De huidige pagina in goud, met een dunne gouden streep eronder (voorstel van de Designer): niet alleen de kleur
   maar ook de streep laat zien waar je bent. Goud tekst haalt 4,89:1 op wit, het oorspronkelijke goud 2,40:1.
   aria-current="true" staat op het onderdeel waar een nummerpagina bij hoort. */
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

  /* Het menu is altijd aanwezig en wordt zichtbaar met visibility en opacity (in plaats van display), zodat het kan
     overgaan. visibility: hidden houdt de links onbereikbaar met Tab en schermlezer zolang het menu dicht is. */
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

  /* Openen 150 ms (ease-out): doorzichtigheid 0 naar 1, 8 px omlaag naar zijn plek. Sluiten 100 ms (ease-in): omgekeerd.
     Wie 'minder beweging' heeft ingesteld, krijgt geen overgang: het menu verschijnt en verdwijnt direct, zoals voorheen. */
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

/* Ingedrukt: terracotta diep (4,89:1 op wit) en onderstreept */
.site-header__menu a:active {
  color: var(--color-terracotta-deep);
  text-decoration: underline;
  text-underline-offset: 0.3em;
}
</style>
