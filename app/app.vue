<script setup lang="ts">
// Elke pagina levert de volledige titel, zoals in documenten/inhoud/seo.md. Geen sjabloon.
useHead({ titleTemplate: '%s' })

// Het niet-blokkerende stylesheet van Adobe Fonts (zie app/composables/useAdobeFont.ts); error.vue gebruikt dezelfde functie
useAdobeFont()
</script>

<template>
  <div class="page">
    <a class="skip-link" href="#main-content">Ga naar de inhoud</a>
    <CookieManager />
    <SiteHeader />
    <main id="main-content" tabindex="-1">
      <NuxtPage />
    </main>
    <SiteFooter />
  </div>
</template>
