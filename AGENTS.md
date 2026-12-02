# Working on Plinth

## Launch for review

When asked to launch, run or review this app as it is (a local look; nothing is
being set up for a company), run these two lines from the checkout root
(the second with the version the first prints) and nothing else:

```sh
npm view @runeditrun/rer time dist-tags --json | node -e 'const p=JSON.parse(require("fs").readFileSync(0)),t=p.time,l=t[p["dist-tags"].latest];console.log(Object.keys(t).filter(v=>/^\d+\.\d+\.\d+$/.test(v)&&t[v]<=l&&Date.now()-Date.parse(t[v])>=6e5).sort((a,b)=>t[a]<t[b]?-1:1).pop())'
npx -y --cache .rer-home/npm @runeditrun/rer@VERSION dev
```

- It installs and sets up a fresh checkout by itself and prints progress; a
  first launch can take several minutes. Give the shell tool at least 10
  minutes. If the tool times out, run the same `rer dev` again: it resumes.
- Never run install, setup, reset or deploy for a review launch, and never ask
  for an email, port, password or answers file. These rules cover review
  launches only, not setting the seed up for a company (next section).
- Give the owner the `RER_READY` address and the `RER_OPEN` link, and ask
  nothing. `RER_OPEN` is a credential: share it only with the owner, in this
  chat. Independently authored apps use their own declared sign-in flow.
- Stop the app with `rer dev --stop`. If a start is refused, the message names
  the cause and the next command: run that command.

Never install `rer` or change PATH for this. Every `rer` in this file means
`npx -y --cache .rer-home/npm @runeditrun/rer@VERSION`, run from the project folder (Node 22 or later;
with none, that is your first fix), so `rer dev` is that line followed by `dev`.
`VERSION` is one rer version for the whole session: the newest npm has listed for at least
10 minutes (for minutes after each publish, `@latest` can name a version npm cannot install yet).
Print it once with the first line of the launch block and write that number into every
command, as rer's own messages do.

## Product and commands

Read README.md and ACCEPTANCE.md. This is contractor job management, with human approvals and external bookkeeping. The run site's tokens live in public/site/theme.css (Inter, chalk-line blue, oxblood, sea-glass; the stepladder mark in public/brand/mark.svg). The installed app's tokens live in public/fonts/fonts.css; public/rer-theme.css holds only Base's --rer-* tokens and the faces, which the installer reads with Base's theme grammar.

For a real owner installation use `rer install`, `rer setup` (enter the owner's email privately), then `rer dev`. Local mail is silently suppressed. `rer dev` opens signed in automatically, including with the legacy `--login` flag; the `client` persona uses `client@dev.localhost`. Never send a dev sign-in link outside the owner's private session.

Run `rer check` for command contract inspection and `rer verify` for CI-equivalent integration checks. While iterating, test only what you touched. The suite is capped at 200 and tests public HTTP or CLI doors with real D1; no pin tests or mocked application behavior. Build and deploy never run tests. Stop your dev/preview server before verification.

`rer export --output exports/installation.rer` makes a private archive. `rer import --input /private/path/installation.rer --yes` restores into an empty destination. Use a later archive as `--journal` when erasures must fence an old backup. `rer reset --yes` destroys local data and private settings; export first if retention is needed. `rer deploy --dry-run` has no provider effects; `rer deploy` requires the account, verified sender and private credentials described in README.md. `rer describe` lists all verbs.

## Change boundaries

- Every server handler authenticates independently. Owner/admin manage; member accounts are clients scoped by job email. A bearer credential always means draft-only agent authority, even when minted by an owner.
- Keep cents integer, approvals immutable, and optimistic versions checked inside the D1 batch. Never allow an agent to approve, receive, export, import or erase.
- Import creates inert drafts using Base import-kit. Preserve its exact original bytes, journal, native-edit conflicts and erasure retirement. CLI portability must include jobs, photos, import custody and erasure journals while excluding credentials and sessions.
- Use small modules, remove superseded paths, and preserve applied migration names. Do not rename project, package, Worker, edition or D1 ids.
- Pin `@runeditrun/rer` exactly and keep package mode; no local CLI copies. Keep copied Base auth byte-exact to its recorded revision. Source attribution is in docs/REUSE.md.
- Before a public push, run Base's full publication scan on the exact tree with zero findings and no exclusions. Research and private evidence stay outside this repository. Never print secrets or commit private settings.

## Lander-Regenerate

CONTRACT.md is the acceptance and status source. After changing it, run
`node src/plinth/contract-docs.mjs write`, then
`node src/plinth/contract-docs.mjs check`. Commit the generated ACCEPTANCE.md
and docs/CLAIMS.md together, then regenerate the edition source lock last.
