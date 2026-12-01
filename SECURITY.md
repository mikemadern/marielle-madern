# Security policy

## Reporting a vulnerability

Did you find a security problem in this website or in the code? Then report it **confidentially** via GitHub:

**[Report a vulnerability](https://github.com/mikemadern/marielle-madern/security/advisories/new)**
(on the repository: tab _Security_ → _Report a vulnerability_)

Your report stays private until there is a fix. Do **not** create a public issue or pull request for a security problem.

Describe as well as you can what you found, where (page or file), how we can reproduce it and what you think the impact is.

## What you can expect

This website is maintained in spare time. Therefore:

- We aim to respond within **7 days**.
- We keep you informed about the progress and let you know as soon as it is fixed.
- We ask you not to make the problem public before there is a fix. We agree on that together with you.
- Do you want to be named in the fix? Let us know. There is no bug bounty or other reward.

## Which version

Only the current code on the `main` branch, and the website that is published from it, is updated. There are no separate releases or older supported versions.

## Scope

**In scope:** the code in this repository (the Nuxt website and the small Worker in `worker/`) and their dependencies.

The pages of the site are static and made in advance, without a login and without payment processing. The three forms (sheet music by e-mail, contact form, newsletter sign-up) go through the Worker, which sends mail via Resend, signs up to the newsletter list in Brevo and keeps messages in a Cloudflare D1 database as a backup (after 30 days the content is anonymized and only the statistics stay in the row, see the README). The secrets (API keys) are only in Cloudflare, never in the repository.

**Out of scope:**

- Websites and services that do not come from this repository (for example Spotify, YouTube, Adobe Fonts, Resend, Brevo, GitHub and the hosting service). Report problems there to the party concerned.
- Denial-of-service or other volume attacks, spam, phishing or social engineering.
- Automated scan reports without demonstrable impact.

## Not a security problem?

- **A question about your data?** See the page _Privacy_ on the website.
- **Other questions?** Use the page _Contact_ on the website.
