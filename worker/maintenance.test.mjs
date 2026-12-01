// Tests van het onderhoud (worker/maintenance.mjs): opnieuw versturen en anonimiseren. De database is echte SQLite
// (node:sqlite, zoals D1); Resend en de bucket zijn nagebootst. Alle namen en adressen zijn verzonnen.
// Draaien: pnpm test:worker
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { maintenance } from './maintenance.mjs'
import { SCHEMA } from './storage.mjs'

const LIST = { 'hart-van-glas': { titel: 'Hart van glas' } }
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10])
const NOW = new Date('2026-12-01T12:00:00Z')
const hourAgo = (u) => new Date(NOW.getTime() - u * 3_600_000).toISOString()

let calls
let logLines
let origineel
let sqls

function makeD1({ failOn = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return {
    db,
    prepare(sql) {
      sqls.push(sql)
      if (failOn && sql.includes(failOn)) throw new Error('database kapot')
      const command = db.prepare(sql)
      return {
        bind: (...args) => ({
          run: async () => {
            const r = command.run(...args)
            return { meta: { changes: Number(r.changes) } }
          },
          all: async () => ({ results: command.all(...args).map((x) => ({ ...x })) }),
        }),
      }
    },
  }
}

// Zet een rij in de tabel
function set(d1, r) {
  const row = {
    id: crypto.randomUUID(),
    soort: 'contact',
    aangemaakt: hourAgo(1),
    dag: '2026-12-01',
    onderwerp: 'vraag',
    naam: 'Proefpersoon Verzonnen',
    email: 'test@example.org',
    bericht: 'Een verzonnen vraag.',
    extra: null,
    status_hoofd: 'wacht',
    status_tweede: 'wacht',
    pogingen: 1,
    laatste_poging: hourAgo(1),
    geanonimiseerd_op: null,
    ...r,
  }
  d1.db
    .prepare(
      `INSERT INTO berichten (id, soort, aangemaakt, dag, onderwerp, naam, email, bericht, extra, status_hoofd, status_tweede, pogingen, laatste_poging, geanonimiseerd_op)
       VALUES (:id, :soort, :aangemaakt, :dag, :onderwerp, :naam, :email, :bericht, :extra, :status_hoofd, :status_tweede, :pogingen, :laatste_poging, :geanonimiseerd_op)`,
    )
    .run(row)
  return row.id
}
const row = (d1, id) => ({ ...d1.db.prepare('SELECT * FROM berichten WHERE id = ?').get(id) })

function makeEnv({ d1 = makeD1(), pdf = true } = {}) {
  return {
    RESEND_API_KEY: 'proef-sleutel',
    BREVO_API_KEY: 'proef-brevo-sleutel',
    BREVO_LIJST_ID: '4',
    BLADMUZIEK: {
      get: async (key) =>
        pdf && key === 'bladmuziek/hart-van-glas.pdf'
          ? { size: PDF.length, arrayBuffer: async () => PDF.buffer }
          : null,
    },
    ...(d1 ? { BERICHTEN: d1 } : {}),
  }
}

// Nagebootste fetch voor Resend (een uitkomst per mail) en Brevo (een uitkomst per aanroep)
function makeFetch(resend = [], brevo = []) {
  let n = 0
  let b = 0
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('brevo')) {
      const resultB = brevo[b++] ?? 201
      if (resultB === 'netwerk') throw new Error('geen verbinding')
      return new Response(JSON.stringify(resultB === 400 ? { code: 'duplicate_parameter' } : {}), {
        status: resultB,
      })
    }
    const off = resend[n++] ?? 200
    if (off === 'netwerk') throw new Error('geen verbinding')
    return new Response('{}', { status: off })
  }
}
const run = (env, resend = [], now = NOW, brevo = []) =>
  maintenance(env, { list: LIST, fetch: makeFetch(resend, brevo) }, now)
