// Share image of a page (og:image and twitter:image). The images are in public/afbeeldingen/og and
// are made by pnpm og (scripts/og): 'home', the name of a page in content/pages (over-mij, contact, bestel-de-ep)
// or the name of a track. The address becomes absolute by itself (https://mariellemadern.nl/...) through site.url.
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

// A track: title and cover if the track is on the allowed list (scripts/share-images-allowed.json),
// otherwise title and logo. The file name is the name of the track. The alt contains the text on the image.
export function useTrackShareImage(slug: string, title: string) {
  const withCover = allowed.tracks.includes(slug)
  useShareImage(
    slug,
    withCover
      ? `Hoes van ${title}, nummer van Mariëlle Madern`
      : `${title}, nummer van Mariëlle Madern`,
  )
}

// A page from content/pages: the file name is the name of the page (over-mij, contact, bestel-de-ep).
// Bestel de EP shows the cover of the EP, if the owner has allowed that.
export function usePageShareImage(path: string, title: string) {
  const naam = path.replace(/^\/|\/$/g, '')
  const withEpCover = naam === 'bestel-de-ep' && allowed.ep
  useShareImage(
    naam,
    withEpCover
      ? `${title}: U ziet mij van Mariëlle Madern, met de hoes van de EP`
      : `Mariëlle Madern: ${title}`,
  )
}
