# Website Mariëlle Madern

Source code of [mariellemadern.nl](https://mariellemadern.nl). Built with Nuxt (Vue), Nuxt Content, Nuxt SEO and Nuxt Image. The site is made completely in advance at build time and rolled out as static files on Cloudflare Workers. The pages are static: a small Worker (`worker/`) only handles `/api/*` for the three forms (sheet music by e-mail, contact, newsletter sign-up) and stores messages for 30 days in a Cloudflare D1 database (see "Storage of messages (D1)").

The plan, the decisions and the house style are in the folder `documenten/` next to this folder, not in this repository. The visible texts of the site are Dutch; everything for developers (code, comments, documentation) is English. Documents that this README names without a path in the repository (for example `livegang-techniek.md`, `analytics-techniek.md`, `nieuwsbrief-techniek.md` and everything under `design/`) are internal project documents that are not in this repository.

## Getting started

You need Node 22.5 or newer (Node 24 is used) and pnpm.

```bash
pnpm install
```

| Command           | What it does                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm dev`        | Development server on http://localhost:3000                                                      |
| `pnpm generate`   | Builds the whole site to `.output/public`                                                        |
| `pnpm preview`    | Runs the result of `pnpm generate` locally in the Cloudflare environment (http://localhost:8787) |
| `pnpm run deploy` | Builds and rolls out to Cloudflare (first `pnpm exec wrangler login`)                            |
| `pnpm check`      | Checks `content/`, also for an open TE BEVESTIGEN (also runs with `pnpm generate`)               |
| `pnpm font`       | Makes the WOFF2 subset of Atlantis again (takes the source TTF as an argument)                   |
| `pnpm lint`       | Checks the code, including accessibility rules for templates                                     |
| `pnpm format`     | Puts the code in the agreed format                                                               |
| `pnpm typecheck`  | Checks the types                                                                                 |

Note: use `pnpm run deploy`. Without `run`, pnpm starts its own built-in command `deploy` (for workspaces) and not our script.

## Layout

```
app/                  pages, components and style
  assets/css/         tokens.css (house style), base.css and form.css
  bronafbeeldingen/   original images (not rolled out)
  providers/          own image provider for Nuxt Image
content/              all content as Markdown and YAML
  tracks/             one file per track: /over-de-muziek/{file name}/
  pages/              fixed pages: over-mij, contact, bestel-de-ep, privacy
  releases/           the EP: the order of the tracks and the price of the CD
public/               files that are rolled out unchanged
  _headers            security and cache headers for Cloudflare, and the noindex rules for the test address and the thank-you pages
                      new.mariellemadern.nl. /video/ is cached for a week: a new or updated video therefore always gets a
                      new file name. Logos, icon, favicon and illustrations: one day.
  _redirects          redirects from the old WordPress site
  afbeeldingen/       made by pnpm images (not in git)
worker/               the small Worker for /api/* (sheet music by e-mail, contact form, newsletter sign-up), with tests (pnpm test:worker)
scripts/sheet-music-list.mjs  makes worker/sheet-music.json: the tracks with `sheetMusic: true`
scripts/images.mjs    makes the WebP sizes of app/bronafbeeldingen
scripts/og/           makes (pnpm og) and checks (pnpm og:check) the share images (og:image, 1200 x 630) in public/afbeeldingen/og; which covers may be on them is in scripts/share-images-allowed.json
scripts/check-output.mjs  checks the built pages (canonical, og and twitter tags, share images, JSON-LD, hero poster, `_headers` with the noindex rules, `_redirects`, what Cloudflare may not change in the HTML, `analyticsHosts` and the cookie card), runs at the end of pnpm generate
content.config.ts     the fields of tracks and pages
wrangler.jsonc        Cloudflare settings
```

## Viewing locally as on Cloudflare

```bash
pnpm generate && pnpm preview
```

The site is then on http://localhost:8787 (with `wrangler dev --port 8799` on 8799).

## Working with branches and deploying

Since 2026-11-16 every change goes through a branch and a pull request (PR) on GitHub. Once the repository is connected in Cloudflare (Workers Builds), Cloudflare builds and rolls out automatically:

- A branch or PR gets its own preview (`wrangler preview`, named after the branch). The address is at the check "Workers Builds" on the PR and in Cloudflare under Previews. This address is public.
- Cloudflare only builds branches that are in this repository. A PR from the fork of the bot account (`studio-harmony`) therefore gets a preview via the workflow `.github/workflows/preview-bot-pr.yml`: it puts the PR, merged with the latest `main`, in this repository as `preview/pr-<number>` and places the address in a comment on the PR. The branch disappears when the PR closes. It can be set again by hand under Actions, _Preview bot-PR_.
- A merge into `main` rolls out to the test address https://new.mariellemadern.nl (a Custom Domain on the Worker), and after the go-live to mariellemadern.nl. The Worker has no address on workers.dev (`workers_dev` and `preview_urls` are `false` in `wrangler.jsonc`); the previews are at `<branch>.preview.mariellemadern.nl`.
- Deploying by hand is still possible with `pnpm run deploy`.

Settings in Cloudflare: branch `main`, build command `pnpm run build`, deploy command `npx wrangler deploy`. The pnpm version is fixed in `package.json` (`packageManager`) and the Node version in `.node-version`, so that Cloudflare uses the same as we do.

## Adding a track

1. Put the cover (square, preferably 1280 px) in `app/bronafbeeldingen/covers/` and the preview image of the video (16:9, 1280 px wide) in `app/bronafbeeldingen/videos/`, both as `.webp`, `.jpg` or `.png` with the file name of the track.
2. Copy an existing file in `content/tracks/` and change the fields. The fields are in `content.config.ts`.
3. Put title and description **always between double quotes**. A colon without quotes breaks the header block.
4. Run `pnpm check` and check with `pnpm dev`. Add the track to `videoList` in `content/home.yml` if it must be on the home page.
5. Give every track a `cardLine`: one short line for the card on the home page. If there is an Apple Music link to the track itself, put it in `appleMusic` (full link). Without that field the button goes to the artist page. The track in the large player on loading is in `featured` in `content/home.yml` (must be in `videoList`).

## Share images

Every page and every track has its own image for sharing a link (`og:image` and `twitter:image`, 1200 x 630, JPG). They are in git in `public/afbeeldingen/og/`, together with `manifest.json`, and are **not** made at build time: the build only checks (`pnpm og:check`, without network) whether they still match the title, the color, the cover, the logo, the leaf, the branches, the font and the template.

- **Changed or new?** A new page in `content/pages/`, a new track, another title or color: run `pnpm og` (all) or `pnpm og over-mij` (one image, name of the page or the track) and commit `public/afbeeldingen/og/`. Without that the build fails with the name of the image that no longer matches.
- **Template:** `scripts/og/make.mjs` (layout of the Designer in `design/deelafbeeldingen.md`), technique satori and sharp, font Mukta 400 (SIL Open Font License 1.1, `@fontsource/mukta`). If you change the layout, raise `TEMPLATE_VERSION` in `scripts/og/data.mjs`.
- **Covers:** only tracks on the list in `scripts/share-images-allowed.json` get their cover on the image; a new track gets the logo, until the owner agrees. The build fails if an image uses a cover that is not on the list. A title that goes over more than two lines makes `pnpm og` fail.

## Sheet music by e-mail

A track with `sheetMusic: true` in its file in `content/tracks/` gets a form to request the sheet music by e-mail; `POST /api/sheet-music` (`worker/`) sends the pdf via Resend. The pdfs are **not in this repo** but private in Cloudflare R2, as `sheet-music/<file name of the track>.pdf` (for example `sheet-music/hart-van-glas.pdf`; only this place is read). Name and address are not logged; as a backup they are in a database for 30 days and after that they are anonymous (see "Storage of messages (D1)").

The feature works because the owner has set this up in Cloudflare, Resend and Brevo (the team does not do that and never puts a key in the repo, a PR or a chat). If one of these goes missing, `/api/sheet-music` gives `503` and does nothing. All of it is done:

- **R2 bucket `marielle-madern`** with a folder `sheet-music` that has the pdfs, and the binding `SHEET_MUSIC` in `wrangler.jsonc`. The Worker reads exactly `sheet-music/<file name of the track>.pdf` (lower case, with a hyphen; no other folder is tried, so a folder with another name, for example one with a space, is not found). The eight files are `sheet-music/in-het-licht.pdf`, `sheet-music/kijk-eens-waar-je-nu-staat.pdf`, `sheet-music/noem-mijn-naam.pdf`, `sheet-music/spiegel.pdf`, `sheet-music/u-geeft-leven.pdf`, `sheet-music/u-ziet-mij.pdf`, `sheet-music/voor-nu-en-voor-altijd.pdf` and `sheet-music/wat-een-liefde.pdf`. A missing file gives the visitor the answer `404` with the error `no_file` (no path and no bucket name). The Worker only reads and never writes. Preview builds bind the same bucket (read only), but the Worker only does something on the allowed host names (see "Which addresses" below): on a preview address `/api/sheet-music` gives `403`.
- **Test after a change of the files:** request the sheet music of one track at https://new.mariellemadern.nl with an address of your own. The mail with the pdf arrives: the path is right. An error message on the form (the Worker answered `no_file`) means: check the folder name and the file name in R2 (exactly `sheet-music`, the file `<track>.pdf`, lower case).
- **Resend:** the domain mariellemadern.nl with SPF and DKIM in order, and an API key with only send rights.
- **Turnstile widget** (Cloudflare, Turnstile): action `sheet-music` (`data-action`), allowed host names: `mariellemadern.nl`, `www.mariellemadern.nl` and the test address `new.mariellemadern.nl` (see "The test address" below). **Do not add the preview addresses (`*.preview.mariellemadern.nl`) to the widget on purpose** (the host name `mariellemadern.nl` already covers its subdomains; the Worker still refuses the previews with `403`, see "Which addresses"). There is no address on workers.dev any more, so none belongs in the widget. The site key is public and is in the repo (`nuxt.config.ts`); the secret key never.
- **Two secrets** (Cloudflare, Worker `mariellemadern`, Settings, Variables and secrets): `RESEND_API_KEY` and `TURNSTILE_SECRET`.
- **One pdf per track** in the folder `sheet-music` and `sheetMusic: true` at that track in `content/tracks/` (only then does the form appear).
- **Limits:** the bindings `RATE_LIMIT_IP` (3 per minute per IP address), `RATE_LIMIT_ADDRESS` (1 per minute per e-mail address) and `RATE_LIMIT_GLOBAL` (10 per minute for the whole site) are already in `wrangler.jsonc`; there is nothing to set for them. The key of the limit is an HMAC of the IP address or e-mail address; the binding only keeps a counter in memory, nothing is stored or logged.
- **Turnstile widget:** must pass the action `sheet-music` (`data-action`); the Worker refuses a token that was not issued for its own host name and that action. In the widget put only the real domain, `www` and the test address `new.mariellemadern.nl`, no preview addresses.
- **Which addresses:** the Worker only accepts requests for the host names in `ALLOWED_HOSTS` in `worker/shared.mjs` (by default `mariellemadern.nl` and `www.mariellemadern.nl`, a code constant) and in the variable `ALLOWED_HOSTS` of `wrangler.jsonc`; every other host name, also a preview, gets `403` `host_not_allowed`, even if the Turnstile widget allows that address. The check comes before the check on the secrets. This way a preview build, which binds the same bucket, cannot send real sheet music, whatever the owner sets in Cloudflare. The form therefore only works on the real domain and the test address: the first real test on `mariellemadern.nl` is only possible once that domain points to this site (now that domain still runs on WordPress).
- **The test address `new.mariellemadern.nl` (before the go-live):** the new site first runs on `new.mariellemadern.nl`, while `mariellemadern.nl` stays with the old site. For that address `new.mariellemadern.nl` is in `ALLOWED_HOSTS` in `wrangler.jsonc` (the forms then work: the Worker requires that the `Origin` and the host name in the answer of Turnstile are those of the request), `public/_headers` has a rule with `X-Robots-Tag: noindex, nofollow` (the Cloudflare zone also sets the same value via a Transform Rule on `new` and on the previews), and **nothing is measured** (`analyticsHosts` is only the real domain and `www`; the build check fails if that changes). `canonical`, `og:url`, `sitemap.xml` and the `Sitemap:` line in `robots.txt` point to `https://mariellemadern.nl` (one build for all addresses); that does not break `new.`. **What the owner does** (not in the code): (1) the DNS of `mariellemadern.nl` to Cloudflare (see `livegang-techniek.md`); (2) in the dashboard at the Worker `mariellemadern`, Settings, Domains and Routes, add a Custom Domain `new.mariellemadern.nl` (Cloudflare makes the DNS record and the certificate itself; `new` may then have no CNAME of its own, the wildcard `*` is not a record on `new` and does not block); (3) add the host name `new.mariellemadern.nl` to the Turnstile widget. Remove the test address by removing the three lines (the variable, the `_headers` rule, the Custom Domain).
- **No address on workers.dev (decision of the owner, 2026-12-01):** the Worker has no address on workers.dev: `workers_dev` and `preview_urls` are `false` in `wrangler.jsonc`. The site runs on the test address `new.mariellemadern.nl`, the previews on `<branch>.preview.mariellemadern.nl` (the Custom Domain `preview.mariellemadern.nl`, only for previews) and, after the go-live, on `mariellemadern.nl`; those Custom Domains are set up in Cloudflare, not in the file. (This replaces the decision of 2026-11-19 that the form must also work on the workers.dev address.) The forms work on the host names in the plain, non-secret variable `ALLOWED_HOSTS` of `wrangler.jsonc` (now `new.mariellemadern.nl`, without `https://`). It is **in `wrangler.jsonc` and not in the Cloudflare dashboard**: the Worker is managed from that file (Workers Builds), and Cloudflare then does not allow variables added in the dashboard. **The variable has no wildcard:** it is compared with the exact host name (no `*`, no suffix), so that a preview such as `preview-pr-35.preview.mariellemadern.nl` stays refused (`403`); several host names are possible, separated by commas. **The secrets (`RESEND_API_KEY`, `TURNSTILE_SECRET`) are not in `wrangler.jsonc`** but only in the dashboard; a deploy with `vars` does not touch secrets (secrets are separate values at the Worker; only plain variables follow the configuration file). A test on another address is possible by adding that address temporarily to the variable in `wrangler.jsonc` (in a PR, and removing it again afterwards). If the Custom Domains ever fail, there is no address left to look at: put `workers_dev` back to `true` in `wrangler.jsonc` and add the noindex rule for workers.dev back in `public/_headers` (and in `NOINDEX_PATTERNS` of `scripts/headers-check.mjs`) in the same PR.
- **What protects:** the list of allowed host names, Turnstile (with a check of host name and action) and the limits. The check of the `Origin` header is only a simple filter against use from other pages in a browser, not verification: any script can set that header itself.

Testing without keys and without real mail: `pnpm test:worker` (everything simulated, with made-up data; also runs in `pnpm build`).

### The form on the track page

`app/components/SheetMusicForm.vue` (texts in `app/sheet-music-texts.ts`) is at the bottom of the track page, after the lyrics, with a link 'Bladmuziek van dit nummer' at the listen bar. It appears **only** at a track with `sheetMusic: true` (now the eight tracks that have a pdf in R2: In het licht, Kijk eens waar je nu staat, Noem mijn naam, Spiegel, U geeft leven, U ziet mij, Voor nu en voor altijd and Wat een liefde; 'Hart van glas' follows as soon as its pdf is there). The Turnstile script of Cloudflare only loads when someone uses the form (focus in a field or a click on the link). The **site key** of the Turnstile widget is a fixed value `runtimeConfig.public.turnstileSitekey` in `nuxt.config.ts`: it is public and belongs to the widget of the owner (if the owner makes another widget, that value must change with it); the secret key is only the secret `TURNSTILE_SECRET` in Cloudflare. A trial build with the test key of Cloudflare, with which Turnstile always succeeds: `NUXT_PUBLIC_TURNSTILE_SITEKEY=1x00000000000000000000AA pnpm generate`.

## Contact form (on)

`POST /api/contact` (`worker/contact.mjs`) is the endpoint for a contact form (general questions and bookings), built in the same way as the sheet music: the same Worker, Turnstile (action `contact`, the form must pass `data-action="contact"`), Resend, and nothing logged. The steps that both endpoints share are in `worker/shared.mjs`; `worker/api.mjs` divides the requests. The form is on the contact page (`app/components/ContactForm.vue`, texts in `app/contact-texts.ts`, the introduction in `content/pages/contact.md`) and uses the same building blocks as the sheet music form.

- **On or off with `CONTACT_ENABLED`:** a plain variable in `wrangler.jsonc` (`"vars"`, next to `ALLOWED_HOSTS`). If it is `on`, the endpoint works (the contact form on `/contact/` uses it). If it is anything else, or missing, the endpoint gives `503` and the form shows a message with the e-mail address. Turning it off is therefore changing one line (and rolling out).
- **The same secrets and host check as the sheet music:** `RESEND_API_KEY` and `TURNSTILE_SECRET` (already set) and `ALLOWED_HOSTS`; another host name gets `403`. No R2 bucket is needed.
- **Own limits per minute**, separate from the sheet music (`RATE_LIMIT_CONTACT_IP` 3, `RATE_LIMIT_CONTACT_ADDRESS` 1, `RATE_LIMIT_CONTACT_GLOBAL` 5): one form does not block the other.
- **Two mails per message:** first the mail to Mariëlle (with the address of the visitor as `reply_to`), then a confirmation to the visitor with **only fixed text** (no name, message, summary or link of the visitor, so that the form cannot be used to send a text of one's own to someone else with our sender; decision of 2026-11-24). The Resend ceiling on the free plan is 100 mails per day and 3,000 per month, shared with the sheet music: a contact message costs two, so at most 50 messages per day. If the confirmation fails, the message has arrived anyway.
- **Input:** name, e-mail address, subject (`question` or `booking`), message up to 5,000 characters; with `booking` six extra plain text fields that are all optional (`dateTime`, `place`, `occasion`, `audience`, `playTimes`, `budget`; each up to 100 characters, `playTimes` up to 200). The maximum of a request is 24 KB.
- **The box for the newsletter (field `newsletter`):** optional, only a real `true` counts (anything else is no, never an error). If it is ticked and the message is accepted (the mail to Mariëlle succeeded, or it is stored and delayed: answer `200`), the Worker signs the visitor up at Brevo in the same request, with the same call as the separate form (`signUpFromContact` in `worker/newsletter.mjs`: `SOURCE` = `contact`, the whole name in `FIRSTNAME`, `LASTNAME` empty, a name that is not 'normal' left out). There is no second Turnstile check and no new limit: the sign-up is a step of a request that has passed the contact checks. A request that fails (400, 429, 502, 503) or the honeypot never signs anyone up. The answer then has `newsletterSubscribed`: `true` only if Brevo has accepted it now, otherwise `false` (Brevo away, a refusal or no newsletter set up): the message has arrived anyway and the page shows no line about the newsletter. If Brevo is briefly away the Worker stores a second row, `kind` `newsletter` and `subject` `contact` (the same kind of row as the separate form), with name and address; the Cron repeats it for up to 24 hours and erases name and address as soon as Brevo has answered for good. The row of the message itself only gets the flag `newsletter: true` in `extra` (needed to repeat the mail with its line), which is emptied after 30 days with the rest. The mail to Mariëlle has one extra line when the box is ticked (`Nieuwsbrief aangevinkt: ja`, final text of the Tekstschrijver); without the box the mail is exactly as before. No new column, binding or variable.

## Thank-you pages after a form

After a successful sending each form goes to a page of its own: `/bladmuziek-aangevraagd/` (sheet music), `/bericht-verzonden/` (contact) and `/nieuwsbrief-aangemeld/` (newsletter). The three pages (`app/pages/`, one component `app/components/ThanksPage.vue`, texts in `app/thanks-texts.ts`) exist, have `noindex` (the meta tag and a rule per address in `public/_headers`), are not in the sitemap and are not linked anywhere; the build check fails otherwise (`NOINDEX_PAGES` in `scripts/headers-check.mjs`, `scripts/check-output.mjs`). The newsletter page has no sign-up strip in the footer. A visitor who opens an address directly sees a neutral text with a way back.

- **What the page shows** comes from `history.state` as `{ v: 1, form, track?, delayed?, newsletter? }`: the kind of form, for the sheet music the name of the track (its title is looked up in Nuxt Content and only shown if it exists), whether the mail comes later and, for the contact form only, `newsletter: true` when the box for the newsletter was ticked **and** the Worker answered `newsletterSubscribed: true` (Brevo has accepted the sign-up): then one extra line under the confirmation ('Je bent ook aangemeld voor de nieuwsbrief ...'), otherwise nothing about the newsletter (the page never claims what is not true yet; the build check fails if the HTML of a thank-you page contains that line). Never in the address, never stored, no name, address or message. Anything that is not exactly this shape gives the neutral page (a wrong version or form, an empty state) or the general confirmation without a title (an unknown track). The HTML of the pages is the same for everybody; after a reload the text switches to the variant of the request once the page has loaded.
- **The forms** go there with `afterSuccess` of `useFormSubmission` (`goToThanksPage` in `app/utils/thanks-transition.ts`, a transition inside the app with the state); if that fails, the inline confirmation of the form is the fallback. After the transition the focus is on the heading. The next step of a page and the empty slot `offer` (for offers or extra content later; it takes no space while empty) are in `ThanksPage.vue`.
- **No layout shift at a slow answer:** the form page is long and the thank-you page is short. When the answer of the Worker came more than about 0.5 seconds after the click, Chrome counted that swap as a layout shift of the form page (CLS 0.3 to 1.0 with a delay of 0.7 s). The content and the footer are therefore hidden (`visibility: hidden`, class `is-swapping` in `base.css`; the header bar does not move and stays) only for the moment of the swap, and shown again in the frame in which the new page is drawn. The swap only starts when everything the thank-you page needs is already here: its chunk and its data (`prepareThanksPage` in `app/utils/thanks-transition.ts` fetches both as soon as the form is used). If they are not here within 2 seconds after the answer (a slow or failed chunk), the visitor is **not** sent to the page, because a page that cannot load would reload the app and lose the state, and the visitor would see 'nothing sent' after a message that was sent. The form then shows its own confirmation, as before. Measured CLS of the swap, for all three forms: 0 at 0.1, 0.7 and 2 s (before: 0.4 to 1.1 at 0.7 s); the content is hidden for 20 to 40 ms (before, the whole screen for 45 to 350 ms). The footer is a new element for every page (`<SiteFooter :key="$route.path" />` in `app/app.vue`): the sign-up strip in the footer is already in view when it is used (and a form page with the footer in view is replaced by a shorter page), and the same footer element in a new place counts as a shift of how far it moved; a new element does not. Measured with the swap script of SEO (all three forms, 390 and 1200 px, 0.1, 0.8 and 2 s, also with a 4 times slower CPU): CLS from the click 0 in every run (without the key: 0.21 at 390 px and 0.10 at 1200 px for the newsletter). The form pages have a shift of their own from loading the fonts (0.01 to 0.1, the same on `main`).
- **The box for the newsletter at the contact form** (`#contact-newsletter` in `ContactForm.vue`, texts in `app/contact-texts.ts`, the Worker side in 'Contact form' above): in the prebuilt HTML (so the form does not grow when it wakes up), `disabled` until the page has loaded, never ticked in advance (also not after an error or when coming back), no error state, sent as `newsletter: true` only when ticked. The classes `checkbox`, `checkbox__row`, `checkbox__input` and `checkbox__explanation` are in `form.css`, shared with the sheet music form. `useFormSubmission` gives the answer's `newsletterSubscribed` to `afterSuccess` and exposes it for the inline confirmation (the fallback), which shows the same line. The build check (`scripts/check-output.mjs`) fails if the box is missing, ticked in advance, not disabled or before the message field.
- **The addresses** are in a module of their own (`app/thanks-paths.ts`), so that a form does not load the texts of the pages (`app/thanks-texts.ts`).
- **Google Analytics** needs no code: a thank-you page is a normal page view after consent. A key event can be made in GA4 on `page_view` with the address (the owner does that).

## Newsletter via Brevo

Whoever ticks the box for the newsletter at a sheet music request is put by the Worker on the list 'Nieuwsbrief' in Brevo (`worker/brevo.mjs`, `subscribe`). **No mail goes to Mariëlle any more:** Brevo is the only place. Unsubscribing goes via the link in every newsletter (by Brevo). The proposal is in `nieuwsbrief-techniek.md` in the shared folder.

- **What goes to Brevo:** the e-mail address and the list number, two attributes of our own as proof of the consent: `SOURCE` (`form`, `contact` or `sheet-music:<track>`, text) and `SUBSCRIBED_AT` (the day, YYYY-MM-DD, Europe/Amsterdam, date), and the filled-in name. **At the box at the sheet music the whole filled-in name goes into `FIRSTNAME` and `LASTNAME` stays empty** (the form has one field 'Naam'; a free field cannot be split reliably into first and last name and we never guess). Only a name that looks normal goes along (`safeName`: only letters with accents, spaces, hyphen and apostrophe, at most 80 characters; Marie-Louise D'Hondt and Jan de Vries are allowed, a full stop, digits, parentheses and links are not): **another name is left out and never blocks the sign-up.** A consequence for a later newsletter: a greeting with `FIRSTNAME` gives 'Hoi Anna Jansen' to whoever came via the sheet music; that is a decision of the owner. At the separate sign-up form (see below) first name and last name are separate, optional fields. First `POST https://api.brevo.com/v3/contacts`; if the address already exists (Brevo answers 400 `duplicate_parameter`), then a `PUT` with only the list, so that source and date of the first sign-up stay. The visitor never sees whether an address already existed. `emailBlacklisted` is never touched: whoever has unsubscribed is not quietly signed up again by the form.
- **The mail with the sheet music mentions the sign-up:** if the box is ticked, that mail has a paragraph of its own after 'Ik hoop dat het nummer je iets brengt, wanneer je het speelt of zingt.' and before 'Veel liefs,': 'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.' (`NEWSLETTER_PARAGRAPH` in `worker/texts.mjs`; fixed text, plain text and HTML). Without the box the mail is unchanged. The mail goes out before the sign-up at Brevo: if that sign-up fails (Brevo briefly away, or an address rejected for good), the visitor has had the sentence anyway.
- **The layout of the mails:** the three mails of the Worker (sheet music, confirmation of the contact form, message to Mariëlle) share one layout in `worker/texts.mjs` (`layout()`), the same as the mails of Brevo: the whole background cream, one column of 600 px aligned left, Tahoma 16 px. The logo under 'Veel liefs,' is `public/mail/logo-mariellemadern.png` (400 px wide, shown at 200 px), loaded from `https://mariellemadern.nl/mail/logo-mariellemadern.png`, so it shows from the go-live on; before that the alt text 'Mariëlle Madern' stands there. The message to Mariëlle has no logo. The plain text keeps the name as a line of text.
- **Setting up:** the list number is a plain variable in `wrangler.jsonc` (`"vars"`, `BREVO_LIST_ID`, now `4`: the list 'Nieuwsbrief'; not a secret). The key is the secret `BREVO_API_KEY` (only in the Cloudflare dashboard, Worker `mariellemadern`, Variables and secrets): it is nowhere in the code, the tests or a PR. Without a key or with an invalid number the Worker signs nobody up; the sheet music is sent anyway. **Turning off:** remove `BREVO_LIST_ID` and roll out (the sign-ups stop, the sheet music does not).
- **Once in Brevo (by the owner):** (1) create two contact attributes with exactly these names if they are missing: `SOURCE` (text) and `SUBSCRIBED_AT` (date). Leave `BRON` and `AANGEMELD_OP` in place: existing contacts keep them and the code only writes the new attributes from now on. If an attribute is missing or has the wrong type, the address does get on the list but without source and date (on a 400 the Worker tries without `SOURCE` and `SUBSCRIBED_AT`, then without the names, then without attributes). (2) At Security, Authorized IP addresses, **leave 'Block unknown IP addresses' off**: a Cloudflare Worker has no fixed IP address, so every sign-up would be refused.
- **If Brevo is not reachable** (no connection, longer than 5 seconds, 429, 5xx, or 401 and 403 because of a wrong key): the sheet music has already been sent, the sign-up stays in the database on `pending` (column `status_secondary`) and the Cron (every 5 minutes) tries again for up to 24 hours; after that `failed`. The visitor notices nothing. An address rejected for good (another 400) becomes `failed` at once. The address and the name of a sheet music request are in the row of the request for 30 days, as described at 'Storage of messages'. Without a database a failed sign-up is lost (the visitor can do it again).
- **Seeing how it goes (D1 console):** `SELECT status_secondary, count(*) FROM messages WHERE kind = 'sheet_music' AND status_secondary <> 'not_applicable' GROUP BY status_secondary;` shows how many sign-ups are `sent`, `pending` or `failed`. An empty list in Brevo with `sent` rows means: check the attributes and the key.
- **Testing** (without real calls): `pnpm test:worker` simulates Brevo. The owner tests like this: tick the box at a sheet music request with an address of their own; within a few minutes the address is in list 4 (with `SOURCE` and `SUBSCRIBED_AT`, and the filled-in name in `FIRSTNAME`; `LASTNAME` stays empty), and no mail comes to hallo@. The same address again, with another name: still one contact, with the source, date and name of the first time. A name with a link or digits (made up): the address does get on the list, without a name.

### The separate sign-up form in the footer (endpoint `/api/newsletter`, on)

`POST /api/newsletter` (`worker/newsletter.mjs`) is the endpoint for the sign-up form for the newsletter. The form itself is in a **strip 'Nieuwsbrief' at the top of the footer, on every page**: `app/components/NewsletterForm.vue` (texts in `app/newsletter-texts.ts`; the style of the form and of the shared parts `FormField` and `FormMessage` is **global** in `app/assets/css/form.css`, in the style file of the page: the footer is on every page, so that style is needed everywhere and is cached once this way, without a separate style file or inline per page; the heading and the line of the strip are in `app/components/SiteFooter.vue`, so that the footer does not pull in form code). First name and last name are optional, with '(optioneel)' in the label (normal weight, 15 px, calm grey: the token `--text-soft` in `app/assets/css/tokens.css`), the e-mail address is required. The form only loads when the strip comes into view (`hydrate-on-visible`), is not loaded beforehand (see the hook `build:manifest` in `nuxt.config.ts`) and loads Turnstile (action `newsletter`) only on use. Without JavaScript the fields are off and there is a line with `hallo@mariellemadern.nl`. The design is in `design/nieuwsbrief-aanmelden.md` in the shared folder.

**On and off:** the endpoint is on as long as `NEWSLETTER_ENABLED` is `on` in `wrangler.jsonc` (`"vars"`, next to `CONTACT_ENABLED`; in the file and not in the dashboard, because a deploy overwrites variables from the dashboard). Turning off: remove that line and roll out (the form stays visible and shows the message with the e-mail address on sending); removing the form completely: revert the change of the footer.

- **What it does:** puts the address on list 4 (`subscribe`, as with the box at the sheet music) with `SOURCE` = `form`. No mail comes to Mariëlle and no confirmation mail; the visitor gets the same answer in all cases (`200 {"ok":true}`), also if the address already existed.
- **Input:** `email` is required; `firstName` and `lastName` are optional and go to Brevo as `FIRSTNAME` and `LASTNAME`. A name only goes along if it is 'normal' (`safeName`: only letters with accents, spaces, hyphen and apostrophe, at most 60 characters; Marie-Louise and D'Hondt are allowed, a full stop, digits, parentheses and links are not). **An invalid name never blocks the sign-up:** it is left out. With an existing address the name of the first sign-up stays.
- **Protection:** the same steps as the other endpoints: host check, Origin, JSON maximum (2 KB), honeypot (`website`), Turnstile with its own action `newsletter` (the form must pass `data-action="newsletter"`), own limits (`RATE_LIMIT_NEWSLETTER_IP` 3, `RATE_LIMIT_NEWSLETTER_ADDRESS` 1 and `RATE_LIMIT_NEWSLETTER_GLOBAL` 10 per minute; new bindings in `wrangler.jsonc`, no setting needed).
- **Storage in D1, only for a new attempt:** the sign-up gets a row with `kind = 'newsletter'` and `subject = 'form'`; the first name is in `name` and the last name in `extra`. **As soon as the sign-up is done (succeeded, rejected or after 24 hours) the address and the names are erased at once** (`name`, `email`, `extra` to `NULL`); the row only keeps the day, the kind, the source and the status (the statistics). If Brevo fails temporarily, the Worker answers `200` with `delayed: true` and the Cron (every 5 minutes) tries again for up to 24 hours; without a database it answers `503` then (the visitor can try again themselves). A safety net in the Cron erases every finished row of this kind that still has data.
- **Seeing how it goes (D1 console):** `SELECT day, status_primary, count(*) FROM messages WHERE kind = 'newsletter' GROUP BY day, status_primary ORDER BY day DESC;`
- **What the owner does once in Brevo:** `FIRSTNAME` and `LASTNAME` exist by default (check that they are in the account, category 'normal', type 'text'); nothing else extra.

## Storage of messages (D1)

The filled-in forms (the contact form and the sheet music requests) are kept in a Cloudflare **D1** database, as a backup for when Resend is briefly not reachable. **The database `marielle-madern`** (binding `MESSAGES` in `wrangler.jsonc`, `database_id` `74756d1e-94a8-4909-9165-14e6190d95d4`: an ID is not a secret) was made by the owner with **EU jurisdiction** (according to the dashboard 'The European Union', region Eastern Europe within that jurisdiction). That means that the database itself only runs and stores in the EU; the Worker does run at the datacenter closest to the visitor, so the data of a request passes there briefly (source: developers.cloudflare.com/d1/configuration/data-location).

- **What happens:** `POST /api/contact` and `POST /api/sheet-music` validate, check Turnstile and the limits, store the message **first** (status `pending`), then send the mail(s) and update the status (`sent` or `failed`). If storing fails, the mail is sent anyway. If a mail fails temporarily, the visitor hears that the message has arrived and the Worker tries again later. Without the binding everything works as without storage.
- **Repeating:** a Cron Trigger (every 5 minutes, `worker/maintenance.mjs`) tries mails that did not succeed again, for up to 24 hours; after that the status becomes `failed`. Every mail has an Idempotency-Key (`<id>-primary`, `<id>-secondary`), so that Resend never sends the same mail twice. The pdf of the sheet music is read from R2 again on a repeat (never stored in the database).
- **Anonymizing:** after 30 days name, e-mail address, message and extra data (the booking fields, the newsletter flag) are emptied. **What stays:** `id`, `kind` (`contact`, `sheet_music` or `newsletter`), the `day` (in Europe/Amsterdam), `subject` (`question`, `booking` or the track) and the statuses: those are the statistics. The sign-up for the newsletter goes to Brevo (see 'Newsletter via Brevo'): the address of a sheet music request is in the row of that request and is anonymized with it after 30 days; at Brevo it stays until the unsubscribe.
- **Time Travel:** D1 makes restore points automatically, on the free plan of the last 7 days (30 days on the paid plan; source: developers.cloudflare.com/d1/reference/time-travel). Deleted or anonymized data can therefore still be in such a restore copy of Cloudflare for up to 7 days.
- **Security:** there is no public read address and no admin page: only the Worker reaches the database, with fixed SQL and parameters. Nothing is logged (Workers Logs are off).

### Once: creating the table (by the owner, **before** this binding is rolled out)

Cloudflare dashboard, Storage and databases, D1 SQL database, `marielle-madern`, tab Console: paste and run (three commands; if the console takes only one at a time, run them one by one):

```sql
CREATE TABLE messages (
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
CREATE INDEX messages_open ON messages (status_primary, status_secondary);
```

Without this table storing fails silently (the mails do go out). Check afterwards: `SELECT count(*) FROM messages;` gives `0`.

### Viewing the numbers and messages (D1 console)

`status_primary` is, for contact, the mail to Mariëlle and, for the sheet music, the mail with the pdf to the visitor; `status_secondary` is, for contact, the confirmation to the visitor and, for the sheet music, the sign-up for the newsletter at Brevo (`not_applicable` if the box was not ticked).

```sql
-- The last 20 messages
SELECT kind, day, subject, name, email, status_primary, status_secondary FROM messages ORDER BY created_at DESC LIMIT 20;

-- What has not (properly) been sent yet
SELECT id, kind, day, subject, status_primary, status_secondary, attempts FROM messages
WHERE status_primary <> 'sent' OR status_secondary NOT IN ('sent', 'not_applicable');

-- Per month and kind
SELECT substr(day, 1, 7) AS month, kind, count(*) AS total FROM messages GROUP BY month, kind ORDER BY month;

-- Per track (sheet music)
SELECT subject AS track, count(*) AS total FROM messages WHERE kind = 'sheet_music' GROUP BY subject ORDER BY total DESC;

-- Anonymize one message by hand
UPDATE messages SET name = NULL, email = NULL, message = NULL, extra = NULL, created_at = day,
  attempts = NULL, last_attempt_at = NULL, anonymized_at = day WHERE id = '...';

-- Delete everything of one e-mail address (request of a data subject)
DELETE FROM messages WHERE lower(email) = lower('naam@voorbeeld.nl');

-- Delete one message
DELETE FROM messages WHERE id = '...';
```

## Preparing the go-live of mariellemadern.nl

These are the changes in the site itself; the DNS steps are in `livegang-techniek.md` and the plan in `livegangplan.md` (shared folder).

- **Redirects of the old WordPress addresses** are in `public/_redirects` (Workers static assets; only paths, 301): `/release/` and `/release` to `/bestel-de-ep/` (that address is in the Google index), `/index.php` to `/`, the old confirmation pages (`/bestel-de-ep/je-ep-is-onderweg/`, `/contact/bericht-verzonden/`, `/bestel-de-ep/bedankt/`) to `/`, the 14 pages **without a slash** to the slash form (otherwise Cloudflare gives a temporary 307) and the old images from `wp-content/uploads` (the 7 from the image sitemap and the two favicons) to the new covers and `/favicon.webp`. The full list is in `public/_redirects` (44 rules, including the forms without a slash of the old addresses and the three old sitemaps). The old rule for `/bericht-verzonden/` is gone: that address is now the thank-you page of the contact form. The 15 pages from the old sitemap exist 1 to 1 on the new site and need no redirect. **What cannot be in it:** a host name and a query string. `www` to the bare host name and `http` to `https` therefore go via Cloudflare at zone level (Redirect Rule and 'Always Use HTTPS'), and `?page_id=` and `?p=` are not redirected (that needs code in the Worker, `run_worker_first` for `/` and so a Worker call at every visit to the home page; only do that if it turns out that there are links with such an id).
- **Search Console:** `nuxt.config.ts` puts the same `google-site-verification` tag as the old site in the head, so that the property stays verified after the switch (no change of address needed: same domain). The tag is not a secret: it is public in the page. Do not create a property for `new.mariellemadern.nl`.
- **`noindex` only on the test address new. and the thank-you pages (and the previews, from the zone):** the rule `https://new.mariellemadern.nl/*` in `public/_headers` only touches the test address of the new site, and the three thank-you pages have their own rule; the real domain and `www` do not fall under it. The previews on `*.preview.mariellemadern.nl` get `noindex, nofollow` from a Transform Rule in the Cloudflare zone (not in this repo; Cloudflare does not add the header itself on a Custom Domain). `scripts/headers-check.mjs` checks `public/_headers` and fails if an `X-Robots-Tag` is added to another rule (such as `/*`, the real domain, `www`, a wildcard of the domain or workers.dev) or if the rule of the test address or of a thank-you page is missing; `scripts/check-output.mjs` fails if another page has `noindex` in the HTML.
- **Cloudflare must not change the HTML:** 'Email Address Obfuscation' (on by default for a new domain) rewrites `hallo@mariellemadern.nl` to `[email protected]` and adds a script; 'Web Analytics' adds a script. Both must be off in the zone (the owner, at the switch). The build checks that the HTML contains no `cdn-cgi/l/email-protection`, `[email protected]`, `email-decode`, `beacon.min.js` or `cloudflareinsights`; **after the switch** QA checks the same on the real domain (`curl -s https://mariellemadern.nl/contact/ | grep -c cdn-cgi` must be 0).
- **After the switch, also check the zone rules:** `curl -sI https://mariellemadern.nl/ | grep -i x-robots-tag` must give nothing (the Transform Rule of the zone for `noindex` must hit `new.` only, not the whole domain), and the zone rules for `www` and for `http` must hit that host name, not `new.`.
- **The check of the build** (`scripts/check-output.mjs`, runs with `pnpm generate`) also looks at `_redirects`: every line is `source target 301` (308 is accepted too), only paths, every target exists in the build, no duplicate source, no loop.

## Measuring with Google Analytics 4 and the cookie banner (on)

Google Analytics 4 (GA4, measurement id `G-BGT61CLPN3`, the same property as the old site) loads **only after 'Accepteren'** in the cookie banner. With 'Weigeren' or without a choice nothing is loaded and nothing is measured, and the site sets no cookie. This is variant A in `analytics-techniek.md` (shared folder: the trade-off, the sources and what the owner must check in GA4). The design of the banner is in `design/cookiebanner.md` and the texts in `design/teksten-cookiebanner.md` (both in the shared folder); the texts are literally in `app/cookie-texts.ts`. If you set `runtimeConfig.public.analyticsEnabled` to `false` in `nuxt.config.ts`, the plugin does nothing, and there is no banner and no button in the footer.

- **The choice** is in local storage under `mm-consent`: `{"v":2,"ga":"ja"|"nee","t":<time>}`. No cookie, no id, no personal data. It is valid for 12 months. A broken, unknown, expired or from-the-future choice counts as 'no choice' (never as yes), just like a choice of the version before the banner (`v: 1`): nobody has 'ja' without the banner having been shown. If local storage is not usable, the choice is kept in memory for that session. Without a choice, after a refusal or after an expired choice the plugin erases leftovers of `_ga*` (for example from the old site) on loading.
- **The banner** (`CookieManager.vue` decides, `CookieCard.vue` is the card, a separate chunk that is only fetched when it is needed: whoever already has a choice downloads nothing extra for it): a small white card, fixed at the bottom, over the page (no layout shift). It only appears in the browser, after hydration, a quiet moment and after the Adobe font has loaded (wait at most 3 seconds; otherwise the card jumps up one or two lines when the font comes, which for a card of well over 400 px wide is a large part of the layout shift). Accepteren and Weigeren are exactly equal, next to each other, no cross. After a choice a short confirmation with a cross comes (also closes with Escape or after about 8 seconds, but not while the mouse is in it or the visitor chooses with the keyboard). Sizes, place and states: `design/cookiebanner.md`; the banner in the build is measured against those sizes (320, 390, 768 and 1200 px).
- **'Cookie-instellingen' in the footer** (between Privacy and Contact; a button that looks like the links next to it, hidden without JavaScript) opens the same card with one switch 'Google Analytics' (a normal checkbox with `role="switch"`); a change takes effect at once. As long as the card is open, the footer gets space at the bottom equal to the height of the card and `html` has `scroll-padding` (variable `--cookie-space`), so that nothing stays under the card (WCAG 2.2, 2.4.11). After closing, the focus goes back to the button in the footer (or to the start of the content after a choice in the banner).
- **Loading:** `app/plugins/analytics.client.ts` reads the choice when the page loads. Only with `ja`, and only on the host names in `runtimeConfig.public.analyticsHosts` (the real domain; never a preview or the test address `new.mariellemadern.nl`: there the banner does work and the choice is stored, so that it can be reviewed, but nothing is measured), it fetches `app/analytics/ga.ts` (a separate chunk, not loaded beforehand) and that adds `gtag.js` (`async`, `fetchpriority="low"`, in an idle moment). There is no Google request and no Google host in the prebuilt HTML, and no preconnect, dns-prefetch or preload (the measurement id is a public id and is in the code). No Consent Mode 'advanced' (that already sends pings to Google without consent): the script is only added after consent ('basic'). Advertising storage and data stay off at all times; Google signals and ad personalization are off.
- **Page views** are sent by the site itself (`send_page_view: false`): one per path, also on navigation in the app (hook `page:finish`) and on the error page. The same path twice in a row counts once (A to B to A gives three page views, a reload counts again). A hash or another query string on the same path does not count again. The location is origin plus path without hash; of the query string only `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` and `utm_term` go along. There are no other events and no parameters of our own. The title is only sent when it belongs to the new page (Nuxt updates it a little after the navigation).
- **Withdrawing:** `choose('nee')` (or the switch off) stops measuring, updates the consent and erases the cookies `_ga` and `_ga_*` (on the host and the parent domains); `choose('ja')` loads GA4 (or resumes it) and reports the current page.
- **The build checks** (`scripts/check-output.mjs`, with `pnpm generate`): no `googletagmanager`, `google-analytics`, `gtag(` or measurement id in the HTML of a page; `googletagmanager.com` is in exactly one file in `_nuxt` (the chunk of `app/analytics/ga.ts`), not in the main file; that chunk and the chunk of the cookie card are not loaded, preloaded or prefetched from the HTML; the banner is not in the HTML; the button 'Cookie-instellingen' is on every page and is hidden without JavaScript; the privacy text mentions Google Analytics and no longer contains the old sentences. The build also fails as long as 'TE BEVESTIGEN' is still in `content/` (`scripts/check.mjs`). The core (choice, host check, location, cookies) has unit tests: `pnpm test:app`.
- **Trial build** (only to test): `NUXT_PUBLIC_ANALYTICS_HOSTS=localhost pnpm exec nuxt generate` allows GA4 on localhost (with a simulated `gtag.js` in the browser; the real sending to GA4 can only be checked after the go-live). `NUXT_PUBLIC_ANALYTICS_ENABLED=false` gives the build without a banner.

## Note

- `public/afbeeldingen/` is generated from `app/bronafbeeldingen/`. Do not change anything there by hand.
- The file `app/assets/css/tokens.css` is a copy of `documenten/huisstijl/tokens.css`. From now on the copy in this folder is leading.
- Passwords and tokens never go into this repository. Cloudflare access goes through `wrangler login`.
