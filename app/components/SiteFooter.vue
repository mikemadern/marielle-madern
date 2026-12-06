<script setup lang="ts">
import { channels } from '~/data/channels'

// The heading and the line of the strip 'Nieuwsbrief' (design/teksten-nieuwsbrief.md, section 1). They are here and not in
// newsletter-texts.ts: the footer is on every page and must not pull in code of the form (the texts of the
// form only load along when the form comes into view).
// The strip is not shown on the thank-you page after signing up (page meta hideNewsletterStrip, app/pages/nieuwsbrief-aangemeld.vue)
const route = useRoute()
const NEWSLETTER_HEADING = 'Nieuwsbrief'
const NEWSLETTER_LINE =
  'Met de nieuwsbrief hou ik je op de hoogte van nieuwe muziek en activiteiten.'
const { data: home } = await useAsyncData('footer-home', () =>
  queryCollection('home').select('footerList').first(),
)
const { data: tracks } = await useAsyncData('footer-tracks', () =>
  queryCollection('tracks').select('path', 'title', 'order', 'released').all(),
)

// Which tracks are in the footer is in content/home.yml; the order is by the release day, the newest first (as on the home page)
const list = computed(() => listByRelease(home.value?.footerList ?? [], tracks.value ?? []))

// The year in the footer. The pages are made at build time, so 'now' is then the day of the build: without a
// new deploy in January the old year stayed. Server and browser both start with the year of the build (the
// time of the build is in the data of the page, so no difference on loading); after loading it jumps
// to the current year.
const buildYear = new Date(useNuxtApp().payload.prerenderedAt ?? Date.now()).getFullYear()
const year = ref(buildYear)
onMounted(() => {
  year.value = new Date().getFullYear()
})

// The button 'Cookie-instellingen' (only when measuring is on): hidden until the page has loaded in the browser. If something in the
// browser then hides the button (a blocker for cookie notices hides elements with 'cookie' in the id or class), its place in the row goes
// with it, so no separator is left standing alone. The id and classes of the button are neutral ('privacy-choices') for the same reason.
const analyticsEnabled = useRuntimeConfig().public.analyticsEnabled === true
const done = ref(false)
const blocked = ref(false)
const choicesButton = ref<HTMLButtonElement | null>(null)
const showChoices = computed(() => done.value && !blocked.value)
const { open: openCookies } = useCookieCard()
onMounted(async () => {
  done.value = true
  await nextTick()
  const button = choicesButton.value
  if (button && getComputedStyle(button).display === 'none') blocked.value = true
})

// A click on 'Privacy' or 'Contact' while you are on that page: the router does nothing, so the page scrolls to the top
// (see app/utils/same-page-link.ts)
function toTopOnSamePage(event: MouseEvent, target: string) {
  if (isSamePageClick(event, route.path, target)) scrollToTopOfPage()
}
</script>

