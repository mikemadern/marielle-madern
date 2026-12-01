// Records what the Worker does for a fixed set of requests, so a rename can be proven not to change behaviour.
// Everything is simulated (Resend, Brevo, Turnstile, the rate limiters, R2 and an in-memory SQLite as D1): no real call
// leaves the machine and no key is needed; all names and addresses are made up. Per scenario it records the response
// (status, headers, body), every outgoing call (url, method, headers, raw body: so mails are compared byte for byte),
// every SQL statement with its bound values, the table rows afterwards, the rate-limit keys and the log lines.
// Time and UUIDs are fixed, so two runs of the same code give the same record.
//
// Usage: node scripts/rename/worker-golden.mjs [--root <repo dir>] [--out golden.json]
//        node scripts/rename/worker-golden.mjs [--root <repo dir>] --check scripts/rename/reference/worker-golden.json
// --set key=value changes a name in NAMES (for example --set fileStorage=storage.mjs after the files were renamed).
// With --check the record is compared with the file and the exit code is 1 when anything differs.
// The scenario names, field names and environment names below are the ones of the code at PR 0 (Dutch). The rename in
// the Worker interface (PR 4) changes the NAMES table, nothing else.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'

export const NAMES = {
  // request fields
  name: 'name',
  email: 'email',
  subject: 'subject',
  message: 'message',
  token: 'token',
  track: 'track',
  newsletter: 'newsletter',
  firstName: 'firstName',
  lastName: 'lastName',
  // paths
  pathSheetMusic: '/api/sheet-music',
  pathContact: '/api/contact',
  pathNewsletter: '/api/newsletter',
  // environment
  ctxEnabled: 'CONTACT_ENABLED',
  newsletterEnabled: 'NEWSLETTER_ENABLED',
  bucket: 'SHEET_MUSIC',
  db: 'MESSAGES',
  limitIp: 'RATE_LIMIT_IP',
  limitAddress: 'RATE_LIMIT_ADDRESS',
  limitGeneral: 'RATE_LIMIT_GLOBAL',
  limitContactIp: 'RATE_LIMIT_CONTACT_IP',
  limitContactAddress: 'RATE_LIMIT_CONTACT_ADDRESS',
  limitContactGeneral: 'RATE_LIMIT_CONTACT_GLOBAL',
  limitNewsletterIp: 'RATE_LIMIT_NEWSLETTER_IP',
  limitNewsletterAddress: 'RATE_LIMIT_NEWSLETTER_ADDRESS',
  limitNewsletterGeneral: 'RATE_LIMIT_NEWSLETTER_GLOBAL',
  brevoList: 'BREVO_LIST_ID',
  enabledValue: 'on',
  // booking fields
  dateTime: 'dateTime',
  place: 'place',
  occasion: 'occasion',
  count: 'audience',
  times: 'playTimes',
  budget: 'budget',
  // subjects and track slug
  subjectQuestion: 'question',
  subjectBooking: 'booking',
  slug: 'hart-van-glas',
  // Turnstile actions
  actionSheetMusic: 'sheet-music',
  actionContact: 'contact',
  actionNewsletter: 'newsletter',
  // table, its columns and the values in it
  columnKind: 'kind',
  columnDay: 'day',
  columnSubject: 'subject',
  columnName: 'name',
  columnMessage: 'message',
  kindContact: 'contact',
  kindNewsletter: 'newsletter',
  kindSheetMusic: 'sheet_music',
  statusNotApplicable: 'not_applicable',
  statusSent: 'sent',
  sourceForm: 'form',
  r2Prefix: 'sheet-music',
  table: 'messages',
  orderColumn: 'created_at',
  statusPending: 'pending',
  createdColumn: 'created_at',
  statusPrimary: 'status_primary',
  statusSecondary: 'status_secondary',
  // module files and exports of the Worker
  fileApi: 'api.mjs',
  fileStorage: 'storage.mjs',
  fileMaintenance: 'maintenance.mjs',
  exportHandle: 'handle',
  exportMaintenance: 'maintenance',
  exportSchema: 'SCHEMA',
  depsList: 'list',
}

