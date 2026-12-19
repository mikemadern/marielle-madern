<script setup lang="ts">
// The thank-you page after a form (design/bedanktpagina.md): the header bar with the heading and, after a request, the content as on
// the other pages (a line of handwriting with a heading below it, the text), one next step, and a slot `offer` for later (offers or extra content; it takes no space as long as it is empty). The page is made
// in advance and the same for everybody: the HTML is the neutral text of a direct visit. What a visitor requested comes from
// history.state (see app/thanks-texts.ts) and is only read in the browser: at an in-app transition when the page is made, and after a
// reload or a direct load once the page has been hydrated (then the text switches to the variant of the request).
// The page is not indexed (noindex in the meta tag and in public/_headers) and is not linked anywhere.
import { THANKS } from '~/thanks-content'
import {
  readThanksState,
  THANKS_LINKS,
  type ThanksForm,
  type ThanksState,
} from '~/thanks-texts'

const props = defineProps<{ form: ThanksForm }>()
const texts = THANKS[props.form]
const links = THANKS_LINKS[props.form]

useSeoMeta({
  title: texts.title,
  description: texts.description,
  robots: 'noindex, nofollow',
})
// The share image of the home page: nobody shares this page, and no new image is needed
const { data: home } = await useAsyncData('home', () => queryCollection('home').first())
useHomeShareImage(home.value?.shareImageLine)

// The titles of the tracks, only for the sheet music page: the title is looked up by the name of the track and only shown if it exists
const { data: trackTitles } =
  props.form === 'sheet-music'
    ? await useAsyncData('thanks-track-titles', () =>
        queryCollection('tracks')
          .select('path', 'title')
          .all()
          .then((all) => Object.fromEntries(all.map((t) => [t.path.split('/').pop(), t.title]))),
      )
    : { data: ref<Record<string, string> | null>(null) }

const nuxtApp = useNuxtApp()
const read = () => readThanksState(import.meta.client ? history.state : null, props.form)
// An in-app transition (the page is made on the client): the state is there at once. During hydration it is read after mounting.
const state = ref<ThanksState | null>(import.meta.client && !nuxtApp.isHydrating ? read() : null)
const transition = state.value !== null

const root = useTemplateRef<HTMLElement>('root')
onMounted(async () => {
  if (!state.value) state.value = read()
  // After a transition the focus goes to the heading (a screen reader reads it and Tab starts at the content)
  if (transition) {
    await nextTick()
    const h1 = root.value?.querySelector('h1')
    h1?.setAttribute('tabindex', '-1')
    h1?.focus({ preventScroll: true })
  }
})

const trackTitle = computed(() =>
  state.value?.track ? (trackTitles.value?.[state.value.track] ?? null) : null,
)
// The line with the title of the track (only the sheet music form, only when the title is known)
const trackLine = computed(() =>
  trackTitle.value && texts.confirmationWithTrack
    ? texts.confirmationWithTrack({ title: trackTitle.value })
    : null,
)
</script>

<template>
  <article ref="root" class="thanks">
    <PageBanner :title="state ? texts.heading : texts.directHeading" color="sage" />
    <div class="thanks__content column">
      <template v-if="state">
        <HeadingBlock :accent="texts.accent" :heading="texts.confirmation" />
        <p v-if="state.delayed">{{ texts.delayed }}</p>
        <template v-else>
          <p v-if="trackLine">{{ trackLine }}</p>
          <p>{{ texts.whatNow }}</p>
        </template>
        <!-- Only if Brevo has accepted the sign-up of the box at the contact form: never a claim that is not true yet -->
        <p v-if="state.newsletter && texts.newsletterLine">{{ texts.newsletterLine }}</p>
        <p class="thanks__next">
          <NuxtLink class="button" :to="links.next">{{ texts.nextStep }}</NuxtLink>
        </p>
      </template>
      <template v-else>
        <p>{{ texts.directText }}</p>
        <p class="thanks__next">
          <NuxtLink class="button" :to="links.direct">{{ texts.directButton }}</NuxtLink>
        </p>
      </template>
      <!-- A box for later (offers or extra content): nothing is shown, and no space is taken, as long as it is empty -->
      <section v-if="$slots.offer && state" class="thanks__offer">
        <slot name="offer" />
      </section>
    </div>
  </article>
</template>

<style scoped>
/* 64 px above the content instead of the usual 110 or 150 px of a section, so that the heading, the text and the button are in the
   first view on a phone */
.thanks__content {
  padding-block: 4rem 6.25rem;
}

/* 32 px above the button */
.thanks__next {
  margin-block: 2rem 0;
}

/* The heading gets the focus after a transition: it cannot be operated, so no focus ring (like #main-content) */
:deep(h1[tabindex='-1']:focus) {
  outline: none;
}

.thanks__offer {
  margin-block-start: 2rem;
  display: grid;
  gap: 2rem;
}

@media (max-width: 47.9375rem) {
  /* The space under the content is the same unit as under every other page on a phone (--section-space-mobile, 72 px) */
  .thanks__content {
    padding-block-end: var(--section-space-mobile);
  }
}
</style>