const mails = () =>
  calls
    .filter((g) => g.url.includes('resend'))
    .map((g) => ({
      ...JSON.parse(g.init.body),
      key: g.init.headers['idempotency-key'],
    }))
const signups = () =>
  calls
    .filter((g) => g.url.includes('brevo'))
    .map((g) => ({ methode: g.init.method, url: g.url, body: JSON.parse(g.init.body) }))

beforeEach(() => {
  calls = []
  logLines = []
  sqls = []
  origineel = { log: console.log, error: console.error, warn: console.warn }
  for (const k of ['log', 'error', 'warn']) console[k] = (...a) => logLines.push(a.join(' '))
})
afterEach(() => Object.assign(console, origineel))

describe('opnieuw versturen', () => {
  test('contact: de mail aan Mariëlle en daarna de bevestiging, met de Idempotency-Key van het bericht', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {
      extra: JSON.stringify({ plaats: 'Verzonnen-stad' }),
      onderwerp: 'boeking',
    })
    const result = await run(env)
    assert.deepEqual(result, { expired: 0, repeated: 1, deleted: 0, anonymized: 0 })
    const m = mails()
    assert.equal(m.length, 2)
    assert.deepEqual(m[0].to, ['hallo@mariellemadern.nl'])
    assert.equal(m[0].reply_to, 'test@example.org')
    assert.equal(m[0].subject, 'Contactformulier: Boeking (Proefpersoon Verzonnen)')
    assert.match(m[0].text, /Plaats: Verzonnen-stad/)
    assert.equal(m[0].key, `${id}-hoofd`)
    assert.deepEqual(m[1].to, ['test@example.org'])
    assert.equal(m[1].key, `${id}-tweede`)
    const r = row(env.BERICHTEN, id)
    assert.deepEqual([r.status_hoofd, r.status_tweede, r.pogingen], ['verzonden', 'verzonden', 3])
  })

  test('alleen de tweede mail nog open: de hoofdmail wordt niet opnieuw verstuurd (geen dubbele mail)', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, { status_hoofd: 'verzonden', status_tweede: 'wacht' })
    await run(env)
    const m = mails()
    assert.equal(m.length, 1)
    assert.deepEqual(m[0].to, ['test@example.org'])
    assert.equal(row(env.BERICHTEN, id).status_tweede, 'verzonden')
    // een bericht dat klaar is wordt niet aangeraakt
    calls = []
    set(env.BERICHTEN, { status_hoofd: 'verzonden', status_tweede: 'verzonden' })
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('bladmuziek: de pdf wordt opnieuw uit de bucket gelezen, de mail gaat naar de bezoeker, de aanmelding bij Brevo daarna', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      dag: '2026-11-30',
      extra: JSON.stringify({ nieuwsbrief: true }),
    })
    await run(env)
    const m = mails()
    assert.equal(m.length, 1)
    assert.deepEqual(m[0].to, ['test@example.org'])
    assert.equal(m[0].subject, 'De bladmuziek van Hart van glas')
    assert.equal(m[0].attachments[0].filename, 'bladmuziek-hart-van-glas.pdf')
    assert.equal(Buffer.from(m[0].attachments[0].content, 'base64').toString(), '%PDF-1.4\n')
    assert.equal(m[0].key, `${id}-hoofd`)
    // geen mail aan Mariëlle meer; wel één aanmelding bij Brevo, met de dag van de eerste aanvraag
    assert.ok(m.every((x) => !x.to.includes('hallo@mariellemadern.nl')))
    const b = signups()
    assert.equal(b.length, 1)
    assert.deepEqual(b[0].body, {
      email: 'test@example.org',
      listIds: [4],
      attributes: {
        FIRSTNAME: 'Proefpersoon Verzonnen',
        BRON: 'bladmuziek:hart-van-glas',
        AANGEMELD_OP: '2026-11-30',
      },
    })
    assert.deepEqual(
      [row(env.BERICHTEN, id).status_hoofd, row(env.BERICHTEN, id).status_tweede],
      ['verzonden', 'verzonden'],
    )
  })

  test('alleen de aanmelding bij Brevo is nog open: de pdf wordt niet opnieuw verstuurd (geen dubbele mail)', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      extra: '{"nieuwsbrief":true}',
      status_hoofd: 'verzonden',
      status_tweede: 'wacht',
    })
    await run(env)
    assert.equal(mails().length, 0)
    assert.equal(signups().length, 1)
    assert.equal(row(env.BERICHTEN, id).status_tweede, 'verzonden')
  })

  test('Brevo mislukt tijdelijk (500, 401, 429, geen verbinding): wacht blijft staan en de volgende keer wordt het opnieuw geprobeerd', async () => {
    for (const off of [500, 401, 429, 'netwerk']) {
      const env = makeEnv()
      const id = set(env.BERICHTEN, {
        soort: 'bladmuziek',
        onderwerp: 'hart-van-glas',
        bericht: null,
        extra: '{"nieuwsbrief":true}',
        status_hoofd: 'verzonden',
        status_tweede: 'wacht',
      })
      calls = []
      await run(env, [], NOW, [off])
      assert.equal(row(env.BERICHTEN, id).status_tweede, 'wacht', String(off))
      assert.equal(row(env.BERICHTEN, id).pogingen, 2)
      // de volgende keer lukt het
      calls = []
      await run(env, [], new Date(NOW.getTime() + 300_000), [201])
      assert.equal(row(env.BERICHTEN, id).status_tweede, 'verzonden', String(off))
      assert.equal(signups().length, 1)
    }
  })

  test('Brevo keurt het adres voorgoed af: mislukt, en niet opnieuw proberen', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      extra: '{"nieuwsbrief":true}',
      status_hoofd: 'verzonden',
      status_tweede: 'wacht',
    })
    await run(env, [], NOW, [404])
    assert.equal(row(env.BERICHTEN, id).status_tweede, 'mislukt')
    calls = []
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('Brevo blijft 24 uur weg: daarna mislukt, en er wordt niet meer geprobeerd', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      aangemaakt: hourAgo(25),
      extra: '{"nieuwsbrief":true}',
      status_hoofd: 'verzonden',
      status_tweede: 'wacht',
    })
    const result = await run(env)
    assert.equal(result.expired, 1)
    assert.equal(calls.length, 0)
    assert.equal(row(env.BERICHTEN, id).status_tweede, 'mislukt')
  })

  test('de nieuwsbrief is niet ingesteld (geen sleutel of lijstnummer): geen aanroep, de aanmelding wacht', async () => {
    for (const away of ['BREVO_API_KEY', 'BREVO_LIJST_ID']) {
      const env = makeEnv()
      delete env[away]
      const id = set(env.BERICHTEN, {
        soort: 'bladmuziek',
        onderwerp: 'hart-van-glas',
        bericht: null,
        extra: '{"nieuwsbrief":true}',
        status_hoofd: 'verzonden',
        status_tweede: 'wacht',
      })
      calls = []
      await run(env)
      assert.equal(calls.length, 0)
      assert.equal(row(env.BERICHTEN, id).status_tweede, 'wacht')
    }
  })

  test('de pdf is weg of het nummer staat niet meer in de lijst: mislukt, geen mail', async () => {
    const env = makeEnv({ pdf: false })
    const id = set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      extra: '{"nieuwsbrief":true}',
    })
    await run(env)
    assert.equal(calls.length, 0)
    assert.deepEqual(
      [row(env.BERICHTEN, id).status_hoofd, row(env.BERICHTEN, id).status_tweede],
      ['mislukt', 'mislukt'],
    )
    const env2 = makeEnv()
    const id2 = set(env2.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'bestaat-niet',
      bericht: null,
      extra: '{}',
    })
    await run(env2)
    assert.equal(row(env2.BERICHTEN, id2).status_hoofd, 'mislukt')
  })

  test('de mail mislukt weer tijdelijk: het blijft op wacht staan en de volgende keer wordt het opnieuw geprobeerd', async () => {
    for (const off of [500, 429, 'netwerk']) {
      const env = makeEnv()
      const id = set(env.BERICHTEN, {})
      calls = []
      await run(env, [off])
      assert.equal(calls.length, 1, String(off))
      assert.equal(row(env.BERICHTEN, id).status_hoofd, 'wacht', String(off))
      assert.equal(row(env.BERICHTEN, id).status_tweede, 'wacht')
      assert.equal(row(env.BERICHTEN, id).pogingen, 2)
      // de volgende keer lukt het
      calls = []
      await run(env, [200, 200])
      assert.deepEqual(
        [row(env.BERICHTEN, id).status_hoofd, row(env.BERICHTEN, id).status_tweede],
        ['verzonden', 'verzonden'],
      )
    }
  })

  test('de mail mislukt voorgoed (een andere 4xx): mislukt, en de bevestiging wordt niet meer verstuurd', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {})
    await run(env, [422])
    assert.equal(calls.length, 1)
    assert.deepEqual(
      [row(env.BERICHTEN, id).status_hoofd, row(env.BERICHTEN, id).status_tweede],
      ['mislukt', 'mislukt'],
    )
  })

  test('hooguit 20 berichten per keer, de oudste eerst', async () => {
    const env = makeEnv()
    const ids = []
    for (let i = 0; i < 25; i++)
      ids.push(
        set(env.BERICHTEN, { aangemaakt: hourAgo(20 - i * 0.5), status_tweede: 'verzonden' }),
      )
    const result = await run(env)
    assert.equal(result.repeated, 20)
    assert.equal(calls.length, 20)
    const sent = ids.filter((id) => row(env.BERICHTEN, id).status_hoofd === 'verzonden')
    assert.deepEqual(sent, ids.slice(0, 20))
  })

  test('een fout bij één bericht houdt de andere niet tegen', async () => {
    const env = makeEnv()
    const broken = set(env.BERICHTEN, { aangemaakt: hourAgo(5), extra: '{kapot-json' })
    const good = set(env.BERICHTEN, { aangemaakt: hourAgo(4) })
    const result = await run(env)
    assert.equal(result.repeated, 1)
    assert.equal(row(env.BERICHTEN, broken).status_hoofd, 'wacht')
    assert.equal(row(env.BERICHTEN, good).status_hoofd, 'verzonden')
  })
})