const N = NAMES
// --vocabulary old: the names of the Worker before step 4 (the record of the old Worker, to be translated and compared with map-worker.mjs)
if (process.argv.includes('--vocabulary')) {
  const which = process.argv[process.argv.indexOf('--vocabulary') + 1]
  const { OLD_NAMES, NEW_NAMES } = await import('./worker-recorder-names.mjs')
  const table = which === 'old' ? OLD_NAMES : which === 'new' ? NEW_NAMES : null
  if (!table) throw new Error('--vocabulary is old or new')
  Object.assign(NAMES, table)
}
// Overrides on the command line (--set key=value, repeatable) change names in NAMES: used when a rename step has changed them
{
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== '--set') continue
    const [key, ...value] = argv[i + 1].split('=')
    if (!(key in NAMES)) throw new Error(`Unknown name in NAMES: ${key}`)
    NAMES[key] = value.join('=')
  }
}
const NOW = new Date('2026-11-24T10:00:00Z')
const HOST = 'mariellemadern.nl'
const LIST = { [N.slug]: { title: 'Hart van glas' } }
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10])

const GOOD = {
  sheet: {
    [N.name]: 'Proefpersoon Verzonnen',
    [N.email]: 'test@example.org',
    [N.track]: N.slug,
    [N.token]: 'proef',
    [N.newsletter]: false,
  },
  contact: {
    [N.name]: 'Proefpersoon Verzonnen',
    [N.email]: 'test@example.org',
    [N.subject]: N.subjectQuestion,
    [N.message]: 'Een verzonnen vraag over een optreden.',
    [N.token]: 'proef',
  },
  newsletter: { [N.email]: 'test@example.org', [N.token]: 'proef' },
}
const BOOKING = {
  [N.dateTime]: 'een zondag in maart',
  [N.place]: 'Verzonnen-stad',
  [N.occasion]: 'kerkdienst',
  [N.count]: 'ongeveer 200',
  [N.times]: 'start om 10 uur, een uur',
  [N.budget]: 'nog niet bekend',
}

