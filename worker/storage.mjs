// Opslag van de ingevulde formulieren in Cloudflare D1 (binding MESSAGES), als back-up voor als Resend even niet
// bereikbaar is: een bericht staat dan in de database en wordt later opnieuw verstuurd (die herhaling komt in een
// volgende stap). Na 30 dagen wordt het geanonimiseerd: naam, e-mailadres, bericht en extra gegevens verdwijnen, dag,
// soort, onderwerp (of nummer) en de status blijven (dat zijn de statistieken).
//
// Zonder binding doet alles in dit bestand niets en gaat de Worker te werk alsof er geen opslag is. Een fout in de
// database mag het versturen nooit laten mislukken en wordt niet gelogd (er zijn geen gegevens die we in een log
// willen hebben). Alle SQL gebruikt gebonden parameters.
import { sendMail } from './shared.mjs'

// De tabel; de eigenaar voert deze opdracht één keer uit in de D1-console (zie de README)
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

// De dag in Europe/Amsterdam (JJJJ-MM-DD), niet in UTC: de eigenaar leest 'per dag' naar zijn eigen klok, en een
// aanvraag om 23:30 hoort niet bij de volgende dag.
const DAYS = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export const dayAmsterdam = (now = new Date()) => DAYS.format(now)

// Slaat een bericht op (status `wacht`). Geeft het id, of null als er geen binding is of het opslaan mislukt:
// dan gaat het versturen gewoon door.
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

// Verstuurt een mail en werkt de status in de database bij: 'verzonden' bij gelukt, 'mislukt' bij een permanente fout,
// en `wacht` blijft staan bij een tijdelijke fout (limiet, 5xx, geen verbinding): dan volgt een nieuwe poging. Elke
// aanroep krijgt een Idempotency-Key (`<id>-hoofd` of `<id>-tweede`), zodat een herhaling nooit een dubbele mail geeft.
// Zonder id (niet opgeslagen) is het gewoon `stuurMail`. Geeft de uitkomst van Resend.
export async function sendAndMark(env, deps, { id, which, mail, sender }, now = new Date()) {
  const result = await sendMail(env, deps, mail, sender, id ? `${id}-${which}` : undefined)
  await mark(env, id, which, result, now)
  return result
}

// Werkt de status van één stap van een bericht bij (hoofd of tweede) volgens de uitslag van het versturen of
// aanmelden: 'verzonden', 'mislukt', of ongewijzigd (`wacht`) bij een tijdelijke fout. Zonder id (niet opgeslagen)
// gebeurt er niets. Een fout in de database verandert niets aan het versturen.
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
    // een fout in de database verandert niets aan het versturen
  }
}

// Maakt de persoonsgegevens van één bericht meteen leeg (naam, e-mailadres, extra gegevens), zonder de rij te
// verwijderen: dag, soort, onderwerp en status blijven (de statistiek). Voor de aanmelding voor de nieuwsbrief via het
// losse formulier: het adres staat alleen in de database voor een nieuwe poging bij Brevo en moet weg zodra die
// afgelopen is (gelukt, afgekeurd of na 24 uur). Een fout in de database verandert niets aan de aanmelding.
export async function erase(env, id) {
  if (!id) return
  try {
    await env.MESSAGES.prepare(
      'UPDATE messages SET name = NULL, email = NULL, message = NULL, extra = NULL WHERE id = ?1',
    )
      .bind(id)
      .run()
  } catch {
    // de Cron wist het bij de volgende keer (wisAfgehandeld)
  }
}
