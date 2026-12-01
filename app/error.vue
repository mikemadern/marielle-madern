<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

const isNotFound = computed(() => props.error.statusCode === 404)
const title = computed(() => (isNotFound.value ? 'Pagina niet gevonden' : 'Er is iets misgegaan'))

// De foutpagina vervangt app.vue: het lettertype van Adobe moet hier ook worden geladen (anders blijft de terugletter staan)
useAdobeFont()

useHead({ title: () => `${title.value} - Mariëlle Madern` })
useSeoMeta({ robots: 'noindex, nofollow' })
</script>

<template>
  <div class="page">
    <a class="skip-link" href="#main-content">Ga naar de inhoud</a>
    <CookieManager />
    <SiteHeader />
    <main id="main-content" tabindex="-1">
      <PageBanner :title="title" color="sage" />
      <section class="section section--end">
        <div class="column">
          <p v-if="isNotFound">
            Deze pagina bestaat niet (meer). Misschien is het adres veranderd of is er een typfout
            gemaakt.
          </p>
          <p v-else>Probeer het later nog eens.</p>
          <p><NuxtLink class="button" to="/">Naar de homepage</NuxtLink></p>
          <p>
            <NuxtLink class="error__link" to="/over-de-muziek/"
              >Of lees het verhaal achter de muziek</NuxtLink
            >
          </p>
        </div>
      </section>
    </main>
    <SiteFooter />
  </div>
</template>

<style scoped>
/* De losse link is 44 px hoog om aan te raken (was 19 px) */
.error__link {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
}
</style>
