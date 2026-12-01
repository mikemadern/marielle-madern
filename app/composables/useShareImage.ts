// Deelafbeelding van een pagina (og:image en twitter:image). De afbeeldingen staan in public/afbeeldingen/og en
// worden gemaakt door pnpm og (scripts/og): 'home', de naam van een pagina in content/paginas (over-mij, contact, bestel-de-ep)
// of de naam van een nummer. Het adres wordt vanzelf absoluut (https://mariellemadern.nl/...) door site.url.
import allowed from '../../scripts/share-images-allowed.json'

export function useShareImage(naam: string, alt: string) {
  const url = `/afbeeldingen/og/${naam}.jpg`
  useSeoMeta({
    ogImage: url,
    ogImageAlt: alt,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageType: 'image/jpeg',
    twitterCard: 'summary_large_image',
    twitterImage: url,
    twitterImageAlt: alt,
  })
}

// Een nummer: titel en hoes als het nummer op de toegestane lijst staat (scripts/share-images-allowed.json),
// anders titel en logo. De bestandsnaam is de naam van het nummer. De alt bevat de tekst op de afbeelding.
export function useTrackShareImage(slug: string, titel: string) {
  const withCover = allowed.nummers.includes(slug)
  useShareImage(
    slug,
    withCover
      ? `Hoes van ${titel}, nummer van Mariëlle Madern`
      : `${titel}, nummer van Mariëlle Madern`,
  )
}

// Een pagina uit content/paginas: de bestandsnaam is de naam van de pagina (over-mij, contact, bestel-de-ep).
// Bestel de EP toont de hoes van de EP, als de eigenaar dat heeft toegestaan.
export function usePageShareImage(path: string, titel: string) {
  const naam = path.replace(/^\/|\/$/g, '')
  const withEpCover = naam === 'bestel-de-ep' && allowed.ep
  useShareImage(
    naam,
    withEpCover
      ? `${titel}: U ziet mij van Mariëlle Madern, met de hoes van de EP`
      : `Mariëlle Madern: ${titel}`,
  )
}
