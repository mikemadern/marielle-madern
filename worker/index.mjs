// Kleine Worker naast de statische site (wrangler.jsonc: assets.run_worker_first alleen voor /api/*).
// Alles wat geen /api/-verzoek is, gaat rechtstreeks naar de statische bestanden en komt hier niet langs.
// worker/sheet-music.json (de nummers met bladmuziek) maakt scripts/sheet-music-list.mjs bij elke bouw.
import list from './sheet-music.json'
import { handle } from './api.mjs'
import { maintenance } from './maintenance.mjs'

export default {
  async fetch(request, env) {
    const result = await handle(request, env, { list, fetch: (...args) => fetch(...args) })
    return result ?? env.ASSETS.fetch(request)
  },
  // De Cron Trigger (wrangler.jsonc, elke 5 minuten): berichten opnieuw versturen en oude berichten anonimiseren.
  // Zonder binding BERICHTEN doet dit niets. Het antwoord van een cron wordt nergens getoond.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(maintenance(env, { list, fetch: (...args) => fetch(...args) }))
  },
}
