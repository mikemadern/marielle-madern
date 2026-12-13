// The weekly mail to Mariëlle with the number of times sheet music was requested (decision of the owner, 2026-12-12). It runs in the
// Cron Trigger that already exists (every 5 minutes, worker/index.mjs), so there is no second cron and no setting in Cloudflare: on every
// run it looks at the Amsterdam clock and sends from Sunday 20:00 (summer and winter time follow by themselves). One run per week
// does anything; the rest sees the marker and stops.
//
// - The mail has only numbers and titles (no name, no address of anyone); it is not sent when nothing was requested.
// - The window is 'since the previous mail until now' (without a previous mail of the last 28 days: since the Sunday before, 20:00):
//   every request falls in exactly one mail, also one that comes in right after the run on Sunday evening, and the requests of a week
//   in which the mail failed come in the next mail.
// - Only requests with status `sent` count (the mail with the sheet music was accepted by Resend), only kind `sheet_music`.
// - A request counts in the window in which it became `sent`, not in the one in which it came in: `last_attempt_at` is the moment of the
//   last attempt, and for a `sent` request that is the attempt that worked (nothing tries again after that). A request whose first try
//   failed for a moment stays `pending` and is tried again for up to 24 hours (worker/maintenance.mjs); if it only works on the next
//   day it must not fall before the window and be lost, so the time of `sent` decides. A request that never works becomes `failed` and
//   never counts. No schema change: the column exists. (`created_at` is the fallback for a row without that moment.)
// - The marker is a row in the table `messages` (kind `weekly_report`, id `weekly-<date of the Sunday>`, status `sent`, `skipped` for
//   a week without requests or `failed`), so no schema change. The Idempotency-Key of Resend is the same id: two runs at the same time
//   cannot give two mails. After a temporary error the next run tries again until Monday 06:00; after that the week is skipped.
// - Nothing is logged and no data goes into an error: an error just leaves the week for the next run.
import { sendMail } from './shared.mjs'
import { dayAmsterdam } from './storage.mjs'
import { ADDRESS_MARIELLE, SENDER, mailWeeklyCount } from './texts.mjs'

const ZONE = 'Europe/Amsterdam'
const SEND_HOUR = 20
const RETRY_UNTIL_HOUR = 6
const HOUR = 3_600_000

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  weekday: 'long',
  hour: '2-digit',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const OFFSET = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, timeZoneName: 'longOffset' })
