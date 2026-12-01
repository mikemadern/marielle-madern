<script setup lang="ts">
import { channels } from '~/data/channels'

// De kop en de regel van de strook 'Nieuwsbrief' (design/teksten-nieuwsbrief.md, sectie 1). Ze staan hier en niet in
// nieuwsbrief-teksten.ts: de voet staat op elke pagina en mag geen code van het formulier meetrekken (de teksten van het
// formulier laden pas mee als het formulier in beeld komt).
const NEWSLETTER_HEADING = 'Nieuwsbrief'
const NEWSLETTER_LINE =
  'Met de nieuwsbrief hou ik je op de hoogte van nieuwe muziek en activiteiten.'
const { data: home } = await useAsyncData('footer-home', () =>
  queryCollection('home').select('footerList').first(),
)
const { data: tracks } = await useAsyncData('footer-tracks', () =>
  queryCollection('tracks').select('path', 'title').all(),
)

// Volgorde van de nummers staat in content/home.yml
const list = computed(() =>
  (home.value?.footerList ?? []).flatMap((slug) => {
    const n = (tracks.value ?? []).find((x) => x.path.endsWith(`/${slug}`))
    return n ? [n] : []
  }),
)

// Het jaartal in de voet. De pagina's worden bij het bouwen gemaakt, dus 'nu' is dan de dag van de bouw: zonder
// nieuwe uitrol in januari bleef het oude jaar staan. Server en browser beginnen allebei met het bouwjaar (het
// tijdstip van de bouw staat in de gegevens van de pagina, dus geen verschil bij het laden); na het laden springt
// het naar het huidige jaar.
const buildYear = new Date(useNuxtApp().payload.prerenderedAt ?? Date.now()).getFullYear()
const year = ref(buildYear)
onMounted(() => {
  year.value = new Date().getFullYear()
})

// De knop 'Cookie-instellingen' (alleen als het meten aan staat): verborgen tot de pagina in de browser is geladen
const analyticsEnabled = useRuntimeConfig().public.analyticsEnabled === true
const done = ref(false)
const { open: openCookies } = useCookieCard()
onMounted(() => {
  done.value = true
})
</script>

<template>
  <footer class="footer">
    <!-- De strook 'Nieuwsbrief' bovenin de voet, op elke pagina (design/nieuwsbrief-aanmelden.md). Het formulier ontwaakt pas
         als de strook in beeld komt (hydrate-on-visible) en wordt niet vooraf geladen. -->
    <section class="footer__newsletter" aria-labelledby="footer-newsletter">
      <div class="footer__newsletter-text">
        <h2 id="footer-newsletter" class="footer__heading">{{ NEWSLETTER_HEADING }}</h2>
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
          <li><NuxtLink to="/contact/">Contact</NuxtLink></li>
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
            <a :href="channel.link" :aria-label="channel.naam">
              <Icon :naam="channel.icoon" />
            </a>
          </li>
        </ul>
      </nav>
    </div>

    <div class="footer__under">
      <p>Copyright {{ year }} Mariëlle Madern - alle rechten voorbehouden</p>
      <nav aria-label="Privacy en contact">
        <NuxtLink to="/privacy/">Privacy</NuxtLink>
        <span aria-hidden="true"> • </span>
        <!-- Cookie-instellingen: een knop (hij opent iets op de pagina). Zonder JavaScript is er geen banner en geen meting, dus
             dan is er ook geen knop: hij staat verborgen tot de pagina in de browser is geladen. -->
        <template v-if="analyticsEnabled">
          <button
            id="cookie-settings-button"
            type="button"
            class="footer__cookie"
            :hidden="!done"
            @click="openCookies"
          >
            Cookie-instellingen
          </button>
          <span aria-hidden="true" :hidden="!done"> • </span>
        </template>
        <NuxtLink to="/contact/">Contact</NuxtLink>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.footer {
  background: var(--background-soft);
  /* Zolang de cookiekaart open is (--cookie-ruimte), krijgt de voet onderaan extra ruimte ter hoogte van de kaart: de onderste
     regel blijft bereikbaar en er schuift niets op wat je ziet */
  padding-block: 5rem calc(3rem + var(--cookie-space, 0px));
}

.footer__newsletter,
.footer__inside,
.footer__under {
  inline-size: min(100% - 2.5rem, 68.75rem);
  margin-inline: auto;
}

/* De strook 'Nieuwsbrief': 32 px ruimte en een lijn van 1 px lichtgoud eronder, even breed als de voetkolommen. Vanaf
   1024 px links de kop en de regel en rechts het formulier (gelijk met de vier voetkolommen), eronder onder elkaar. */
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

/* Op een tablet is het formulier niet breder dan de tekstkolom (600 px), zoals in het ontwerp */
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
  text-decoration: none;
  transition: color 100ms;
}

.footer__list a:hover,
.footer__mail:hover {
  text-decoration: underline;
}

/* Ingedrukt: de links terracotta diep (4,51:1 op crème), het e-mailadres groen (6,11:1) */
.footer__list a:active {
  color: var(--color-terracotta-deep);
  text-decoration: underline;
}

/* E-mailadres in terracotta diep: het oorspronkelijke terracotta haalt 3,48:1 op crème */
.footer__mail {
  color: var(--color-terracotta-deep);
  text-decoration: underline;
  transition: color 100ms;
}

.footer__mail:active {
  color: var(--color-green);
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
    color 100ms,
    scale 100ms;
}

.footer__icons a:active {
  color: var(--color-green);
}

@media (prefers-reduced-motion: no-preference) {
  .footer__icons a:active {
    scale: 0.94;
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

.footer__under a,
.footer__cookie {
  /* Klikvlak minstens 1,5rem hoog (24 px), anders is de link te klein om te raken */
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  color: var(--color-terracotta-deep);
}

/* 'Cookie-instellingen' is een knop maar ziet eruit als de links ernaast (Privacy, Contact): terracotta diep, onderstreept */
.footer__cookie {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.footer__cookie[hidden] {
  display: none;
}
</style>
