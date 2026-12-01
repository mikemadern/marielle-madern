// The maintenance of the stored messages (Cron Trigger, every 5 minutes): trying again messages of which a mail or a sign-up
// did not succeed, and anonymizing messages of 30 days or older. One job with four steps; every step and every row
// has its own try/catch, so that an error in one message does not stop the rest. Nothing is logged and no
// data goes into an error message: an error simply leaves the row on `pending` for the next time.
// Without the binding MESSAGES this does nothing.
import { sheetMusicMail, readPdf } from './sheet-music.mjs'
import { subscribeAndMark, FULL_NAME_MAX } from './brevo.mjs'
import { dayAmsterdam, sendAndMark, erase } from './storage.mjs'
import { ADDRESS_MARIELLE, SENDER, mailContactConfirmation, mailContactMarielle } from './texts.mjs'

// How long a mail is tried again (also the retention time of the Idempotency-Key at Resend), and how long a
// message stays readable
export const REPEAT_HOURS = 24
export const SAVE_DAYS = 30
const PER_RUN = 20
const HOUR = 3_600_000
const DAY = 24 * HOUR

const count = (result) => result?.meta?.changes ?? 0

// Step 1: what is still on `pending` after 24 hours becomes `failed`
async function lateExpired(env, now) {
  const limit = new Date(now.getTime() - REPEAT_HOURS * HOUR).toISOString()
  const result = await env.MESSAGES.prepare(
    `UPDATE messages SET
       status_primary = CASE WHEN status_primary = 'pending' THEN 'failed' ELSE status_primary END,
       status_secondary = CASE WHEN status_secondary = 'pending' THEN 'failed' ELSE status_secondary END
     WHERE anonymized_at IS NULL AND created_at < ?1 AND (status_primary = 'pending' OR status_secondary = 'pending')`,
  )
    .bind(limit)
    .run()
  return count(result)
}

async function markFailed(env, id, columns) {
  // columns comes from our own code, never from a visitor
  const set = columns
    .map((k) => `${k} = CASE WHEN ${k} = 'pending' THEN 'failed' ELSE ${k} END`)
    .join(', ')
  await env.MESSAGES.prepare(`UPDATE messages SET ${set} WHERE id = ?1`).bind(id).run()
}

// Trying one message again: first the primary mail (if that is still on `pending`), then the secondary mail
async function repeatRow(env, deps, r, now) {
  const extra = r.extra ? JSON.parse(r.extra) : {}
  // A sign-up for the newsletter via the separate form: only the sign-up at Brevo, with the first name (name) and the
  // last name (extra). Once that is done (succeeded or rejected), the address and the names go from the row at once.
  if (r.kind === 'newsletter') {
    if (!r.email) return markFailed(env, r.id, ['status_primary'])
    const result = await subscribeAndMark(
      env,
      deps,
      {
        id: r.id,
        which: 'primary',
        email: r.email,
        source: r.subject,
        day: r.day,
        firstName: r.name ?? undefined,
        lastName: extra.lastName,
        // the whole name of the box at the contact form may be 80 characters (it is one name in FIRSTNAME)
        ...(r.subject === 'contact' ? { firstnameMax: FULL_NAME_MAX } : {}),
      },
      now,
    )
    if (result === 'ok' || result === 'permanent') await erase(env, r.id)
    return
  }
  const title = deps.list?.[r.subject]?.title
  if (r.status_primary === 'pending') {
    let mail
    if (r.kind === 'contact') {
      mail = {
        to: [ADDRESS_MARIELLE],
        reply_to: r.email,
        ...mailContactMarielle({
          name: r.name,
          email: r.email,
          subject: r.subject,
          message: r.message,
          booking: extra,
          newsletter: extra.newsletter === true,
        }),
      }
    } else {
      // The pdf is read from the bucket again; if it is gone (or the track is no longer in the list), it never succeeds again
      const pdf = title ? await readPdf(env, r.subject) : { error: 'no_file' }
      if (pdf.error) return markFailed(env, r.id, ['status_primary', 'status_secondary'])
      mail = sheetMusicMail({
        name: r.name,
        email: r.email,
        track: r.subject,
        title,
        newsletter: extra.newsletter === true,
        content: pdf.content,
      })
    }
    const result = await sendAndMark(
      env,
      deps,
      { id: r.id, which: 'primary', sender: SENDER, mail },
      now,
    )
    // If the primary mail fails for good, the secondary mail no longer makes sense
    if (result === 'permanent') return markFailed(env, r.id, ['status_secondary'])
    if (result !== 'ok') return
  }
  if (r.status_secondary === 'pending') {
    // With a contact message the second step is the confirmation to the visitor; with the sheet music the sign-up for the
    // newsletter at Brevo (only the address; the source and the day are those of the first request)
    if (r.kind === 'contact') {
      await sendAndMark(
        env,
        deps,
        {
          id: r.id,
          which: 'secondary',
          sender: SENDER,
          mail: { to: [r.email], ...mailContactConfirmation() },
        },
        now,
      )
    } else if (extra.newsletter === true && r.email) {
      await subscribeAndMark(
        env,
        deps,
        {
          id: r.id,
          email: r.email,
          source: `sheet-music:${r.subject}`,
          day: r.day,
          firstName: r.name ?? undefined,
          firstnameMax: FULL_NAME_MAX,
        },
        now,
      )
    } else return markFailed(env, r.id, ['status_secondary'])
  }
}

