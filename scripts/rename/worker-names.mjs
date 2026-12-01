// The names of step 4 (the Worker, its interface with the site, and the database), written out. This is the specification of the step:
// apply-worker.mjs applies it, map-worker.mjs translates a recording of the old Worker with it, so the two can be compared.
// Nothing here is derived from the glossary: an interface name is a decision, not a translation.

// Names of identifiers (variables, properties, keys of objects, columns of rows, bindings) that change everywhere in the code
export const IDENTIFIERS = {
  // fields of the request (the names in the body that the forms send and the Worker reads) and of the form controls
  naam: 'name',
  bericht: 'message',
  onderwerp: 'subject',
  nummer: 'track',
  nieuwsbrief: 'newsletter',
  voornaam: 'firstName',
  achternaam: 'lastName',
  datumtijd: 'dateTime',
  plaats: 'place',
  gelegenheid: 'occasion',
  aantal: 'audience',
  speeltijden: 'playTimes',
  // the values of the subject
  vraag: 'question',
  boeking: 'booking',
  // fields of the answer
  fout: 'error',
  veld: 'field',
  later: 'delayed',
  bevestigingVerstuurd: 'confirmationSent',
  nieuwsbriefAangemeld: 'newsletterSubscribed',
  // the two mails of a message (the second one is the confirmation or the sign-up)
  hoofd: 'primary',
  tweede: 'secondary',
  // the columns of the table
  aangemaakt: 'created_at',
  soort: 'kind',
  dag: 'day',
  pogingen: 'attempts',
  laatste_poging: 'last_attempt_at',
  geanonimiseerd_op: 'anonymized_at',
  status_hoofd: 'status_primary',
  status_tweede: 'status_secondary',
  // the attributes of a contact in Brevo (the owner makes the new ones)
  BRON: 'SOURCE',
  AANGEMELD_OP: 'SUBSCRIBED_AT',
  // the constants with the subjects and the fields of a booking
  ONDERWERPEN: 'SUBJECTS',
  BOEKINGSVELDEN: 'BOOKING_FIELDS',
  // the settings and the bindings of the Worker (wrangler.jsonc)
  BERICHTEN: 'MESSAGES',
  BLADMUZIEK: 'SHEET_MUSIC',
  BREVO_LIJST_ID: 'BREVO_LIST_ID',
  CONTACT_AAN: 'CONTACT_ENABLED',
  NIEUWSBRIEF_AAN: 'NEWSLETTER_ENABLED',
  TOEGESTANE_HOSTS: 'ALLOWED_HOSTS',
  LIMIET_IP: 'RATE_LIMIT_IP',
  LIMIET_ADRES: 'RATE_LIMIT_ADDRESS',
  LIMIET_ALGEMEEN: 'RATE_LIMIT_GLOBAL',
  LIMIET_CONTACT_IP: 'RATE_LIMIT_CONTACT_IP',
  LIMIET_CONTACT_ADRES: 'RATE_LIMIT_CONTACT_ADDRESS',
  LIMIET_CONTACT_ALGEMEEN: 'RATE_LIMIT_CONTACT_GLOBAL',
  LIMIET_NIEUWSBRIEF_IP: 'RATE_LIMIT_NEWSLETTER_IP',
  LIMIET_NIEUWSBRIEF_ADRES: 'RATE_LIMIT_NEWSLETTER_ADDRESS',
  LIMIET_NIEUWSBRIEF_ALGEMEEN: 'RATE_LIMIT_NEWSLETTER_GLOBAL',
}

// The codes of the errors in the answer of the Worker
export const ERROR_CODES = {
  ongeldig: 'invalid',
  uitgeschakeld: 'disabled',
  tijdelijk_niet_beschikbaar: 'unavailable',
  controle_mislukt: 'verification_failed',
  verzenden_mislukt: 'send_failed',
  geen_bestand: 'no_file',
  adres_niet_toegestaan: 'host_not_allowed',
  te_vaak: 'too_many_requests',
  te_groot: 'too_large',
  methode: 'method',
  verboden: 'forbidden',
  onbekend_nummer: 'unknown_track',
  inhoudstype: 'content_type',
  niet_gevonden: 'not_found',
}

