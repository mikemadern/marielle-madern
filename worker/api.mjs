// Verdeelt de verzoeken aan /api/ over de eindpunten van de Worker. Geeft null voor al het andere (dat gaat naar de
// statische bestanden) en 404 voor een onbekend /api-pad (dat laat bladmuziek.mjs doen).
import { handle as handleSheetMusic } from './sheet-music.mjs'
import { handle as handleContact, PATH as CONTACT_PATH } from './contact.mjs'
import { handle as handleNewsletter, PATH as NEWSLETTER_PATH } from './newsletter.mjs'

export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (url.pathname === CONTACT_PATH) return handleContact(request, env, deps)
  if (url.pathname === NEWSLETTER_PATH) return handleNewsletter(request, env, deps)
  return handleSheetMusic(request, env, deps)
}
