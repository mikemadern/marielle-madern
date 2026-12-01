# Contributing to this repository

Short agreements, so that `main` always stays working and easy to follow.

## How we work

1. **Issue**: start with an [issue](https://github.com/mikemadern/marielle-madern/issues/new/choose) (bug or change) and give it a **milestone**.
2. **Branch**: make a branch from `main`, for example `fix/short-description` or `feature/short-description`. Pushing directly to `main` is not possible.
3. **Pull request**: open a PR to `main` and put `Closes #<number>` in the description. Follow the checklist in the PR template.
4. **Merge**: as soon as the checks are green and the PR is approved. Only _rebase merge_ is set up, and the branch is deleted automatically afterwards.

A merge into `main` rolls out the site automatically to the test site, via Workers Builds in Cloudflare (after the go-live to mariellemadern.nl). A PR from a branch in this repo gets its own preview address from Cloudflare. A PR from the fork of the bot account gets it via the workflow _Preview bot-PR_: the address is in a comment on the PR. Deploying by hand is possible with `pnpm run deploy` (without `run`, pnpm starts its own built-in command), see the [`README.md`](README.md).

## Language

Everything for developers is English: code, comments, commit messages, issues, pull requests and documentation. The visible texts of the site (pages, forms, mails) are Dutch and stay Dutch, also when they are quoted in a comment or a test.

## Milestones

Work is followed per milestone, so that you see the progress per subject.

- Give the **issue** a milestone. The PR that closes the issue takes it over **automatically** (job `milestone`).
- If there is no milestone, the PR shows a warning. That does not block merging; then choose one yourself in the sidebar of the PR.
- Dependabot PRs get no milestone.

## An issue for every PR

In principle every PR belongs to an issue. The check `linked-issue` verifies this.

- A small job without an issue (typo, maintenance)? Then put the label **`geen-issue`** on the PR (the name of the label is Dutch because the check looks for exactly that name).
- Dependabot PRs are exempt.

## No `Co-authored-by` in commits

Commits must not contain a `Co-authored-by` line. The check `no-coauthor` looks at all commits in the PR and has no exceptions.

Existing commits that already have one stay as they are: `main` is protected and the history is not rewritten.

## Checks

Before a PR can be merged, these checks must be green:

| Check          | What                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `build`        | `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck` and `pnpm build` |
| `linked-issue` | the PR is linked to an issue (or has the label `geen-issue`)                     |
| `no-coauthor`  | no `Co-authored-by` in the commits                                               |

The job `milestone` is not part of it: it only warns and is not required.

## Running locally

The Node version is in `.node-version`. This repository uses **pnpm**, not npm.

```bash
pnpm install
pnpm dev         # development server on http://localhost:3000
pnpm lint        # checks the code, including accessibility rules
pnpm typecheck   # checks the types
pnpm build       # checks the content and builds the site, the same as the CI
```

The plan, the decisions and the house style are not in this repository, but in the separate documents folder. Security problems: see [`SECURITY.md`](SECURITY.md).
