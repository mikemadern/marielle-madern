<script setup lang="ts">
import { NEW_TAB_REL, NEW_TAB_TARGET, NEW_TAB_TEXT, withNewTabNote } from '~/utils/external-link'

// A link to another website: new tab, rel noopener noreferrer, and a note for screen readers (visually hidden, so no change in the look).
// `label`: the name of a link with an icon only (it becomes the aria-label, with the note behind it). Without a label the note is a
// visually hidden text behind the content of the link. Class and other attributes go to the <a> (and so do the scoped styles of the parent).
const props = defineProps<{ href: string; label?: string; nofollow?: boolean }>()

const rel = computed(() => [...(props.nofollow ? ['nofollow'] : []), ...NEW_TAB_REL].join(' '))
</script>

<template>
  <a
    :href="href"
    :target="NEW_TAB_TARGET"
    :rel="rel"
    :aria-label="label ? withNewTabNote(label) : undefined"
  >
    <slot />
    <span v-if="!label" class="visually-hidden"> ({{ NEW_TAB_TEXT }})</span>
  </a>
</template>