// Each scenario: endpoint, body (object, string or null), options for the request, and options for the simulation
const SCENARIOS = [
  ['sheet: ok', 'sheet', GOOD.sheet],
  ['sheet: ok with newsletter', 'sheet', { ...GOOD.sheet, [N.newsletter]: true }],
  [
    'sheet: ok with newsletter, Brevo refuses (400)',
    'sheet',
    { ...GOOD.sheet, [N.newsletter]: true },
    {},
    { brevo: [400] },
  ],
  [
    'sheet: ok with newsletter, Brevo unreachable',
    'sheet',
    { ...GOOD.sheet, [N.newsletter]: true },
    {},
    { brevo: ['network'] },
  ],
  ['sheet: unknown track', 'sheet', { ...GOOD.sheet, [N.track]: 'bestaat-niet' }],
  ['sheet: file missing in the bucket', 'sheet', GOOD.sheet, {}, { env: { bucket: 'empty' } }],
  ['sheet: invalid email', 'sheet', { ...GOOD.sheet, [N.email]: 'geen-adres' }],
  ['sheet: empty name', 'sheet', { ...GOOD.sheet, [N.name]: '  ' }],
  ['sheet: no token', 'sheet', { ...GOOD.sheet, [N.token]: '' }],
  ['sheet: Turnstile refuses', 'sheet', GOOD.sheet, {}, { turnstile: { success: false } }],
  [
    'sheet: Turnstile wrong action',
    'sheet',
    GOOD.sheet,
    {},
    { turnstile: { success: true, hostname: HOST, action: 'contact' } },
  ],
  [
    'sheet: Turnstile wrong host',
    'sheet',
    GOOD.sheet,
    {},
    { turnstile: { success: true, hostname: 'example.com', action: N.actionSheetMusic } },
  ],
  ['sheet: rate limit on the address', 'sheet', GOOD.sheet, {}, { limit: { address: false } }],
  ['sheet: rate limit on the ip', 'sheet', GOOD.sheet, {}, { limit: { ip: false } }],
  ['sheet: Resend temporary failure (503)', 'sheet', GOOD.sheet, {}, { resend: [503] }],
  ['sheet: Resend permanent failure (422)', 'sheet', GOOD.sheet, {}, { resend: [422] }],
  ['sheet: GET', 'sheet', null, { method: 'GET' }],
  ['sheet: wrong content type', 'sheet', JSON.stringify(GOOD.sheet), { type: 'text/plain' }],
  ['sheet: broken json', 'sheet', `{"${N.name}":`, {}],
  ['sheet: foreign origin', 'sheet', GOOD.sheet, { origin: 'https://example.com' }],
  ['sheet: too large', 'sheet', { ...GOOD.sheet, [N.name]: 'x'.repeat(30000) }],
  ['sheet: without database', 'sheet', GOOD.sheet, {}, { env: { db: 'none' } }],
  ['sheet: database broken', 'sheet', GOOD.sheet, {}, { env: { db: 'broken' } }],
  ['contact: ok question', 'contact', GOOD.contact],
  [
    'contact: ok booking',
    'contact',
    { ...GOOD.contact, [N.subject]: N.subjectBooking, ...BOOKING },
  ],
  ['contact: booking field ignored for a question', 'contact', { ...GOOD.contact, ...BOOKING }],
  [
    'contact: booking field too long',
    'contact',
    { ...GOOD.contact, [N.subject]: N.subjectBooking, [N.place]: 'p'.repeat(101) },
  ],
  ['contact: invalid subject', 'contact', { ...GOOD.contact, [N.subject]: 'iets-anders' }],
  ['contact: empty message', 'contact', { ...GOOD.contact, [N.message]: '' }],
  [
    'contact: message with control characters',
    'contact',
    { ...GOOD.contact, [N.message]: 'regel een\r\nregel twee\u0007\ttab' },
  ],
  ['contact: invalid email', 'contact', { ...GOOD.contact, [N.email]: 'a@b' }],
  ['contact: Turnstile refuses', 'contact', GOOD.contact, {}, { turnstile: { success: false } }],
  [
    'contact: Turnstile wrong action',
    'contact',
    GOOD.contact,
    {},
    { turnstile: { success: true, hostname: HOST, action: N.actionSheetMusic } },
  ],
  ['contact: rate limit general', 'contact', GOOD.contact, {}, { limit: { general: false } }],
  ['contact: Resend temporary failure (500)', 'contact', GOOD.contact, {}, { resend: [500] }],
  ['contact: second mail fails permanently', 'contact', GOOD.contact, {}, { resend: [200, 400] }],
  ['contact: switched off', 'contact', GOOD.contact, {}, { env: { enabled: false } }],
  ['contact: wrong enabled value', 'contact', GOOD.contact, {}, { env: { enabledValue: 'ja' } }],
  [
    'contact: missing secret',
    'contact',
    GOOD.contact,
    {},
    { env: { dropKeys: ['RESEND_API_KEY'] } },
  ],
  ['contact: PUT', 'contact', GOOD.contact, { method: 'PUT' }],
  ['contact: www host', 'contact', GOOD.contact, { host: `www.${HOST}` }],
  ['contact: foreign host', 'contact', GOOD.contact, { host: 'example.com' }],
  ['newsletter: ok', 'newsletter', GOOD.newsletter],
  [
    'newsletter: ok with names',
    'newsletter',
    { ...GOOD.newsletter, [N.firstName]: 'Proef', [N.lastName]: 'Persoon' },
  ],
  [
    'newsletter: name that is not plain is dropped',
    'newsletter',
    { ...GOOD.newsletter, [N.firstName]: '<b>x</b>', [N.lastName]: 5 },
  ],
  ['newsletter: invalid email', 'newsletter', { [N.email]: 'x', [N.token]: 'proef' }],
  ['newsletter: Brevo refuses (400)', 'newsletter', GOOD.newsletter, {}, { brevo: [400] }],
  ['newsletter: Brevo unreachable', 'newsletter', GOOD.newsletter, {}, { brevo: ['network'] }],
  ['newsletter: Brevo rate limit (429)', 'newsletter', GOOD.newsletter, {}, { brevo: [429] }],
  [
    'newsletter: Turnstile refuses',
    'newsletter',
    GOOD.newsletter,
    {},
    { turnstile: { success: false } },
  ],
  ['newsletter: switched off', 'newsletter', GOOD.newsletter, {}, { env: { enabled: false } }],
  [
    'newsletter: rate limit on the address',
    'newsletter',
    GOOD.newsletter,
    {},
    { limit: { address: false } },
  ],
  ['unknown api path', 'other', {}, {}],
  ['not an api path', 'static', null, { method: 'GET' }],
]