describe('na 24 uur: mislukt', () => {
  test('wat na 24 uur nog op wacht staat wordt mislukt en niet meer geprobeerd; wat klaar is blijft', async () => {
    const env = makeEnv()
    const old = set(env.BERICHTEN, { aangemaakt: hourAgo(25) })
    const oldHalf = set(env.BERICHTEN, {
      aangemaakt: hourAgo(26),
      status_hoofd: 'verzonden',
      status_tweede: 'wacht',
    })
    const done = set(env.BERICHTEN, {
      aangemaakt: hourAgo(30),
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
    })
    const result = await run(env)
    assert.equal(result.expired, 2)
    assert.equal(calls.length, 0)
    assert.deepEqual(
      [row(env.BERICHTEN, old).status_hoofd, row(env.BERICHTEN, old).status_tweede],
      ['mislukt', 'mislukt'],
    )
    assert.deepEqual(
      [row(env.BERICHTEN, oldHalf).status_hoofd, row(env.BERICHTEN, oldHalf).status_tweede],
      ['verzonden', 'mislukt'],
    )
    assert.deepEqual(
      [row(env.BERICHTEN, done).status_hoofd, row(env.BERICHTEN, done).status_tweede],
      ['verzonden', 'verzonden'],
    )
  })
})

describe('anonimiseren na 30 dagen', () => {
  test('naam, adres, bericht en extra verdwijnen; dag, soort, onderwerp en statussen blijven', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {
      dag: '2026-10-25',
      aangemaakt: '2026-10-25T09:30:00.000Z',
      onderwerp: 'boeking',
      extra: '{"plaats":"Verzonnen-stad"}',
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
    })
    const result = await run(env)
    assert.equal(result.anonymized, 1)
    const r = row(env.BERICHTEN, id)
    assert.deepEqual(r, {
      id,
      soort: 'contact',
      aangemaakt: '2026-10-25',
      dag: '2026-10-25',
      onderwerp: 'boeking',
      naam: null,
      email: null,
      bericht: null,
      extra: null,
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
      pogingen: null,
      laatste_poging: null,
      geanonimiseerd_op: '2026-12-01',
    })
    // een tweede keer verandert er niets meer
    assert.equal((await run(env)).anonymized, 0)
  })

  test('de grens ligt op 30 dagen (dag in Europe/Amsterdam): jonger blijft leesbaar', async () => {
    const env = makeEnv()
    const young = set(env.BERICHTEN, {
      dag: '2026-11-02',
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
    }) // 29 dagen
    const limit = set(env.BERICHTEN, {
      dag: '2026-11-01',
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
    }) // 30 dagen
    const old = set(env.BERICHTEN, {
      dag: '2026-10-31',
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
    }) // 31 dagen
    await run(env)
    assert.equal(row(env.BERICHTEN, young).naam, 'Proefpersoon Verzonnen')
    assert.equal(row(env.BERICHTEN, limit).naam, 'Proefpersoon Verzonnen')
    assert.equal(row(env.BERICHTEN, old).naam, null)
  })

  test('ook mislukte berichten worden geanonimiseerd; berichten die nog op wacht staan niet', async () => {
    const env = makeEnv()
    const failed = set(env.BERICHTEN, {
      dag: '2026-10-01',
      status_hoofd: 'mislukt',
      status_tweede: 'mislukt',
    })
    // een oud bericht dat op wacht staat wordt eerst mislukt (na 24 uur), dan geanonimiseerd, in dezelfde keer
    const expired = set(env.BERICHTEN, {
      dag: '2026-10-01',
      aangemaakt: '2026-10-01T10:00:00.000Z',
    })
    await run(env)
    assert.equal(row(env.BERICHTEN, failed).email, null)
    assert.equal(row(env.BERICHTEN, expired).email, null)
    assert.equal(row(env.BERICHTEN, expired).status_hoofd, 'mislukt')
    assert.equal(calls.length, 0)
  })

  test('de statistiek blijft: de aantallen per onderwerp en maand na het anonimiseren', async () => {
    const env = makeEnv()
    for (const [dag, onderwerp] of [
      ['2026-10-01', 'spiegel'],
      ['2026-10-02', 'spiegel'],
      ['2026-10-03', 'in-het-licht'],
    ])
      set(env.BERICHTEN, {
        soort: 'bladmuziek',
        dag,
        onderwerp,
        bericht: null,
        status_hoofd: 'verzonden',
        status_tweede: 'nvt',
      })
    await run(env)
    const count = env.BERICHTEN.db
      .prepare(
        "SELECT onderwerp, count(*) AS n FROM berichten WHERE soort = 'bladmuziek' GROUP BY onderwerp ORDER BY onderwerp",
      )
      .all()
      .map((r) => ({ ...r }))
    assert.deepEqual(count, [
      { onderwerp: 'in-het-licht', n: 1 },
      { onderwerp: 'spiegel', n: 2 },
    ])
    assert.equal(
      env.BERICHTEN.db.prepare('SELECT count(*) AS n FROM berichten WHERE email IS NOT NULL').get()
        .n,
      0,
    )
  })
})

