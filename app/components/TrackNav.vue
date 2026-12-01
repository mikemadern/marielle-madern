<script setup lang="ts">
// De links naar het vorige en volgende nummer en naar alle nummers, onder de liedtekst (en onder het formulier voor
// bladmuziek, als dat er is): altijd het laatste onderdeel van de pagina vóór de voet.
defineProps<{
  previous?: { path: string; title: string }
  next?: { path: string; title: string }
}>()
</script>

<template>
  <!-- Onder de liedtekst, als laatste van de pagina: wie het lied gelezen heeft, wil daar verder. Alleen de titel
       en 'Alle nummers' zijn onderstreept; het label erboven hoort bij dezelfde link (één aanraakvlak). Bij het
       eerste of laatste nummer blijft de plek van de ontbrekende link leeg. -->
  <nav class="track-nav" aria-label="Meer nummers">
    <NuxtLink v-if="previous" :to="`${previous.path}/`" rel="prev" class="track-nav__link">
      <span class="track-nav__label">Vorig nummer</span>
      <span class="track-nav__title">{{ previous.title }}</span>
    </NuxtLink>
    <NuxtLink
      v-if="next"
      :to="`${next.path}/`"
      rel="next"
      class="track-nav__link track-nav__link--next"
    >
      <span class="track-nav__label">Volgend nummer</span>
      <span class="track-nav__title">{{ next.title }}</span>
    </NuxtLink>
    <NuxtLink to="/over-de-muziek/" class="track-nav__all">Alle nummers</NuxtLink>
  </nav>
</template>

<style scoped>
/* Links onder de liedtekst (advies van de Designer, PR #62): een lijn van 1 px lichtgoud met 56 px ruimte erboven,
   24 px tussen de lijn en de links, 24 px tussen de kolommen en 8 px tussen de rijen. Vorig nummer links, Volgend
   nummer rechts, 'Alle nummers' gecentreerd eronder; op de telefoon (tot 767 px) alles onder elkaar. */
.track-nav {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem 1.5rem;
  margin-block-start: 3.5rem;
  padding-block-start: 1.5rem;
  border-block-start: 1px solid var(--color-light-gold);
}

/* Elke link is minstens 44 px hoog: het label en de titel samen vormen het aanraakvlak */
.track-nav__link {
  grid-column: 1;
  justify-self: start;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-block-size: var(--target-min);
  text-decoration: none;
}

.track-nav__link--next {
  grid-column: 2;
  justify-self: end;
  align-items: flex-end;
  text-align: end;
}

.track-nav__label {
  font-size: var(--text-small);
  color: var(--color-text);
  text-decoration: none;
}

.track-nav__title {
  font-size: var(--text-base);
  color: var(--color-green);
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.track-nav__all {
  grid-column: 1 / -1;
  justify-self: center;
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
  font-size: var(--text-base);
}

@media (max-width: 47.9375rem) {
  .track-nav {
    grid-template-columns: 1fr;
  }

  .track-nav__link,
  .track-nav__link--next {
    grid-column: 1;
    justify-self: start;
    align-items: flex-start;
    text-align: start;
  }

  .track-nav__all {
    justify-self: start;
  }
}
</style>