const PATHS = {
  sheet: N.pathSheetMusic,
  contact: N.pathContact,
  newsletter: N.pathNewsletter,
  other: '/api/iets',
  static: '/over-mij/',
}

// ---- simulation -------------------------------------------------------------------------------------------------

function makeLimiter(allowed, log) {
  return {
    async limit({ key }) {
      log.push(key)
      return { success: allowed }
    },
  }
}

function makeD1(db, statements, broken, schema) {
  db.exec(schema)
  return {
    prepare(sql) {
      statements.push({ sql: sql.replace(/\s+/g, ' ').trim() })
      if (broken) throw new Error('database broken')
      const statement = db.prepare(sql)
      const entry = statements[statements.length - 1]
      return {
        bind: (...args) => {
          entry.binds = args
          return {
            run: async () => {
              const r = statement.run(...args)
              return { meta: { changes: Number(r.changes) } }
            },
            all: async () => ({ results: statement.all(...args).map((x) => ({ ...x })) }),
          }
        },
      }
    },
  }
}

function makeEnv(sim, state, schema) {
  const limit = { ip: true, address: true, general: true, ...sim.limit }
  const o = sim.env ?? {}
  const limiters = (names) =>
    Object.fromEntries(
      names.map((n, i) => [
        n,
        makeLimiter(limit[['ip', 'address', 'general'][i]], state.limitKeys),
      ]),
    )
  const env = {
    RESEND_API_KEY: 'proef-sleutel',
    TURNSTILE_SECRET: 'proef-geheim',
    BREVO_API_KEY: 'proef-brevo-sleutel',
    [N.brevoList]: '4',
    ...(o.enabled === false
      ? {}
      : {
          [N.ctxEnabled]: o.enabledValue ?? N.enabledValue,
          [N.newsletterEnabled]: o.enabledValue ?? N.enabledValue,
        }),
    [N.bucket]: {
      async get(key) {
        state.bucketKeys.push(key)
        return o.bucket === 'empty' || key !== `${N.r2Prefix}/${N.slug}.pdf`
          ? null
          : { size: PDF.length, arrayBuffer: async () => PDF.buffer }
      },
    },
    ...limiters([N.limitIp, N.limitAddress, N.limitGeneral]),
    ...limiters([N.limitContactIp, N.limitContactAddress, N.limitContactGeneral]),
    ...limiters([N.limitNewsletterIp, N.limitNewsletterAddress, N.limitNewsletterGeneral]),
  }
  if (o.db !== 'none') env[N.db] = makeD1(state.db, state.statements, o.db === 'broken', schema)
  for (const k of o.dropKeys ?? []) delete env[k]
  return env
}

function makeFetch(sim, calls) {
  const resend = [...(sim.resend ?? [])]
  const brevo = [...(sim.brevo ?? [])]
  return async (url, init = {}) => {
    const headers = Object.fromEntries(
      [...new Headers(init.headers ?? {})].sort(([a], [b]) => (a < b ? -1 : 1)),
    )
    calls.push({
      url: String(url),
      method: init.method ?? 'GET',
      headers,
      body: typeof init.body === 'string' ? init.body : (init.body ?? null),
    })
    if (String(url).includes('turnstile')) {
      return new Response(
        JSON.stringify(sim.turnstile ?? { success: true, hostname: HOST, action: sim.action }),
      )
    }
    if (String(url).includes('brevo')) {
      const out = brevo.shift() ?? 201
      if (out === 'network') throw new Error('no connection')
      return new Response(JSON.stringify(out === 400 ? { code: 'invalid_parameter' } : { id: 1 }), {
        status: out,
      })
    }
    const status = resend.shift() ?? 200
    return new Response(JSON.stringify({ id: 'proef' }), { status })
  }
}