<template>
  <footer class="footer">
    <!-- The strip 'Nieuwsbrief' at the top of the footer, on every page (design/nieuwsbrief-aanmelden.md). The form only wakes up
         when the strip comes into view (hydrate-on-visible) and is not loaded beforehand. -->
    <section
      v-if="!route.meta.hideNewsletterStrip"
      class="footer__newsletter"
      aria-labelledby="footer-newsletter"
    >
      <div class="footer__newsletter-text">
        <h2 id="footer-newsletter" class="accent accent--gold-text footer__newsletter-heading">
          {{ NEWSLETTER_HEADING }}
        </h2>
        <p>{{ NEWSLETTER_LINE }}</p>
      </div>
      <LazyNewsletterForm
        hydrate-on-visible
        class="footer__newsletter-form"
        labelledby="footer-newsletter"
      />
    </section>

    <div class="footer__inside">
      <nav aria-labelledby="footer-quick">
        <h2 id="footer-quick" class="footer__heading">Snel naar</h2>
        <ul class="footer__list">
          <li><NuxtLink to="/over-mij/">Over mij</NuxtLink></li>
          <li><NuxtLink to="/over-de-muziek/">Over de muziek</NuxtLink></li>
          <li><NuxtLink to="/contact/" @click="toTopOnSamePage($event, '/contact/')">Contact</NuxtLink></li>
        </ul>
      </nav>

      <nav aria-labelledby="footer-music">
        <h2 id="footer-music" class="footer__heading">De muziek die ik maak</h2>
        <ul class="footer__list">
          <li v-for="nummer in list" :key="nummer.path">
            <NuxtLink :to="`${nummer.path}/`">{{ nummer.title }}</NuxtLink>
          </li>
        </ul>
      </nav>

      <div>
        <h2 class="footer__heading">Neem contact op</h2>
        <p>
          <a class="footer__mail" href="mailto:hallo@mariellemadern.nl">hallo@mariellemadern.nl</a>
        </p>
      </div>

      <nav aria-labelledby="footer-follow">
        <h2 id="footer-follow" class="footer__heading">Volg mij</h2>
        <ul class="footer__icons">
          <li v-for="channel in channels" :key="channel.naam">
            <ExternalLink :href="channel.link" :label="channel.naam">
              <Icon :naam="channel.icoon" />
            </ExternalLink>
          </li>
        </ul>
      </nav>
    </div>

    <div class="footer__under">
      <p>Copyright {{ year }} Mariëlle Madern - alle rechten voorbehouden</p>
      <nav aria-label="Privacy en contact">
        <!-- The separators are drawn by the CSS in front of every item but the first (li + li), so a hidden item leaves none behind -->
        <!-- role="list" on purpose: Safari with VoiceOver drops the list meaning of a list with list-style: none -->
        <!-- eslint-disable-next-line vuejs-accessibility/no-redundant-roles -->
        <ul class="footer__legal" role="list">
          <li>
            <NuxtLink to="/privacy/" @click="toTopOnSamePage($event, '/privacy/')">Privacy</NuxtLink>
          </li>
          <!-- Cookie-instellingen: a button (it opens something on the page). Without JavaScript there is no banner and no measuring,
               so then there is no button either: it is hidden until the page has loaded in the browser. -->
          <li v-if="analyticsEnabled" :hidden="!showChoices">
            <button
              id="privacy-choices-button"
              ref="choicesButton"
              type="button"
              class="link-button footer__choices"
              :hidden="!showChoices"
              @click="openCookies"
            >
              Cookie-instellingen
            </button>
          </li>
          <li>
            <NuxtLink to="/contact/" @click="toTopOnSamePage($event, '/contact/')">Contact</NuxtLink>
          </li>
        </ul>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.footer {
  background: var(--background-soft);
  /* As long as the cookie card is open (--consent-space), the footer gets extra space at the bottom equal to the height of the card: the bottom
     line stays reachable and nothing that you see shifts */
  padding-block: 5rem calc(3rem + var(--consent-space, 0px));
}

.footer__newsletter,
.footer__inside,
.footer__under {
  inline-size: min(100% - 2.5rem, 68.75rem);
  margin-inline: auto;
}

/* The strip 'Nieuwsbrief': 32 px of space and a line of 1 px light gold below it, as wide as the footer columns. From
   1024 px the heading and the line on the left and the form on the right (aligned with the four footer columns), below it below each other. */
.footer__newsletter {
  display: grid;
  gap: 1rem;
  padding-block-end: 2rem;
  margin-block-end: 2rem;
  border-block-end: 1px solid var(--color-light-gold);
}

.footer__newsletter-text p {
  margin: 0;
}

/* The heading 'Nieuwsbrief' is in the handwriting like the lines above the headings in the pages (.accent, gold text color). The
   text stays 'Nieuwsbrief' (the letters are lower case through CSS only) and it stays an h2. A line above a heading has a negative
   margin below it, here the heading has 8 px of space below instead. */
.footer__newsletter-heading {
  margin-block-end: 0.5rem;
}

/* On a tablet the form is not wider than the text column (600 px), as in the design */
.footer__newsletter-form {
  max-inline-size: 37.5rem;
}

