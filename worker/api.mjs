// Divides the requests to /api/ over the endpoints of the Worker. Gives null for everything else (that goes to the
// static files) and 404 for an unknown /api path (that is done by sheet-music.mjs).
import { handle as handleSheetMusic } from './sheet-music.mjs'
import { handle as handleContact, PATH as CONTACT_PATH } from './contact.mjs'
import { handle as handleNewsletter, PATH as NEWSLETTER_PATH } from './newsletter.mjs'

export async function handle(request, env, deps) {
  const url = new URL(request.url)
  if (url.pathname === CONTACT_PATH) return handleContact(request, env, deps)
  if (url.pathname === NEWSLETTER_PATH) return handleNewsletter(request, env, deps)
  return handleSheetMusic(request, env, deps)
}