const ACTIONS = {
  sheet: N.actionSheetMusic,
  contact: N.actionContact,
  newsletter: N.actionNewsletter,
}

function makeRequest(kind, body, req = {}) {
  const method = req.method ?? 'POST'
  const host = req.host ?? HOST
  return new Request(`https://${host}${PATHS[kind]}`, {
    method,
    headers: {
      origin: req.origin ?? `https://${host}`,
      'content-type': req.type ?? 'application/json',
      'cf-connecting-ip': '203.0.113.7',
    },
    ...(method === 'POST' || method === 'PUT'
      ? { body: typeof body === 'string' ? body : JSON.stringify(body) }
      : {}),
  })
}

async function headersOf(res) {
  return Object.fromEntries([...res.headers].sort(([a], [b]) => (a < b ? -1 : 1)))
}

// Fixed clock and UUIDs for the duration of one scenario
function freezeWorld() {
  const RealDate = Date
  let n = 0
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [NOW.getTime()]))
    }
    static now() {
      return NOW.getTime()
    }
  }
  const realUuid = crypto.randomUUID
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const saved = {}
  const lines = []
  for (const k of ['log', 'error', 'warn']) {
    saved[k] = console[k]
    // Node's own ExperimentalWarning for node:sqlite is not Worker output (and carries a process id)
    console[k] = (...a) => {
      if (!String(a[0]).includes('ExperimentalWarning')) lines.push(`${k}: ${a.join(' ')}`)
    }
  }
  return {
    lines,
    thaw() {
      globalThis.Date = RealDate
      crypto.randomUUID = realUuid
      Object.assign(console, saved)
    },
  }
}

const rowsOf = (db) =>
  db
    .prepare(`SELECT * FROM ${N.table} ORDER BY ${N.orderColumn}, id`)
    .all()
    .map((r) => ({ ...r }))

async function runScenario(modules, [title, kind, body, req = {}, sim = {}]) {
  const world = freezeWorld()
  try {
    const state = {
      db: new DatabaseSync(':memory:'),
      statements: [],
      limitKeys: [],
      bucketKeys: [],
    }
    const calls = []
    const env = makeEnv(sim, state, modules.schema)
    const fetchFn = makeFetch({ ...sim, action: ACTIONS[kind] }, calls)
    const response = await modules.handle(makeRequest(kind, body, req), env, {
      [N.depsList]: LIST,
      fetch: fetchFn,
    })
    return {
      title,
      response:
        response === null
          ? null
          : {
              status: response.status,
              headers: await headersOf(response),
              body: await response.text(),
            },
      calls,
      sql: state.statements,
      rows: o(sim).db === 'none' ? [] : rowsOf(state.db),
      limitKeys: state.limitKeys,
      bucketKeys: state.bucketKeys,
      log: world.lines,
    }
  } finally {
    world.thaw()
  }
}
const o = (sim) => sim.env ?? {}

