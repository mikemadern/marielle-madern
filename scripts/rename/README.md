# Rename tools (Dutch to English)

Tools for the rename of the site, the Worker and the content to English, in small steps with proof per step. They change
nothing in the site by themselves. They live here until the last step of the rename, then they are removed.

| File                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `glossary.json`             | The approved glossary: `words` (Dutch to English), `keep` (words that stay), `overrides` (`layer:name` or `any:name`)                                                                                                                                                                                                                                                                                             |
| `names.mjs`                 | Splits a name into words, translates them, joins them again in the style of the layer (camel, kebab, snake)                                                                                                                                                                                                                                                                                                       |
| `plan.mjs`                  | Reads the repository and writes the plan: every name per layer, its English name, and the problems                                                                                                                                                                                                                                                                                                                |
| `plan/`                     | The output of `plan.mjs`, generated and not in git: `rename-plan.json`, `UNKNOWN.md` (words the glossary lacks), `PROBLEMS.md` (collisions)                                                                                                                                                                                                                                                                       |
| `approved.json`             | The owner-approved table (terms and example names); `plan.mjs` stops when the glossary differs from it                                                                                                                                                                                                                                                                                                            |
| `apply.mjs`                 | Applies a step: moves files and folders (`git mv`), rewrites imports and paths, renames names in `.ts`, `.mjs` and `.vue`; checks per file that every name still points at the same declaration                                                                                                                                                                                                                   |
| `apply-css.mjs`             | Applies the CSS step: names of classes, custom properties (`--x`) and keyframes in selectors, `class` and `:class` in templates, `classList` and `querySelector` in scripts; reports what it could not place                                                                                                                                                                                                      |
| `apply-content.mjs`         | Applies the content step: the keys of the front matter and of the YAML files, the collections and their folders, the colour values, and everything in the code that reads them (it runs `apply.mjs --only-names` and `apply-css.mjs`)                                                                                                                                                                             |
| `apply-ids.mjs`             | Applies the id step: the values of `id` and every reference (`for`, `aria-*`, `href="#x"`, `getElementById`, `#x` in CSS, props that carry an id, the fixed ends of ids made with `${}`)                                                                                                                                                                                                                          |
| `apply-worker.mjs`          | Applies the Worker step: the names of the interface (fields, error codes, values), the database (table, columns, values, SQL in the code and the README), the settings and bindings (`wrangler.jsonc`), the names of the form controls, the keys of `useAsyncData` and the stored consent, the paths of the endpoints, and the bucket path with a fallback on the old place; the tables are in `worker-names.mjs` |
| `worker-names.mjs`          | The names of step 4, written out (an interface name is a decision, not a translation); read by `apply-worker.mjs`, `map-worker.mjs` and `compare.mjs --worker-map`                                                                                                                                                                                                                                                |
| `map-worker.mjs`            | Translates a record of the old Worker (`worker-golden.mjs --vocabulary old`) or of the forms (`interactions.mjs --vocabulary old`) into the new names, and compares it with a record of the new site (`--against`); the mails are compared byte for byte                                                                                                                                                          |
| `worker-recorder-names.mjs` | The table of names of the Worker recorder, before (`OLD_NAMES`) and after (`NEW_NAMES`) step 4                                                                                                                                                                                                                                                                                                                    |
| `comments.mjs`              | The comment step: lists the comments of the code (`list`, `--dutch`), replaces comments with a translation (`apply`; nothing else changes), lists what still looks Dutch (`remaining`), and proves that the code without comments is equal to a base (`check`)                                                                                                                                                    |
| `strings.mjs`               | The strings step: the texts that developers read in tests and in the checks of the build (titles of tests, messages of assertions, messages of the checks and the scripts): `list`, `apply` (nothing else changes), `remaining`, and `check` (the code with those texts masked is equal to a base)                                                                                                                |
| `map-ids.mjs`               | Translates the ids in a recording of `interactions.mjs`, so a recording of the old site can be compared with one of the new site                                                                                                                                                                                                                                                                                  |
| `class-names.mjs`           | Guard: compares the class names that two builds use, from the files as they are (nothing translated), and fails on any difference that is not an allowed rename; run it after every step                                                                                                                                                                                                                          |
| `og-manifest.mjs`           | Lets `public/afbeeldingen/og/manifest.json` follow a rename in `scripts/og` (keys and hash; the images stay)                                                                                                                                                                                                                                                                                                      |
| `interactions.mjs`          | Drives the forms, the cookie banner, the menu and the player in Chrome and records what a visitor sees and what is sent to the Worker                                                                                                                                                                                                                                                                             |
| `normalise.mjs`             | Makes two builds comparable: build id, timestamps, sitemap time, hashed file names and `data-v-` ids                                                                                                                                                                                                                                                                                                              |
| `snapshot.mjs`              | Writes a manifest of a build, or checks a build against a manifest                                                                                                                                                                                                                                                                                                                                                |
| `compare.mjs`               | Compares two builds file by file; with `--map` the old names are first translated with the plan                                                                                                                                                                                                                                                                                                                   |
| `shots.mjs`                 | Screenshots of every page at 375, 768 and 1280 px, and a pixel comparison of two sets                                                                                                                                                                                                                                                                                                                             |
| `worker-golden.mjs`         | Records the Worker for 55 requests and a maintenance run, with everything simulated (`--vocabulary old                                                                                                                                                                                                                                                                                                            | new` selects the names of the Worker before or after step 4) |
| `reference/`                | What the next step has to keep: `manifest.json` (the build), `interactions.json` (the behaviour) and `worker-golden.json` (the Worker)                                                                                                                                                                                                                                                                            |

