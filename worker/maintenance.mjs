// Het onderhoud van de opgeslagen berichten (Cron Trigger, elke 5 minuten): berichten waarvan een mail of een aanmelding
// niet is gelukt opnieuw proberen, en berichten van 30 dagen of ouder anonimiseren. Eén taak met vier stappen; elke stap en elke rij
// heeft zijn eigen try/catch, zodat een fout in één bericht de rest niet tegenhoudt. Niets wordt gelogd en er komen
// geen gegevens in een foutmelding: een fout laat de rij gewoon op `wacht` staan voor de volgende keer.
// Zonder binding MESSAGES doet dit niets.
import { sheetMusicMail, readPdf } from './sheet-music.mjs'
import { subscribeAndMark, FULL_NAME_MAX } from './brevo.mjs'
import { dayAmsterdam, sendAndMark, erase } from './storage.mjs'
import { ADDRESS_MARIELLE, SENDER, mailContactConfirmation, mailContactMarielle } from './texts.mjs'

// Hoe lang een mail opnieuw wordt geprobeerd (ook de bewaartijd van de Idempotency-Key bij Resend), en hoe lang een
// bericht leesbaar blijft
export const REPEAT_HOURS = 24
export const SAVE_DAYS = 30
const PER_RUN = 20
const HOUR = 3_600_000
const DAY = 24 * HOUR

const count = (result) => result?.meta?.changes ?? 0

// Stap 1: wat na 24 uur nog op `wacht` staat wordt `mislukt`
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
  // kolommen komt uit onze eigen code, nooit van een bezoeker
  const set = columns
    .map((k) => `${k} = CASE WHEN ${k} = 'pending' THEN 'failed' ELSE ${k} END`)
    .join(', ')
  await env.MESSAGES.prepare(`UPDATE messages SET ${set} WHERE id = ?1`).bind(id).run()
}

// Eén bericht opnieuw proberen: eerst de hoofdmail (als die nog op `wacht` staat), dan de tweede mail
async function repeatRow(env, deps, r, now) {
  const extra = r.extra ? JSON.parse(r.extra) : {}
  // Een aanmelding voor de nieuwsbrief via het losse formulier: alleen de aanmelding bij Brevo, met de voornaam (naam) en de
  // achternaam (extra). Is die klaar (gelukt of afgekeurd), dan gaan het adres en de namen meteen uit de rij.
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
        }),
      }
    } else {
      // De pdf wordt opnieuw uit de bucket gelezen; is hij weg (of het nummer niet meer in de lijst), dan lukt het nooit meer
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
    // Mislukt de hoofdmail voorgoed, dan heeft de tweede mail geen zin meer
    if (result === 'permanent') return markFailed(env, r.id, ['status_secondary'])
    if (result !== 'ok') return
  }
  if (r.status_secondary === 'pending') {
    // Bij een contactbericht is de tweede stap de bevestiging aan de bezoeker; bij de bladmuziek de aanmelding voor de
    // nieuwsbrief bij Brevo (alleen het adres; de bron en de dag zijn die van de eerste aanvraag)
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

// Stap 2: opnieuw proberen, hooguit PER_RUN berichten per keer, de oudste eerst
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
      // een fout bij dit bericht: het blijft op `wacht` staan voor de volgende keer
    }
  }
  return done
}

// Stap 3: de aanmeldingen voor de nieuwsbrief via het losse formulier die klaar zijn (gelukt, afgekeurd of na 24 uur
// verlopen) hebben geen adres of naam meer nodig: die gaan meteen weg (vangnet voor het wissen bij het aanmelden zelf).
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

// Stap 4: berichten van 30 dagen of ouder anonimiseren, als geen mail meer op `wacht` staat. Naam, e-mailadres,
// bericht en extra gegevens verdwijnen; dag, soort, onderwerp (of nummer) en de statussen blijven (de statistieken).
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

// Het hele onderhoud. Geeft alleen aantallen terug (nooit gegevens).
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
      // een fout in één stap houdt de andere niet tegen
    }
  }
  return outcome
}
