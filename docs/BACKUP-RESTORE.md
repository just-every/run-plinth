# Backup and restore

Export a private installation archive before moving installations or removing local state. A report CSV is a filtered handoff for another tool. The installation archive is the recovery copy, including supported records, original file bytes and history.

## Make a local backup

Run from your Plinth checkout and stop the app before transferring data:

```sh
rer dev --stop
rer export --output exports/plinth.rer --json
```

If you are running a preview server, stop it with `rer preview --stop` as well. Keep the archive in the checkout's private `exports` folder or at an absolute path outside the checkout. Do not put archives in public assets or build output.

If export says an active local operation owns the state, use the stop command named in the refusal. A listener can already be down while the runtime still holds the operation lock. If the CLI names an unmanaged PID, confirm it belongs to this checkout before stopping that process, then retry the export.

The archive contains:

- Jobs, quotes, change orders, schedules, daily logs, purchase orders, receipts, pay apps and approval snapshots.
- Daily-log photo bytes.
- Import original-byte custody, plans and journals, including erasure history.
- Customers, vendors, company settings, custom field definitions and values, saved views, and durable accounts, role definitions and job assignments.

Read the final JSON result for the table names and counts, integrity hashes, exclusions and configuration names. Export verifies the archive before publishing the file and refuses to overwrite a previous archive. Pick a new filename for each backup.

These commands use the local installation. Plinth's CLI does not implement a complete hosted export. For a hosted copy, keep a provider backup of its D1 database and any configured storage in addition to the exact source and private settings, and rehearse hosted recovery separately.

The archive excludes sessions, credentials, private settings, local outbox messages and live delivery authority. Local development personas are suspended in archives. Keep the exact source commit, including your company changes and dependency lockfile, alongside the backup reference. Retain any installation settings needed for recovery in private storage. Store archives and receipts with restricted access, outside public assets and Git. You can restart the app with `rer dev` after export.

## Restore into an empty installation

Rehearse recovery in a separate checkout of the **exact source commit** first. Install its locked dependencies. Import before running setup or starting the destination. The destination must be empty and an import does not merge jobs. Keep the original installation and archive until the drill passes.

From the destination checkout, run:

```sh
rer install
rer import --input /private/path/plinth.rer --yes --json
rer setup
rer dev
```

Replace `/private/path/plinth.rer` with the archive's actual private path. Use the archived owner's current email for the recovery drill. Re-enter private configuration, including mail settings if used. Open the new private sign-in link and complete setup if prompted.

Check **Jobs**, accepted quotes, approvals and downloaded daily-log photos. Open **Move in → Import journal** to inspect retained imports. Run a saved view and export a sample, then sign in separately as a scoped teammate and check which jobs they can read and which writes are refused. For a local dev persona, re-establish access explicitly in the receiving installation. Compare record counts and representative file checksums against the source. A whole-file hash can change on re-export because the new archive has its own metadata and the restored installation has a new authentication generation.

If importing directly into newer code produces a migration refusal or reports skipped tables, stop and inspect the receipt. Restore into the exact archived source first and then rehearse the [source upgrade](UPGRADING.md) against the restored copy.

## Reconnect native receivers

Backups retain an inert checklist of receiver origins, job IDs, event types and
revocations. They omit full endpoint paths, query strings, signing keys, provider
credentials and standing consent. A restored checklist cannot send anything.
Follow [Restoring connector configuration](NATIVE-API.md#restoring-connector-configuration)
to inspect it as the destination owner, re-enter each endpoint privately and
reconnect with a newly minted credential and explicit approval. Configure the
new signing key at the receiver. Scheduled delivery needs a separate fresh
standing grant and never replays pre-grant events automatically. Older archives
without a checklist require manual receiver configuration.

## Erase a job and carry the erasure forward

Only the owner can permanently erase a job. In that job, open **History → Erase this job**, choose **Erase job permanently** and confirm.

Erasure removes the job and its photo bytes, retires its imported source custody and records durable erasure history. If the job shared an imported CSV with other jobs, the whole original CSV becomes unavailable; the other jobs' normalized records remain. Undoing an import is different: undo retains its source custody.

An older offline backup cannot learn about a later erasure by itself. Keep a new archive made after erasure as a trusted later journal:

```sh
rer dev --stop
rer export --output exports/after-erasure.rer
```

Before attempting to restore an older backup, copy this later archive into the empty destination checkout as the private file `after-erasure.rer`. The pinned CLI requires the `--journal` path to be relative to the checkout. Then run:

```sh
rer import --input /private/path/old.rer --journal after-erasure.rer --yes
```

Plinth refuses the old archive when it predates the erasure. This is a refusal, rather than a restore with the erased job silently removed. Restore a current archive instead. Keep journal archives private and securely remove obsolete backups under your retention policy.

## Reset local state

`rer reset --yes` destroys the checkout's local data, accounts, sessions and generated private settings. Export first if you intend to retain them. Stop the app before reset.

Reset keeps source code and owner export archives; it is not a backup command. After reset, setup creates a fresh installation. To recover retained records, restore your archive into that empty destination and run setup again.

For supported transfer flags, run `rer import --help` or `rer export --help`. The [project README](../README.md) covers installation and deployment; the [CSV reference](IMPORT.md#undo-erasure-and-restore) explains import custody and erasure in detail.
