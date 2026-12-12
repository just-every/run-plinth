# Backup and restore

Export a private archive before moving installations or removing local state. It carries your jobs, approval records, daily-log photos and retained import history.

## Preserve access denials during recovery

From 0.1.3, the archive retains Business token denials for the original installation. Installer grants stay out of the archive. Restore into an empty destination. Before reopening Business access for the same installation, preserve every unexpired row of `agent_door_access_revocations` from the current database, including denials recorded after the backup. Keep the later expiry for duplicate entries. If you cannot recover all those rows, keep Business bearer access closed until every outstanding token has expired. Keep the updated Worker in place until then, since an older Worker cannot enforce these denials.

For a 0.1.2 backup, restore at 0.1.2 first. Apply all four 0.1.3 migrations to the restored copy before starting the updated Worker. Check the job records and owner sign-in, then export a fresh backup. Mailbox verification stays local. The owner must verify their address again on this installation to enable owner mail checks.

## Make a local backup

Run from your Plinth checkout and stop the app before transferring data:

```sh
rer dev --stop
rer export --output exports/plinth.rer
```

If you are running a preview server, stop it with `rer preview --stop` as well. Keep the archive in the checkout's private `exports` folder or at an absolute path outside the checkout. Do not put archives in public assets or build output.

The archive contains:

- Jobs, quotes, change orders, schedules, daily logs, purchase orders, receipts, pay apps and approval snapshots.
- Daily-log photo bytes.
- Import original-byte custody, plans and journals, including erasure history.
- Durable account metadata.

It excludes sessions, credentials, private settings and local outbox messages. Protect the archive as confidential building and client records. Copy it to your own secure storage before relying on it as your backup. You can restart the app with `rer dev` after export.

## Restore into an empty installation

Use a fresh checkout of the same application version. An import restores into an empty destination; it does not merge with existing jobs.

From the destination checkout, run:

```sh
rer import --input /private/path/plinth.rer --yes
rer setup
rer dev
```

Replace `/private/path/plinth.rer` with the archive's actual private path. Enter the destination owner's email privately during setup. Configure its mail and private settings again; the archive does not carry them. Open the newly printed private sign-in link and complete the setup screen if prompted.

Check **Jobs**, accepted quotes, approvals and downloaded daily-log photos. Open **Move in → Import journal** to inspect retained imports. Use the destination's new owner session to manage retained imports.

The recovered owner signs in first. Invite staff and clients again from **People & access** to restore access to their existing account and job records. They must accept the new invitation on this installation.

The private archive keeps the agent audit, including recorded approver and reviewer names, and retired references. The destination starts with fresh Business settings, team mappings and agent policy. Pair it with its own Business, bind its owner and authorize new work. Reconnect single sign-on if the installation uses it. Historical approvals and reviews can be read in the audit. Their requests, credentials, cached calls and relay entries stay with the source. The destination Business feed begins with its own newly authorized activity.

## Recover a released v0.1.1 archive

Plinth v0.1.1 used rer 0.2.161 and could archive the source Business settings and executable agent requests. Its archives, and archives from the earlier custody candidate, have a different schema. A direct import into the corrected edition refuses them with `schema_mismatch`.

1. Keep the original archive and any later erasure journal private. In an isolated, empty checkout of the **exact revision that wrote the archive** (tag `v0.1.1` for that release), install its locked dependencies with `pnpm install --frozen-lockfile`.
2. Use that checkout's CLI to run `pnpm exec rer import --input /private/path/old.rer --yes`. Include the checkout-relative `--journal` when required by an erasure. Keep the recovered installation offline, with the application and scheduled jobs stopped.
3. Update that recovery checkout to the corrected revision, retaining its local D1 state. Install the corrected checkout's locked dependencies. Run `pnpm exec wrangler d1 migrations apply DB --local` to apply the pending migrations in order. This records available human attribution while the source approval and review records are still present.
4. From the upgraded recovery checkout, run `pnpm exec rer export --output /private/path/recovered.rer`. Import this new archive into a separate empty checkout of the corrected revision. Set up the destination owner there and pair to the destination Business.

For a v0.1.1 flag, recovery uses the name on the retained flag event when it can match that event to the marked review, decision, person and time. If the name is missing or the match is ambiguous, the audit keeps the recorded reviewer ID alone. Later profile renames do not change that attribution.

If an intermediate archive omitted the live approval or review records, recovery can preserve only the attribution already in its audit. Upgrade and re-export the original installation when those records are still available.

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
