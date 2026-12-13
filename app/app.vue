<script setup lang="ts">
import { site as T } from '~/texts.generated'

// Every page supplies the full title, as in documenten/inhoud/seo.md. No template.
useHead({ titleTemplate: '%s' })

// The non-blocking stylesheet of Adobe Fonts (see app/composables/useAdobeFont.ts); error.vue uses the same function
useAdobeFont()
</script>

<template>
  <div class="page">
    <a class="skip-link" href="#main-content">{{ T.skipLink }}</a>
    <CookieManager />
    <SiteHeader />
    <main id="main-content" tabindex="-1">
      <NuxtPage />
    </main>
    <!-- A new footer element for every page: when a form page is swapped for its thank-you page, the footer of the old page must not be
         the same element in a new place (the browser counts how far a visible element moved; app/utils/thanks-transition.ts) -->
    <SiteFooter :key="$route.path" />
  </div>
</template>
