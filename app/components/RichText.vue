<script setup lang="ts">
import type { RichPart } from '~/texts.generated'

// A text from texts/*.yml that has **bold** or a [link](address): the parts that scripts/texts.mjs made of it, as normal elements (no v-html).
// An address that starts with / is a link inside the site, mailto: a plain link, https:// a link to another website (new tab, ExternalLink).
defineProps<{ value: readonly RichPart[] }>()
</script>

<template>
  <template v-for="(part, i) in value" :key="i">
    <template v-if="typeof part === 'string'">{{ part }}</template>
    <strong v-else-if="'bold' in part">{{ part.bold }}</strong>
    <NuxtLink v-else-if="part.href.startsWith('/')" :to="part.href">{{ part.link }}</NuxtLink>
    <a v-else-if="part.href.startsWith('mailto:')" :href="part.href">{{ part.link }}</a>
    <ExternalLink v-else :href="part.href">{{ part.link }}</ExternalLink>
  </template>
</template>
