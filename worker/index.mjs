// A small Worker next to the static site (wrangler.jsonc: assets.run_worker_first only for /api/* and /video/*).
// Everything else goes straight to the static files and does not come past here. /video/* comes here only to answer requests for a part
// of a video (Range, worker/video.mjs), which iOS Safari needs.
// worker/sheet-music.json (the tracks with sheet music) is made by scripts/sheet-music-list.mjs on every build.
import list from './sheet-music.json'
import { handle } from './api.mjs'
import { handleVideo } from './video.mjs'
import { maintenance } from './maintenance.mjs'
import { weeklyReport } from './weekly.mjs'

export default {
  async fetch(request, env) {
    const video = await handleVideo(request, env)
    if (video) return video
    const result = await handle(request, env, { list, fetch: (...args) => fetch(...args) })
    return result ?? env.ASSETS.fetch(request)
  },
  // The Cron Trigger (wrangler.jsonc, every 5 minutes): send messages again, anonymize old messages and (Sunday evening) send the weekly mail.
  // Without the binding MESSAGES this does nothing. The answer of a cron is shown nowhere.
  async scheduled(event, env, ctx) {
    const deps = { list, fetch: (...args) => fetch(...args) }
    // The maintenance first, then the weekly mail with the number of sheet music requests (it only does something on Sunday from 20:00)
    ctx.waitUntil(
      maintenance(env, deps)
        .catch(() => undefined)
        .then(() => weeklyReport(env, deps)),
    )
  },
}
