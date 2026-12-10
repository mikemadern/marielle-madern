<script setup lang="ts">
// The block 'Gegevens' under the contact form (design/contactgegevens.md): name, address and e-mail in an <address>, the chamber of
// commerce and VAT numbers in a <dl>. The values come from content/pages/contact.md (`details`), the same source as the JSON-LD of the
// page. No telephone number, no link to a map, no social channels (the icons are in the footer).
export interface ContactDetails {
  heading: string
  name: string
  street: string
  postalCode: string
  city: string
  email: string
  kvkLabel: string
  kvk: string
  vatLabel: string
  vat: string
}

defineProps<{ details: ContactDetails }>()
</script>

<template>
  <section class="details" aria-labelledby="contact-details-heading">
    <h2 id="contact-details-heading" class="details__heading">{{ details.heading }}</h2>
    <div class="details__body">
      <address class="details__address">
        <span class="details__line">{{ details.name }}</span>
        <span class="details__line">{{ details.street }}</span>
        <span class="details__line">{{ details.postalCode }} {{ details.city }}</span>
        <a :href="`mailto:${details.email}`">{{ details.email }}</a>
      </address>
      <dl class="details__numbers">
        <div>
          <dt>{{ details.kvkLabel }}</dt>
          <dd>{{ details.kvk }}</dd>
        </div>
        <div>
          <dt>{{ details.vatLabel }}</dt>
          <dd>{{ details.vat }}</dd>
        </div>
      </dl>
    </div>
  </section>
</template>

<style scoped>
/* A line of 1 px light gold, 48 px under the form card and 24 px above the heading (as above 'previous' and 'next' on a track page) */
.details {
  margin-block-start: 3rem;
  padding-block-start: 1.5rem;
  border-block-start: 1px solid var(--color-light-gold);
}

.details__heading {
  font-size: 1.5rem;
  font-weight: var(--weight-bold);
  line-height: 1.25;
}

/* On a phone everything stands under each other, from 768 px in two columns */
.details__body {
  display: grid;
  gap: 1.5rem;
  margin-block-start: 1rem;
}

@media (min-width: 48rem) {
  .details__body {
    grid-template-columns: 1fr 1fr;
    gap: 2rem;
  }
}

.details__address {
  font-style: normal;
}

.details__line {
  display: block;
}

.details__numbers {
  display: grid;
  gap: 1rem;
  margin: 0;
}

.details__numbers dt {
  font-size: var(--text-small);
}

.details__numbers dd {
  margin: 0;
}
</style>