describe('de alinea over de nieuwsbrief in de herhaalde mail met de bladmuziek', () => {
  const PARAGRAPH =
    'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.'
  const sheetMusicRow = (env, extra) =>
    set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      extra,
      status_hoofd: 'wacht',
      status_tweede: extra.includes('true') ? 'wacht' : 'nvt',
    })

  test('met het vakje: de herhaalde mail bevat de alinea (platte tekst en HTML) vóór "Liefs,"', async () => {
    const env = makeEnv()
    sheetMusicRow(env, '{"nieuwsbrief":true}')
    await run(env)
    const [mail] = mails()
    assert.ok(mail.text.includes(PARAGRAPH) && mail.html.includes(`<p>${PARAGRAPH}</p>`))
    assert.ok(mail.text.indexOf(PARAGRAPH) < mail.text.indexOf('Liefs,'))
  })
  test('zonder het vakje: de herhaalde mail heeft de alinea niet', async () => {
    const env = makeEnv()
    sheetMusicRow(env, '{"nieuwsbrief":false}')
    await run(env)
    const [mail] = mails()
    assert.ok(!mail.text.includes('nieuwsbrief') && !mail.html.includes('nieuwsbrief'))
  })
})

describe('de naam bij het vakje bij de bladmuziek (opnieuw proberen)', () => {
  const rowWithCheckbox = (env, r = {}) =>
    set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      extra: '{"nieuwsbrief":true}',
      status_hoofd: 'verzonden',
      status_tweede: 'wacht',
      ...r,
    })
  const attributes = () => signups()[0].body.attributes

  test('de hele naam uit de rij gaat in FIRSTNAME, LASTNAME blijft leeg', async () => {
    const env = makeEnv()
    rowWithCheckbox(env, { naam: "Marie-Louise D'Hondt" })
    await run(env)
    assert.equal(attributes().FIRSTNAME, "Marie-Louise D'Hondt")
    assert.ok(!('LASTNAME' in attributes()))
  })
  test('een naam tot 80 tekens mag, een langere of ongewone naam wordt weggelaten en de aanmelding gaat door', async () => {
    for (const [naam, along] of [
      ['a'.repeat(80), true],
      ['a'.repeat(81), false],
      ['http://kwaad.example', false],
      ['Anna 2', false],
      [null, false],
    ]) {
      const env = makeEnv()
      const id = rowWithCheckbox(env, { naam })
      calls = []
      await run(env)
      assert.equal('FIRSTNAME' in attributes(), along, String(naam))
      assert.equal(row(env.BERICHTEN, id).status_tweede, 'verzonden', String(naam))
    }
  })
  test('de naam blijft in de rij zolang de aanvraag (30 dagen), ook na een gelukte aanmelding: alleen het losse formulier wist meteen', async () => {
    const env = makeEnv()
    const id = rowWithCheckbox(env, { naam: 'Anna Jansen' })
    await run(env)
    const r = row(env.BERICHTEN, id)
    assert.equal(r.naam, 'Anna Jansen')
    assert.equal(r.email, 'test@example.org')
  })
})

