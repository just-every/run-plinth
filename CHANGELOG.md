# Changes

## 0.1.7 (31 Dec 2026)

In My to-dos, choose Refresh to-dos to see templates saved on another screen. Filter to-dos also checks for new templates. Submit the same filter again to restore its search after looking up something else in Reusable to-do templates. Submit a blank search to clear it. If the list is marked out of date, retry before choosing a checklist.

When attaching a checklist to a schedule, compare the to-do title and checklist items beside each name. Expand a longer list to see every item. If the name, title and items are identical, the choices still look alike. Stop if you cannot tell which one to use.

“Export recorded” confirms the payment application. A conflict in v0.1.5 may have left an unnumbered invoice draft. Match the job, signed change, linked application, tax and total against issued invoice numbers and your books. For an issued invoice, open Changes → Review linked billing drafts, choose the original number and download its JSON. Stop on any mismatch or uncertain delivery. Never issue, send or charge again to find out what happened. Approve a reconciled draft separately only after its linked application has issued.

Back up v0.1.6 and rehearse on an isolated copy. Keep rer 0.2.239, settings, branding and existing migrations. No new migration is needed. Check saved templates, schedule bindings and date anchors, billing drafts and invoice numbers before resuming work.

To return, stop writes and background jobs. Back up current data and run signed v0.1.6 on an isolated copy of those records with the same settings and providers disconnected. Keep later approvals, payments, erasures and access denials. Follow docs/BACKUP-RESTORE.md. Never rewind the database. Compare bindings, drafts and numbered invoices. In v0.1.6 reload the page for new templates and avoid changing a schedule if names alone are ambiguous.

## 0.1.6 (29 Dec 2026)

Open My to-dos → Reusable to-do templates to find a saved checklist after a restart. Search by name, title or checklist item, then review it on the intended job. Saving a template leaves the job unchanged until you create the to-dos.

For a signed change, Plinth waits for the linked payment application to be issued before offering invoice approval. Each invoice JSON download uses its invoice number as the filename. To recover an earlier draw, open Changes → Review linked billing drafts, choose the original invoice number and download its JSON.

In v0.1.6 the schedule picker showed only the template name. See v0.1.7 for the checklist details now available.

“Export recorded” refers to the pay application. An earlier conflict may have left the invoice in Draft. Before acting on a draft, match the job, signed change, application, tax and total against issued invoice numbers and your books. If an invoice exists, use that number. If the result is unclear, stop and reconcile it. Never repeat an issue, send or charge to find out what happened.

Back up v0.1.5 and rehearse on an isolated copy. Keep rer 0.2.239, local settings, branding and all existing migrations. No new migrations are required. Follow docs/BACKUP-RESTORE.md to preserve access denials. Check saved templates and numbered invoices before resuming work.

To check a return, stop writes and background work. Use signed v0.1.5 on an isolated copy of the current records with the same settings. Keep later approvals, invoices, checklists and history. Do not restore an older database. In v0.1.5, find templates under Job to-dos → Apply a standalone to-do template. The invoice timing issue can recur there. Keep billing stopped and return to v0.1.6 before resuming it.

## 0.1.5 (27 Dec 2026)

Show how approved scope, earlier recorded totals and overlapping drafts affect the current pay-application preview. Keep source evidence and purchasing references visible.

No new migrations. Keep rer 0.2.239 and existing installation settings.

To go back, serve v0.1.4 again on the same data and settings. Pay apps, approvals and purchase orders stay. A pay app drafted on either version can be approved on the other, and an overlapping draft is still refused. The explanation of earlier recorded and overlapping amounts goes away until you return.

## 0.1.4 (16 Dec 2026)

Jobs now shows job status, contract value and the next booking together, with filters for active work, quotes and decisions waiting on you. Inside a job, use All sections to find a tool or switch between Gantt, Calendar and List in Schedule. Selecting a task brings its booking into focus on a phone.

Back up before updating from 0.1.3. Preserve local settings and branding, install the frozen dependencies with rer 0.2.239 and follow the normal update procedure. No new migrations are required. Follow docs/BACKUP-RESTORE.md to retain all unexpired Business access denials and keep access closed if any are missing until the affected tokens expire. Mailbox verification remains local to the installation. Check Jobs and Schedule with each existing role before switching traffic.

## 0.1.3 (12 Dec 2026)

A paired Business can verify the active Plinth owner before opening the app. Unsigned requests cannot read owner details. Plinth also retains Business access denials in backups and excludes installer grants. After an upgrade or restore, the owner must confirm their email on this installation before the owner mail check can send.

Back up first. Preserve local settings and branding. Install the frozen dependencies with rer 0.2.239 and use the normal update procedure. Rehearse all four migrations on a restored copy, then apply them in order before switching Workers. Follow docs/BACKUP-RESTORE.md to preserve all unexpired access denials, including those issued after a backup. Keep Business access closed if any denial is missing until the affected tokens expire. Leave the new mailbox tables empty until the owner signs in with verified email.

## 0.1.2 (4 Dec 2026)

- Set up from company answers to open a branded Jobs workspace and a client portal with your introduction and services.
- Pin rer 0.2.192, mount its owner-mail smoke check with Plinth’s native sender, and refresh Base’s agent door and Business settings, including replay custody and Business-scoped audit relay.
- Recover historical reviewer names from matching flag events when upgrading a v0.1.1 archive.
- Inherit Base’s setup, adaptation, and update instructions in AGENTS.md.

## 0.1.1 (2 Dec 2026)

The signed-in rail and top bar, browser titles, agent strip, payment application title and staff email subjects use the application name saved during setup (`src/branding.json`). The header makes room for longer names.

- Pins rer 0.2.161.

## 0.1.0 (27 Nov 2026)

First published release.

- Mail off by default for a hosted installation: `MAIL_PROVIDER=none` needs no sender or mail key, every send is refused with `mail_off` without contacting a provider, and the owner signs in with `rer signin` (new migration `202611270100_owner_signin.sql` adds the `oa_owner_signins` table it writes).
- RER 0.2.143. The demo workflow deploys each published release at its tag.
- The agent surface declares the written job record for its quote journey step.
- RELEASE.json lists all 60 core migrations.