## Layers

A name is translated per layer, because each layer has its own style and its own risks: `identifier`, `class`, `cssVar`,
`file`, `dir`, `contentKey`, `contentValue`, `apiPath`, `errorCode`, `envName`, `requestField`, `turnstileAction`,
`dbTable`, `dbColumn`, `dbIndex`, `storageKey`, `runtimeConfig`. Comments and Dutch text for visitors are not names and are
handled in their own steps.

## Make the plan

```sh
node scripts/rename/plan.mjs
```

The plan stops when the glossary differs from `approved.json`. Check `plan/UNKNOWN.md` (must say nothing is unknown) and `plan/PROBLEMS.md`. A collision means two Dutch names get the
same English name; it is only a problem when both are in the same scope, and the step that applies the names decides
per case.

## Apply a step (step 1: files and names in the code)

```sh
node scripts/rename/plan.mjs                 # the plan, from the current code
node scripts/rename/apply.mjs --git --report /tmp/rename-report.md
node scripts/rename/og-manifest.mjs          # only after a rename in scripts/og
```

Run it on a copy of the repository first (`git worktree add`), build there, and compare. `apply.mjs` stops, and changes
nothing, when after the rename a name no longer points at the declaration it pointed at before (a new name that is already
in the scope, two names that become one, a reserved word). Names that belong to a later layer (a content key, a field of the
request or the answer, a class, a column, an environment name) are not renamed in this step and are listed in the report.

## Apply the CSS step (step 2)

```sh
node scripts/rename/plan.mjs
node scripts/rename/apply-css.mjs --report /tmp/css-report.md
```

The report lists the classes that are built from parts (`melding--${soort}`: the base is renamed, the values that make the rest of
the name are renamed with the component that passes them, in `TEXT_REPLACEMENTS`) and every other place that looks like a class
name. The classes that depend on a value of the content (`banner--lichtgoud`) wait for the content step.
Compare with `compare.mjs ... --css-map scripts/rename/plan/applied-css-map.json` (translates the names only where they are
names: class attributes, selectors, strings with class names) and record the driven states as pictures with
`interactions.mjs <dir> <file> <picture dir>`; compare two sets of pictures with `shots.mjs diff` (a spell-check underline in a text
field can flicker: run it again before believing a difference of a few pixels).

## Guard: no class may change except the allowed ones

```sh
node scripts/rename/class-names.mjs <old output> <new output> [--allow banner--lichtgoud=banner--light-gold]
```

Run it after every step. It reads the class names of both builds as they are and fails on any difference that is not in
`--allow` (the CSS step has no list: it is the step that renames classes; every other step has none, or only the class that follows a
value). Do not use the `--css-map` of the step to prove that classes did not change: that map is made by the codemod itself.

## Apply the content step (step 3)

```sh
node scripts/rename/plan.mjs
node scripts/rename/apply-content.mjs --report /tmp/content-report.md
node scripts/rename/og-manifest.mjs     # the keys and the colour value in the manifest of the share images follow
```

The keys are the names in the schema of `content.config.ts`. Every file of `content/` is rewritten on its keys only (the text
under the front matter, and a block of text with `|`, are not touched) and the tool checks for every file that the new data is the
old data with its keys and the colour values translated. Compare with
`compare.mjs ... --content-map scripts/rename/plan/applied-content-map.json --css-map scripts/rename/plan/applied-css-map.json`: the
payload of the pages and the SQL of the collections are compared as data (by key and column name, not by position), so
a change of the order of the keys does not show. The only chunk of JavaScript that is left is the one with the checksums of the dumps.

## Apply the id step (step 2b)

```sh
node scripts/rename/apply-ids.mjs --report /tmp/ids-report.md
```

The report lists the ids, the fixed ends of ids that are made with `${}`, and every string that equals an old id and was not
changed. Compare with `compare.mjs ... --id-map scripts/rename/plan/applied-id-map.json`. `interactions.mjs` also presses Tab and Enter on the
skip link (first stop, focus and scroll) and checks on all 15 pages that no reference points at an id that does not exist. To
compare a recording of the old site with one of the new site, run the old selectors against the old site and translate that
recording with `map-ids.mjs`.

## Apply the Worker step (step 4)

```sh
node scripts/rename/plan.mjs
node scripts/rename/apply-worker.mjs --report /tmp/worker-report.md
```

