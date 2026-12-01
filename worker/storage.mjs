// Storage of the filled-in forms in Cloudflare D1 (binding MESSAGES), as a backup for when Resend is briefly not
// reachable: a message is then in the database and is sent again later (that repeat comes in a
// next step). After 30 days it is anonymized: name, e-mail address, message and extra data disappear, day,
// kind, subject (or track) and the status stay (those are the statistics).
//
// Without the binding everything in this file does nothing and the Worker proceeds as if there is no storage. An error in the
// database must never make sending fail and is not logged (there is no data that we
// want in a log). All SQL uses bound parameters.
import { sendMail } from './shared.mjs'

// The table; the owner runs this command once in the D1 console (see the README)
export const SCHEMA = `CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  day TEXT NOT NULL,
  subject TEXT NOT NULL,
  name TEXT,
  email TEXT,
  message TEXT,
  extra TEXT,
  status_primary TEXT NOT NULL DEFAULT 'pending',
  status_secondary TEXT NOT NULL DEFAULT 'not_applicable',
  attempts INTEGER,
  last_attempt_at TEXT,
  anonymized_at TEXT
);
CREATE INDEX messages_day ON messages (day);
CREATE INDEX messages_open ON messages (status_primary, status_secondary);`

// The day in Europe/Amsterdam (YYYY-MM-DD), not in UTC: the owner reads 'per day' by their own clock, and a
// request at 23:30 does not belong to the next day.
const DAYS = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export const dayAmsterdam = (now = new Date()) => DAYS.format(now)

// Stores a message (status `pending`). Gives the id, or null if there is no binding or the storing fails:
// then the sending simply continues.
export async function save(env, b, now = new Date()) {
  try {
    if (!env.MESSAGES) return null
    const id = crypto.randomUUID()
    await env.MESSAGES.prepare(
      `INSERT INTO messages (id, kind, created_at, day, subject, name, email, message, extra, status_primary, status_secondary)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', ?10)`,
    )
      .bind(
        id,
        b.kind,
        now.toISOString(),
        dayAmsterdam(now),
        b.subject,
        b.name,
        b.email,
        b.message ?? null,
        b.extra ? JSON.stringify(b.extra) : null,
        b.secondary ? 'pending' : 'not_applicable',
      )
      .run()
    return id
  } catch {
    return null
  }
}

const COLUMNS = { primary: 'status_primary', secondary: 'status_secondary' }
const STATUS = { ok: 'sent', permanent: 'failed' }

// Sends a mail and updates the status in the database: 'sent' on success, 'failed' on a permanent error,
// and `pending` stays on a temporary error (limit, 5xx, no connection): then a new attempt follows. Every
// call gets an Idempotency-Key (`<id>-primary` or `<id>-secondary`), so that a repeat never gives a double mail.
// Without an id (not stored) it is simply `sendMail`. Gives the outcome of Resend.
export async function sendAndMark(env, deps, { id, which, mail, sender }, now = new Date()) {
  const result = await sendMail(env, deps, mail, sender, id ? `${id}-${which}` : undefined)
  await mark(env, id, which, result, now)
  return result
}

// Updates the status of one step of a message (primary or secondary) according to the result of the sending or
// sign-up: 'sent', 'failed', or unchanged (`pending`) on a temporary error. Without an id (not stored)
// nothing happens. An error in the database changes nothing about the sending.
export async function mark(env, id, which, result, now = new Date()) {
  if (!id) return
  try {
    await env.MESSAGES.prepare(
      `UPDATE messages SET ${COLUMNS[which]} = CASE WHEN ?1 IS NULL THEN ${COLUMNS[which]} ELSE ?1 END,
       attempts = COALESCE(attempts, 0) + 1, last_attempt_at = ?2 WHERE id = ?3`,
    )
      .bind(STATUS[result] ?? null, now.toISOString(), id)
      .run()
  } catch {
    // an error in the database changes nothing about the sending
  }
}

// Empties the personal data of one message at once (name, e-mail address, extra data), without deleting the
// row: day, kind, subject and status stay (the statistics). For the sign-up for the newsletter via the
// separate form: the address is only in the database for a new attempt at Brevo and must go as soon as that
// is over (succeeded, rejected or after 24 hours). An error in the database changes nothing about the sign-up.
export async function erase(env, id) {
  if (!id) return
  try {
    await env.MESSAGES.prepare(
      'UPDATE messages SET name = NULL, email = NULL, message = NULL, extra = NULL WHERE id = ?1',
    )
      .bind(id)
      .run()
  } catch {
    // the Cron erases it the next time (deleteHandled)
  }
}