const LABEL = new Intl.DateTimeFormat('nl-NL', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

// The Amsterdam clock: { weekday: 'Sunday', hour: 20, date: '2026-12-06', year: 2026 }
export function amsterdamClock(date) {
  const p = Object.fromEntries(CLOCK.formatToParts(date).map((x) => [x.type, x.value]))
  return { weekday: p.weekday, hour: Number(p.hour), date: `${p.year}-${p.month}-${p.day}`, year: Number(p.year) }
}

// 'YYYY-MM-DD' plus a number of days
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// The moment (a Date) that the Amsterdam clock shows `hour`:00 on `date`; summer and winter time included
export function amsterdamToUtc(date, hour) {
  const [y, m, d] = date.split('-').map(Number)
  const offset = (at) => {
    const name = OFFSET.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? ''
    const match = name.match(/GMT([+-])(\d{2}):(\d{2})/)
    return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0
  }
  let guess = Date.UTC(y, m - 1, d, hour)
  for (let i = 0; i < 2; i++) guess = Date.UTC(y, m - 1, d, hour) - offset(new Date(guess)) * 60_000
  return new Date(guess)
}

// The Sunday the report belongs to if it is due now: Sunday from 20:00, and until Monday 06:00 for a try again; otherwise null
export function dueSunday(now) {
  const c = amsterdamClock(now)
  if (c.weekday === 'Sunday' && c.hour >= SEND_HOUR) return c.date
  if (c.weekday === 'Monday' && c.hour < RETRY_UNTIL_HOUR) return addDays(c.date, -1)
  return null
}

// 'zondag 6 december, 20:00' (the year only when it is not the year of the mail)
export function sinceLabel(date, now) {
  const [y, m, d] = date.split('-').map(Number)
  const year = y === amsterdamClock(now).year ? '' : ` ${y}`
  return `${LABEL.format(new Date(Date.UTC(y, m - 1, d, 12)))}${year}, ${SEND_HOUR}:00`
}

// The titles with the numbers, the highest first and alphabetical with the same number: 'Hart van glas 4, Wat een liefde 3'
export function requestList(rows, list) {
  return rows
    .map((r) => ({ title: list?.[r.subject]?.title ?? r.subject, n: Number(r.n) }))
    .sort((a, b) => b.n - a.n || a.title.localeCompare(b.title, 'nl'))
    .map((r) => `${r.title} ${r.n}`)
    .join(', ')
}

async function mark(env, id, sunday, now, status) {
  await env.MESSAGES.prepare(
    `INSERT OR IGNORE INTO messages (id, kind, created_at, day, subject, status_primary, status_secondary)
     VALUES (?1, 'weekly_report', ?2, ?3, ?4, ?5, 'not_applicable')`,
  )
    .bind(id, now.toISOString(), dayAmsterdam(now), sunday, status)
    .run()
}

// Gives what happened as a word: 'off', 'not-due', 'done' (already handled), 'skipped' (nothing requested), 'sent', 'failed',
// 'retry' (a temporary error: the next run tries again) or 'error'. Never data.
export async function weeklyReport(env, deps, now = new Date()) {
  if (!env.MESSAGES) return 'off'
  const sunday = dueSunday(now)
  if (!sunday) return 'not-due'
  try {
    const id = `weekly-${sunday}`
    const exists = await env.MESSAGES.prepare('SELECT id FROM messages WHERE id = ?1').bind(id).all()
    if (exists.results?.length) return 'done'
    // The start of the window: the previous mail (or the week without a request), otherwise the Sunday before, 20:00
    const fallbackDate = addDays(sunday, -7)
    const fallback = amsterdamToUtc(fallbackDate, SEND_HOUR)
    const last = (
      await env.MESSAGES.prepare(
        `SELECT subject, created_at FROM messages WHERE kind = 'weekly_report' AND status_primary IN ('sent', 'skipped')
         ORDER BY created_at DESC LIMIT 1`,
      )
        .bind()
        .all()
    ).results?.[0]
    let since = fallback
    let sinceDate = fallbackDate
    // A marker that is not older than 28 days (so a failed week is counted in the next mail; an anonymized marker has only a day and is ignored)
    if (last?.created_at?.includes('T') && new Date(last.created_at).getTime() > now.getTime() - 28 * 24 * HOUR) {
      since = new Date(last.created_at)
      sinceDate = last.subject
    }
    const { results } = await env.MESSAGES.prepare(
      `SELECT subject, count(*) AS n FROM messages
       WHERE kind = 'sheet_music' AND status_primary = 'sent'
         AND COALESCE(last_attempt_at, created_at) > ?1 AND COALESCE(last_attempt_at, created_at) <= ?2
       GROUP BY subject`,
    )
      .bind(since.toISOString(), now.toISOString())
      .all()
    const total = (results ?? []).reduce((sum, r) => sum + Number(r.n), 0)
    if (total === 0) {
      await mark(env, id, sunday, now, 'skipped')
      return 'skipped'
    }
    const mail = {
      to: [ADDRESS_MARIELLE],
      ...mailWeeklyCount({ total, list: requestList(results, deps.list), sinceLabel: sinceLabel(sinceDate, now) }),
    }
    const result = await sendMail(env, deps, mail, SENDER, id)
    if (result === 'ok') {
      await mark(env, id, sunday, now, 'sent')
      return 'sent'
    }
    if (result === 'permanent') {
      await mark(env, id, sunday, now, 'failed')
      return 'failed'
    }
    return 'retry'
  } catch {
    return 'error'
  }
}