describe('aanmeldingen voor de nieuwsbrief via het losse formulier', () => {
  const nieuwsbrief = (env, r = {}) =>
    set(env.BERICHTEN, {
      soort: 'nieuwsbrief',
      onderwerp: 'formulier',
      naam: 'Anna',
      bericht: null,
      extra: JSON.stringify({ achternaam: 'Jansen' }),
      status_hoofd: 'wacht',
      status_tweede: 'nvt',
      dag: '2026-11-30',
      ...r,
    })
  const empty = (d1, id) => {
    const x = row(d1, id)
    return [x.naam, x.email, x.bericht, x.extra]
  }

  test('opnieuw proberen: één aanroep naar Brevo met adres, voornaam (naam) en achternaam (extra) en de dag van de eerste keer; daarna gewist', async () => {
    const env = makeEnv()
    const id = nieuwsbrief(env)
    await run(env)
    assert.equal(mails().length, 0)
    const b = signups()
    assert.equal(b.length, 1)
    assert.deepEqual(b[0].body, {
      email: 'test@example.org',
      listIds: [4],
      attributes: {
        FIRSTNAME: 'Anna',
        LASTNAME: 'Jansen',
        BRON: 'formulier',
        AANGEMELD_OP: '2026-11-30',
      },
    })
    const r = row(env.BERICHTEN, id)
    assert.equal(r.status_hoofd, 'verzonden')
    assert.deepEqual(empty(env.BERICHTEN, id), [null, null, null, null])
  })

  test('alleen het adres: geen namen in de aanroep', async () => {
    const env = makeEnv()
    nieuwsbrief(env, { naam: null, extra: null })
    await run(env)
    assert.deepEqual(signups()[0].body.attributes, {
      BRON: 'formulier',
      AANGEMELD_OP: '2026-11-30',
    })
  })

  test('Brevo weer tijdelijk weg: de rij wacht met adres en namen; de volgende keer lukt het en dan zijn ze gewist', async () => {
    for (const off of [500, 401, 429, 'netwerk']) {
      const env = makeEnv()
      const id = nieuwsbrief(env)
      calls = []
      await run(env, [], NOW, [off])
      let r = row(env.BERICHTEN, id)
      assert.equal(r.status_hoofd, 'wacht', String(off))
      assert.equal(r.email, 'test@example.org')
      assert.equal(r.naam, 'Anna')
      assert.equal(r.pogingen, 2)
      calls = []
      await run(env, [], new Date(NOW.getTime() + 300_000), [201])
      r = row(env.BERICHTEN, id)
      assert.equal(r.status_hoofd, 'verzonden', String(off))
      assert.deepEqual(empty(env.BERICHTEN, id), [null, null, null, null])
    }
  })

  test('Brevo keurt het adres voorgoed af: mislukt, meteen gewist, niet opnieuw proberen', async () => {
    const env = makeEnv()
    const id = nieuwsbrief(env)
    await run(env, [], NOW, [404])
    assert.equal(row(env.BERICHTEN, id).status_hoofd, 'mislukt')
    assert.deepEqual(empty(env.BERICHTEN, id), [null, null, null, null])
    calls = []
    await run(env)
    assert.equal(calls.length, 0)
  })

  test('na 24 uur: mislukt en in dezelfde run gewist, zonder nog een aanroep', async () => {
    const env = makeEnv()
    const id = nieuwsbrief(env, { aangemaakt: hourAgo(25) })
    const result = await run(env)
    assert.equal(result.expired, 1)
    assert.equal(result.deleted, 1)
    assert.equal(calls.length, 0)
    assert.equal(row(env.BERICHTEN, id).status_hoofd, 'mislukt')
    assert.deepEqual(empty(env.BERICHTEN, id), [null, null, null, null])
  })

  test('vangnet: een klaar bericht waar het wissen niet lukte, wordt door de Cron alsnog gewist', async () => {
    const env = makeEnv()
    const id = nieuwsbrief(env, { status_hoofd: 'verzonden' })
    const result = await run(env)
    assert.equal(result.deleted, 1)
    assert.equal(calls.length, 0)
    assert.deepEqual(empty(env.BERICHTEN, id), [null, null, null, null])
    // en een volgende keer is er niets meer te doen
    assert.equal((await run(env)).deleted, 0)
  })

  test('het wissen raakt alleen nieuwsbrief-rijen die klaar zijn: een bladmuziekaanvraag en een rij die wacht blijven', async () => {
    const env = makeEnv()
    const sheet = set(env.BERICHTEN, {
      soort: 'bladmuziek',
      onderwerp: 'hart-van-glas',
      bericht: null,
      extra: '{"nieuwsbrief":true}',
      status_hoofd: 'verzonden',
      status_tweede: 'verzonden',
    })
    const contact = set(env.BERICHTEN, { status_hoofd: 'verzonden', status_tweede: 'verzonden' })
    const pending = nieuwsbrief(env)
    await run(env, [], NOW, [500])
    assert.equal(row(env.BERICHTEN, sheet).email, 'test@example.org')
    assert.equal(row(env.BERICHTEN, contact).email, 'test@example.org')
    assert.equal(row(env.BERICHTEN, pending).email, 'test@example.org')
  })

  test('de contact- en bladmuziekstappen werken nog (geen invloed op andere soorten)', async () => {
    const env = makeEnv()
    const id = set(env.BERICHTEN, {})
    await run(env)
    assert.equal(mails().length, 2)
    assert.equal(row(env.BERICHTEN, id).status_tweede, 'verzonden')
    assert.equal(signups().length, 0)
  })

  test('niet ingesteld (geen sleutel of lijstnummer): geen aanroep, de rij wacht met zijn gegevens', async () => {
    for (const away of ['BREVO_API_KEY', 'BREVO_LIJST_ID']) {
      const env = makeEnv()
      delete env[away]
      const id = nieuwsbrief(env)
      calls = []
      await run(env)
      assert.equal(calls.length, 0)
      assert.equal(row(env.BERICHTEN, id).status_hoofd, 'wacht')
      assert.equal(row(env.BERICHTEN, id).email, 'test@example.org')
    }
  })

  test('na 30 dagen is er van een klaar bericht alleen dag, soort, bron en status over', async () => {
    const env = makeEnv()
    const id = nieuwsbrief(env, { dag: '2026-10-01', status_hoofd: 'verzonden' })
    await run(env)
    const r = row(env.BERICHTEN, id)
    assert.deepEqual(
      [r.soort, r.onderwerp, r.status_hoofd],
      ['nieuwsbrief', 'formulier', 'verzonden'],
    )
    assert.ok(r.geanonimiseerd_op)
    assert.deepEqual(empty(env.BERICHTEN, id), [null, null, null, null])
  })
})

