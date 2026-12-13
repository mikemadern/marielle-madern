<script setup lang="ts">
import type { NuxtError } from '#app'
import { site as T } from '~/texts.generated'

const props = defineProps<{ error: NuxtError }>()

const isNotFound = computed(() => props.error.statusCode === 404)
const title = computed(() => (isNotFound.value ? T.errorNotFoundTitle : T.errorOtherTitle))

// The error page replaces app.vue: the Adobe font must also be loaded here (otherwise the fallback font stays)
useAdobeFont()

useHead({ title: () => T.errorPageTitle({ title: title.value }) })
useSeoMeta({ robots: 'noindex, nofollow' })
</script>

<template>
  <div class="page">
    <a class="skip-link" href="#main-content">{{ T.skipLink }}</a>
    <CookieManager />
    <SiteHeader />
    <main id="main-content" tabindex="-1">
      <PageBanner :title="title" color="sage" />
      <section class="section section--end">
        <div class="column">
          <p v-if="isNotFound">{{ T.errorNotFoundText }}</p>
          <p v-else>{{ T.errorOtherText }}</p>
          <p><NuxtLink class="button" to="/">{{ T.errorHome }}</NuxtLink></p>
          <p>
            <NuxtLink class="error__link" to="/over-de-muziek/">{{ T.errorMusic }}</NuxtLink>
          </p>
        </div>
      </section>
    </main>
    <SiteFooter />
  </div>
</template>

<style scoped>
/* The loose link is 44 px high to touch (was 19 px) */
.error__link {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
}
</style>