// Strings in the Worker (and its tests) and in the forms that are exactly one of these are names of the interface or of the database
export const FIELD_STRINGS = {
  naam: 'name',
  bericht: 'message',
  onderwerp: 'subject',
  nummer: 'track',
  nieuwsbrief: 'newsletter',
  voornaam: 'firstName',
  achternaam: 'lastName',
  datumtijd: 'dateTime',
  plaats: 'place',
  gelegenheid: 'occasion',
  aantal: 'audience',
  speeltijden: 'playTimes',
}
export const VALUE_STRINGS = {
  vraag: 'question',
  boeking: 'booking',
  // the results that the steps of the Worker give each other
  later: 'delayed',
  limiet: 'limit',
  // the two mails of a message, and the status of a mail
  hoofd: 'primary',
  tweede: 'secondary',
  wacht: 'pending',
  verzonden: 'sent',
  mislukt: 'failed',
  nvt: 'not_applicable',
  // the value of the settings that switch a form on, and the source of a sign-up in Brevo
  aan: 'on',
  formulier: 'form',
}

// The kinds of a message in the table (the column kind) and the name of the Turnstile action of the same form
export const KINDS = { bladmuziek: 'sheet_music', nieuwsbrief: 'newsletter', contact: 'contact' }
export const ACTIONS = { bladmuziek: 'sheet-music', nieuwsbrief: 'newsletter', contact: 'contact' }

// The paths of the endpoints
export const PATHS = {
  '/api/bladmuziek': '/api/sheet-music',
  '/api/nieuwsbrief': '/api/newsletter',
}

// The words of the SQL: the table and the columns, outside the quotes; and the values, between single quotes
export const SQL_WORDS = {
  berichten: 'messages',
  aangemaakt: 'created_at',
  soort: 'kind',
  dag: 'day',
  onderwerp: 'subject',
  naam: 'name',
  bericht: 'message',
  pogingen: 'attempts',
  laatste_poging: 'last_attempt_at',
  geanonimiseerd_op: 'anonymized_at',
  status_hoofd: 'status_primary',
  status_tweede: 'status_secondary',
  berichten_dag: 'messages_day',
  berichten_open: 'messages_open',
}
export const SQL_VALUES = {
  wacht: 'pending',
  verzonden: 'sent',
  mislukt: 'failed',
  nvt: 'not_applicable',
  ...KINDS,
}

// The keys that the pages give to useAsyncData (they show in the payload of the page) and the key of the stored consent
export const DATA_KEYS = {
  'home-nummers': 'home-tracks',
  'home-uitgave': 'home-release',
  'voet-home': 'footer-home',
  'voet-nummers': 'footer-tracks',
  'ep-nummers': 'ep-tracks',
  'uitgave-ep': 'release-ep',
  'uitgave-ep-schema': 'release-ep-schema',
  'uitgave-overzicht': 'release-overview',
  'nummers-overzicht': 'tracks-overview',
  'nummer-volgorde': 'track-order',
  'pagina-over-de-muziek': 'page-over-de-muziek',
}
// keys that are made with ${...}: the fixed start
export const DATA_KEY_STARTS = { 'nummer-': 'track-', 'pagina-': 'page-' }
export const STORAGE_KEYS = { 'mm-keuze': 'mm-consent' }

// Names that a recording of the old Worker has in the old vocabulary, for map-worker.mjs: the same tables, as one lookup
export const ALL_STRINGS = {
  ...ERROR_CODES,
  ...FIELD_STRINGS,
  ...VALUE_STRINGS,
  ...PATHS,
  ...DATA_KEYS,
  ...STORAGE_KEYS,
}