describe('veilig', () => {
  test('zonder binding: niets doen', async () => {
    assert.deepEqual(await run(makeEnv({ d1: null })), {
      expired: 0,
      repeated: 0,
      deleted: 0,
      anonymized: 0,
    })
    assert.equal(calls.length, 0)
  })

  test('een fout in één stap houdt de andere niet tegen, niets gelogd, en de uitkomst bevat alleen aantallen', async () => {
    const d1 = makeD1({ failOn: 'SELECT id' })
    const env = makeEnv({ d1 })
    set(d1, { dag: '2026-10-01', status_hoofd: 'verzonden', status_tweede: 'verzonden' })
    const result = await run(env)
    assert.deepEqual(result, { expired: 0, repeated: 0, deleted: 0, anonymized: 1 })
    assert.deepEqual(logLines, [])
    for (const v of Object.values(result)) assert.equal(typeof v, 'number')
  })

  test('alle opdrachten zijn vast en gebruiken parameters: geen gegevens van bezoekers in de SQL', async () => {
    const env = makeEnv()
    set(env.BERICHTEN, { naam: "Robert'); DROP TABLE berichten;--", bericht: 'geheim-bericht-xyz' })
    await run(env)
    assert.ok(sqls.length >= 4)
    for (const sql of sqls)
      assert.ok(!/Robert|DROP TABLE|geheim-bericht|test@example|Proefpersoon/.test(sql), sql)
    assert.equal(env.BERICHTEN.db.prepare('SELECT count(*) AS n FROM berichten').get().n, 1)
  })

  test('de mails bevatten geen opgeslagen gegevens buiten wat de mail zelf nodig heeft: de bevestiging blijft vaste tekst', async () => {
    const env = makeEnv()
    set(env.BERICHTEN, {
      naam: 'Verzonnen <b>Naam</b>',
      bericht: 'Klik op https://kwaad.example nu',
      status_hoofd: 'verzonden',
    })
    await run(env)
    const bevestiging = mails()[0]
    assert.deepEqual(bevestiging.to, ['test@example.org'])
    const everything = JSON.stringify(bevestiging)
    for (const verboden of ['Verzonnen', 'kwaad.example', '<b>'])
      assert.ok(!everything.includes(verboden), verboden)
  })
})
