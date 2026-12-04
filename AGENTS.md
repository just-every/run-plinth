# Plinth: agent instructions

Plinth is a Run Edit Run seed at just-every/run-plinth with the run site run-plinth.com.
Run commands from the seed root. Use the exact `@runeditrun/rer` version in
`package.json` for package-mode seeds. For example, run
`npx -y --cache .rer-home/npm @runeditrun/rer@PIN dev` with the recorded pin.

## Launch for review

Run `rer dev` for a local look. It sets up a fresh checkout on its own.
Share the ready address and keep `RER_OPEN`, a sign-in credential, private to
the owner. Stop with `rer dev --stop` before building or verifying.

## Set up for a company

Run `rer install`, then `rer setup --answers PATH --non-interactive` with
a private mode-0600 JSON file keyed by `rer-setup.json`. Use the company's
approved details and owner mailbox. Keep answers, credentials and sign-in
links out of Git and logs. Use `rer dev` to check setup and sign-in locally.
Follow [bring-it-up](https://github.com/runeditrun/agent-harness/blob/main/skills/bring-it-up/SKILL.md)
for handover and owner approvals.

## Change, deploy and prove

Read `CONTRACT.md` and the seed notes below. Change the UI, rules, schema or
infrastructure to meet the company’s requirements. Run typecheck, the affected
journeys and `rer build`. Use the owner-approved account and settings for
`rer deploy`. After an authorized deployment, run `rer smoke` against that
environment and check the declared job and its cleanup. Use synthetic records
and local mail sinks during development. The owner handles provider sign-in
and payments.

## Take an update

Follow [take-update](https://github.com/runeditrun/agent-harness/blob/main/skills/take-update/SKILL.md)
to merge the release tag and rehearse schema changes on restored data.
For a rer pin move, run `node /path/to/base/foundation/pin-move.mjs --to VERSION`
from the seed root. Review the reported migrations and run the door tests.
Regenerate the edition source lock after the last source or documentation change.

## Agent door and data

Keep the shared [agent door](https://github.com/runeditrun/base/blob/main/modules/agent-door/ADOPTING.md)
and its declared conformance journey current with the rer pin. Enforce live
authority, scoped grants and consent at the server. Require native human
approval when the door declares it. Preserve audit and erasure guarantees.

Keep applied migrations byte-for-byte and put schema changes in new numbered
files. Back up before destructive work and rehearse restore in an empty
destination. Use the product’s signed-in move-in flow to review and reconcile
incoming records. Keep exports private and follow
[backup-and-restore](https://github.com/runeditrun/agent-harness/blob/main/skills/backup-and-restore/SKILL.md).

<!-- The sections above are Base's, regenerated from Base's foundation/template/AGENTS.md. Everything below is this seed's own and is kept as it is. -->

## Work on Plinth

- Read README.md and [the adaptation guide](docs/ADAPTING.md). Plinth manages
  US contractor jobs, approvals, and external bookkeeping.
- Set `OWNER_EMAIL` privately. In the `company` object, use approved public
  values for name, email, phone, website, about, and offers (service names).
  Give a US office address as street, city, ST ZIP and an IANA timeZone.
  Setup saves the company object to source. Keep private records out of it.
- Preserve project `construction/plinth`, edition `plinth`, package
  `@construction/plinth`, Worker `construction-plinth`, and local D1
  `foundation`.
- Authenticate each private handler. Owner and admin manage jobs. Clients see
  only jobs matching their email or an authorized contact record. Bearer
  credentials are draft-only, including credentials issued by an owner.
- Keep money in integer cents, approvals immutable, and authorization and
  optimistic version checks inside the same D1 batch as the decision. Agents
  cannot approve, receive, export, import, or erase.
- Move-in creates inert drafts. Preserve original bytes, import journals,
  native edits, and erasure fences. Backups carry durable business and
  retirement records. The receiving installation establishes fresh access.
- Run `pnpm run verify:adopted` for the local integration and agent checks.
  The suite is capped at 200. Exercise public HTTP or CLI routes with real D1.
- Stage source changes, run `node scripts/edition-authoring/cli.mjs lock`,
  stage `sources.lock.json`, and run the same CLI with `check`.
- Run Base's full publication scan before a public push. Keep private
  settings, credentials, and evidence outside Git.

Lander-Regenerate: node src/plinth/contract-docs.mjs write
