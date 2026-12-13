<script setup lang="ts">
// The thank-you page after a form (design/bedanktpagina.md): the header bar with the heading, a confirmation card with a check mark,
// one next step, and a slot `offer` for later (offers or extra content; it takes no space as long as it is empty). The page is made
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
useShareImage('home', `Mariëlle Madern: ${home.value?.shareImageLine}`)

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
const confirmation = computed(() =>
  trackTitle.value && texts.confirmationWithTrack
    ? texts.confirmationWithTrack({ title: trackTitle.value })
    : texts.confirmation,
)
</script>

<template>
  <article ref="root" class="thanks">
    <PageBanner :title="state ? texts.heading : texts.directHeading" color="sage" />
    <div class="thanks__content column">
      <template v-if="state">
        <div class="thanks__card">
          <svg class="thanks__check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="10.8" fill="none" stroke="currentColor" stroke-width="2.4" />
            <path
              d="M7 12.4l3.6 3.6 6.4-7"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <div>
            <template v-if="state.delayed">
              <p class="thanks__confirmation">{{ texts.delayed }}</p>
            </template>
            <template v-else>
              <p class="thanks__confirmation">{{ confirmation }}</p>
              <p>{{ texts.whatNow }}</p>
            </template>
            <!-- Only if Brevo has accepted the sign-up of the box at the contact form: never a claim that is not true yet -->
            <p v-if="state.newsletter && texts.newsletterLine">{{ texts.newsletterLine }}</p>
          </div>
        </div>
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
/* 64 px above the content instead of the usual 110 or 150 px of a section, so that the confirmation and the button are in the first
   view on a phone */
.thanks__content {
  padding-block: 4rem 6.25rem;
}

/* The cream card: 25 px corners, inner space 28 x 32 px (on a phone 20 x 20 px), the check mark on the left next to the text */
.thanks__card {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  padding: 1.75rem 2rem;
  border-radius: var(--radius-card);
  background: var(--color-cream);
}

.thanks__card p {
  margin: 0;
}

.thanks__card p + p {
  margin-block-start: 0.5rem;
}

.thanks__confirmation {
  font-weight: var(--weight-bold);
}

.thanks__check {
  flex: none;
  inline-size: 2.25rem;
  block-size: 2.25rem;
  color: var(--color-green);
}

/* 32 px under the card (and under a direct-visit text) */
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

  .thanks__card {
    padding: 1.25rem;
  }

  .thanks__check {
    inline-size: 1.75rem;
    block-size: 1.75rem;
  }
}
</style>