@media (min-width: 64rem) {
  .footer__newsletter {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 2.5rem;
  }

  .footer__newsletter-text {
    grid-column: 1 / span 2;
  }

  .footer__newsletter-form {
    grid-column: 3 / span 2;
  }
}

.footer__inside {
  display: grid;
  gap: 2.5rem;
}

@media (min-width: 40rem) {
  .footer__inside {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 64rem) {
  .footer__inside {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.footer__heading {
  margin-block-end: 0.75rem;
  font-size: 1rem;
  font-weight: 500;
}

.footer__list,
.footer__icons {
  margin: 0;
  padding: 0;
  list-style: none;
}

.footer__list a,
.footer__mail {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
  color: var(--text);
  font-weight: 400;
  /* The line is always there but transparent: under the mouse it fades in, and nothing moves */
  text-decoration: underline;
  text-decoration-color: transparent;
  transition:
    color var(--duration-hover) var(--ease-hover),
    text-decoration-color var(--duration-hover) var(--ease-hover);
}

@media (hover: hover) {
  .footer__list a:hover,
  .footer__mail:hover {
    text-decoration-color: currentcolor;
  }
}

/* Pressed: the links deep terracotta (4.51:1 on cream), the e-mail address green (6.11:1), at once (100 ms) */
.footer__list a:active {
  color: var(--color-terracotta-deep);
  text-decoration: underline;
  transition-duration: 100ms;
}

/* E-mail address in deep terracotta: the original terracotta reaches 3.48:1 on cream (its line is always visible) */
.footer__mail {
  color: var(--color-terracotta-deep);
  text-decoration-color: currentcolor;
}

.footer__mail:active {
  color: var(--color-green);
  transition-duration: 100ms;
}

.footer__icons {
  display: flex;
  flex-wrap: wrap;
}

.footer__icons a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: var(--target-min);
  block-size: var(--target-min);
  color: var(--color-terracotta-deep);
  transition:
    color var(--duration-hover) var(--ease-hover),
    scale 100ms;
}

/* Under the mouse the icon turns green, like the buttons */
@media (hover: hover) {
  .footer__icons a:hover {
    color: var(--color-green);
  }
}

.footer__icons a:active {
  color: var(--color-green);
  transition-duration: 100ms;
}

@media (prefers-reduced-motion: no-preference) {
  .footer__icons a:active {
    scale: 0.94;
  }
}

/* From 1024 px the footer has four columns and 'Volg mij' is only 216 px wide at its narrowest: the six icons (36 px buttons, 24 px icons)
   stand on one line there. Under 1024 px the buttons stay 44 px (touch) and fit on one line anyway. */
@media (min-width: 64rem) {
  .footer__icons {
    flex-wrap: nowrap;
  }

  .footer__icons a {
    inline-size: 2.25rem;
    block-size: 2.25rem;
  }

  .footer__icons a svg {
    inline-size: 1.5rem;
    block-size: 1.5rem;
  }
}

.footer__under {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 2rem;
  margin-block-start: 3rem;
  font-size: 0.875rem;
}

.footer__under p {
  margin: 0;
}

.footer__legal {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin: 0;
  padding: 0;
  list-style: none;
}

.footer__legal li[hidden] {
  display: none;
}

/* The separator in front of every item but the first (a hidden item has none): the bullet between two no-break spaces, the same width as the
   old ' • ' in any font. The second line gives it an empty text for screen readers (they skip it); a browser that does not know it keeps the first. */
.footer__legal li + li::before {
  content: '\00a0•\00a0';
  content: '\00a0•\00a0' / '';
}

.footer__under a,
.footer__choices {
  /* Click area at least 1.5rem high (24 px), otherwise the link is too small to touch */
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  color: var(--color-terracotta-deep);
}

/* 'Cookie-instellingen' is a button but looks exactly like the links next to it (Privacy, Contact): the class link-button (base.css) gives it
   the rules of a link, the rule above the colour and the size */
.footer__choices[hidden] {
  display: none;
}
</style>