// Maintenance (the cron): rows in several states, one run
async function runMaintenance(modules) {
  const world = freezeWorld()
  try {
    const state = {
      db: new DatabaseSync(':memory:'),
      statements: [],
      limitKeys: [],
      bucketKeys: [],
    }
    const env = makeEnv({}, state, modules.schema)
    const hours = (h) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
    const insert = state.db.prepare(
      `INSERT INTO ${N.table} (id, ${N.columnKind}, ${N.createdColumn}, ${N.columnDay}, ${N.columnSubject}, ${N.columnName}, email, ${N.columnMessage}, extra, ${N.statusPrimary}, ${N.statusSecondary}) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    const rows = [
      [
        'r1',
        N.kindContact,
        hours(1),
        '2026-11-24',
        N.subjectQuestion,
        'Een',
        'een@example.org',
        'vraag een',
        null,
        N.statusPending,
        N.statusNotApplicable,
      ],
      [
        'r2',
        N.kindContact,
        hours(30),
        '2026-11-23',
        N.subjectQuestion,
        'Twee',
        'twee@example.org',
        'vraag twee',
        null,
        N.statusPending,
        N.statusNotApplicable,
      ],
      [
        'r3',
        N.kindContact,
        hours(2),
        '2026-11-24',
        N.subjectBooking,
        'Drie',
        'drie@example.org',
        'boeking',
        JSON.stringify({ [N.place]: 'Verzonnen-stad' }),
        N.statusSent,
        N.statusPending,
      ],
      [
        'r4',
        N.kindNewsletter,
        hours(3),
        '2026-11-24',
        N.sourceForm,
        'Vier',
        'vier@example.org',
        null,
        JSON.stringify({ [N.lastName]: 'Persoon' }),
        N.statusPending,
        N.statusNotApplicable,
      ],
      [
        'r5',
        N.kindContact,
        hours(24 * 31),
        '2026-10-24',
        N.subjectQuestion,
        'Vijf',
        'vijf@example.org',
        'oud',
        null,
        N.statusSent,
        N.statusNotApplicable,
      ],
      [
        'r6',
        N.kindSheetMusic,
        hours(4),
        '2026-11-24',
        N.slug,
        'Zes',
        'zes@example.org',
        null,
        null,
        N.statusPending,
        N.statusPending,
      ],
    ]
    for (const r of rows) insert.run(...r)
    const calls = []
    await modules.maintenance(
      env,
      { [N.depsList]: LIST, fetch: makeFetch({ action: 'x', turnstile: {} }, calls) },
      NOW,
    )
    return {
      title: 'maintenance run',
      calls,
      sql: state.statements,
      rows: rowsOf(state.db),
      log: world.lines,
    }
  } finally {
    world.thaw()
  }
}

export async function recordGolden(root = process.cwd()) {
  const load = (file) => import(pathToFileURL(join(resolve(root), 'worker', file)).href)
  const api = await load(N.fileApi)
  const storage = await load(N.fileStorage)
  const maintenance = await load(N.fileMaintenance)
  const modules = {
    handle: api[N.exportHandle],
    schema: storage[N.exportSchema],
    maintenance: maintenance[N.exportMaintenance],
  }
  const records = []
  for (const scenario of SCENARIOS) records.push(await runScenario(modules, scenario))
  records.push(await runMaintenance(modules))
  return records
}

// Titles of the scenarios whose record differs between two recordings (or that exist in one only)
export function diffGolden(expected, actual) {
  const byTitle = (list) => new Map(list.map((r) => [r.title, JSON.stringify(r)]))
  const a = byTitle(expected)
  const b = byTitle(actual)
  const titles = [...new Set([...a.keys(), ...b.keys()])]
  return titles.filter((t) => a.get(t) !== b.get(t))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const flag = (name, fallback) => {
    const at = args.indexOf(name)
    return at === -1 ? fallback : args[at + 1]
  }
  const records = await recordGolden(flag('--root', process.cwd()))
  const check = flag('--check', null)
  if (check) {
    const different = diffGolden(JSON.parse(readFileSync(check, 'utf8')), records)
    console.log(
      different.length
        ? `different: ${different.length} of ${records.length} scenarios`
        : `equal to ${check} (${records.length} scenarios)`,
    )
    for (const t of different) console.log(`  ${t}`)
    process.exit(different.length ? 1 : 0)
  }
  const out = flag('--out', null)
  const text = `${JSON.stringify(records, null, 2)}\n`
  if (out) writeFileSync(out, text)
  else process.stdout.write(text)
  console.error(`${records.length} scenarios recorded${out ? ` in ${out}` : ''}`)
}
