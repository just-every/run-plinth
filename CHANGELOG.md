# Changes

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