The identifiers are renamed in the Worker, its tests and the files of the forms only (`IDENTIFIER_FILES`); the local names of other files are
for the sweep at the end. Proof: record the old Worker on the commit before the step (`worker-golden.mjs --vocabulary old --out old.json`) and the new
one on the branch (`--out new.json`), then `node scripts/rename/map-worker.mjs old.json --against new.json`. Do the same with `interactions.mjs --vocabulary old|new`
and `map-worker.mjs --interactions`. The builds are compared with `compare.mjs <old output> <new output> --worker-map` (the names of the
controls, the values and the paths in the HTML, the keys of the payload as data, and the chunks of JavaScript that differ only in pairs of names of the table).

## Apply the comment step (step 5)

```sh
node scripts/rename/comments.mjs list --dutch --text /tmp/dutch.txt      # the Dutch comments, per file, with their index
# write the translations in the same format (a '## file' line, then '[index] <the whole comment with its marks>')
node scripts/rename/comments.mjs apply /tmp/translations.txt
node scripts/rename/comments.mjs check --base <commit before the step>   # the code without comments is equal
node scripts/rename/comments.mjs remaining                               # what still looks Dutch
```

`apply` refuses a file when the code without comments changes (tokens of scripts, text without comments of styles, templates and YAML).
The proof of the step: that check, the same built output as the commit before the step (`compare.mjs`: only `_headers`, which is copied with its
comments, may differ), the same class names, the same Worker record (`worker-golden.mjs --check`) and `pnpm generate`.

## Apply the strings step (step 5b)

```sh
node scripts/rename/strings.mjs list --dutch --text /tmp/strings.txt   # the Dutch texts at the call sites, per file, with their index
# write the translations in the same format as for comments.mjs ('## file', then '[index] <the whole argument>')
node scripts/rename/strings.mjs apply /tmp/translations.txt
node scripts/rename/strings.mjs check --base <commit before the step>  # the code with the texts masked is equal
node scripts/rename/strings.mjs remaining                              # what still looks Dutch at a call site
```

A target is the whole argument of `test()`, `describe()`, `it()`, of an assertion message, and of `fout()`, `errors.push()`, `console.log()` or
`new Error()` in the scripts. The `${...}` parts of a template stay exactly as they are (`check` compares them, except a text inside them).
What a visitor reads (the site, the mails, the answers of the Worker) and the data of the tests (made-up names, URLs, the Dutch texts that the
mails are compared with) are not targets. The proof: that check, the same tests passing in the same order, the checks of the build failing at the
same places for broken outputs, and `pnpm generate`.

## Proof per step

1. Build: `pnpm nuxt generate` (the output is in `.output/public`).
2. Same output as the reference (steps that must not change anything): `node scripts/rename/snapshot.mjs .output/public --check scripts/rename/reference/manifest.json`.
3. After a rename (names changed, nothing else): `node scripts/rename/compare.mjs <reference output> .output/public --map scripts/rename/plan/applied-map.json --layers file,runtimeConfig --layers-js identifier,string --loose-js --ignore afbeeldingen/og/manifest.json`. `applied-map.json` is written by `apply.mjs` and holds exactly what the step renamed. HTML, CSS and files must be equal; for the JavaScript chunks the tool shows each difference that is left (only renamed property names, and names in strings that stay on purpose, are expected there).
4. Pixels: `node scripts/rename/shots.mjs shoot .output/public <dir>` and `node scripts/rename/shots.mjs diff <reference screenshots> <dir>`. This needs `PUPPETEER_CORE` and `CHROME_PATH` in the environment (puppeteer-core and Chrome are not dependencies of the project).
5. Behaviour: `node scripts/rename/interactions.mjs <output dir> <file>` before and after; the two files must be equal (forms with every answer of the Worker, the request bodies, the cookie banner, the menu).
6. Worker: `node scripts/rename/worker-golden.mjs --out <file>` and compare with `reference/worker-golden.json` (or run it with `--check scripts/rename/reference/worker-golden.json`, which exits 1 on any difference), after translating the field names (the NAMES table at the top of `worker-golden.mjs` is the only place that changes in the Worker step).
7. `pnpm test:app`, `pnpm test:worker`, `pnpm lint`, `pnpm typecheck`, and the size of the chunks in the manifest (`totals`).

## The reference

The first reference was a build of main at `7bd3c3e`, the second one at `c79a1fe` (after #131 and #133 were merged); the files in `reference/` are the state after the last step that was merged (now: step 1). Two builds of the same sources are identical after normalisation
(checked by building twice), so any difference against the reference is a real difference. The full reference output and the
screenshots (about 31 MB) are not in the repository; they are in the shared folder `marielle-madern/rename-reference/main-<commit>/`. The screenshots are pixel
exact only on the machine that made them (fonts and the renderer differ per machine); on another machine take both sets again, from the reference commit and from the branch.

## Why the plan is made again

The plan is a list at one moment. It is made again at the start of every step, because the site changes between the steps
(other pull requests are merged), so that the step always works from the current names.
