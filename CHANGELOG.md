# Changes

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