// Step 2: try again, at most PER_RUN messages at a time, the oldest first
async function repeat(env, deps, now) {
  const limit = new Date(now.getTime() - REPEAT_HOURS * HOUR).toISOString()
  const { results } = await env.MESSAGES.prepare(
    `SELECT id, kind, day, subject, name, email, message, extra, status_primary, status_secondary FROM messages
     WHERE anonymized_at IS NULL AND created_at >= ?1
       AND (status_primary = 'pending' OR (status_primary = 'sent' AND status_secondary = 'pending'))
     ORDER BY created_at LIMIT ${PER_RUN}`,
  )
    .bind(limit)
    .all()
  let done = 0
  for (const r of results ?? []) {
    try {
      await repeatRow(env, deps, r, now)
      done++
    } catch {
      // an error with this message: it stays on `pending` for the next time
    }
  }
  return done
}

// Step 3: the sign-ups for the newsletter via the separate form that are done (succeeded, rejected or expired after 24 hours)
// no longer need an address or name: those go away at once (a safety net for the erasing at the sign-up itself).
async function deleteHandled(env) {
  const result = await env.MESSAGES.prepare(
    `UPDATE messages SET name = NULL, email = NULL, message = NULL, extra = NULL
     WHERE kind = 'newsletter' AND status_primary <> 'pending'
       AND (name IS NOT NULL OR email IS NOT NULL OR message IS NOT NULL OR extra IS NOT NULL)`,
  )
    .bind()
    .run()
  return count(result)
}

// Step 4: anonymize messages of 30 days or older, if no mail is on `pending` any more. Name, e-mail address,
// message and extra data disappear; day, kind, subject (or track) and the statuses stay (the statistics).
async function anonymize(env, now) {
  const limit = dayAmsterdam(new Date(now.getTime() - SAVE_DAYS * DAY))
  const result = await env.MESSAGES.prepare(
    `UPDATE messages SET name = NULL, email = NULL, message = NULL, extra = NULL, created_at = day,
       attempts = NULL, last_attempt_at = NULL, anonymized_at = ?1
     WHERE anonymized_at IS NULL AND day < ?2 AND status_primary <> 'pending' AND status_secondary <> 'pending'`,
  )
    .bind(dayAmsterdam(now), limit)
    .run()
  return count(result)
}

// The whole maintenance. Gives only counts back (never data).
export async function maintenance(env, deps, now = new Date()) {
  const outcome = { expired: 0, repeated: 0, deleted: 0, anonymized: 0 }
  if (!env.MESSAGES) return outcome
  for (const [name, step] of [
    ['expired', () => lateExpired(env, now)],
    ['repeated', () => repeat(env, deps, now)],
    ['deleted', () => deleteHandled(env)],
    ['anonymized', () => anonymize(env, now)],
  ]) {
    try {
      outcome[name] = await step()
    } catch {
      // an error in one step does not stop the others
    }
  }
  return outcome
}
