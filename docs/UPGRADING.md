# Upgrade an adapted Plinth checkout

Keep your company changes in commits on your own branch. Record the upstream commit or release tag you started from, and keep company-only instructions and configuration examples together. Leave Worker, project, edition, package and D1 identifiers stable. Store private settings separately.

## Rehearse before touching the working installation

1. Read the new tag's `CHANGELOG.md` and `RELEASE.json`. Review the migration inventory, breaking changes, runtime pins and update instructions. Keep all applied migration files at their original names and exact bytes. Add company schema changes as new migrations.
2. Stop local dev and preview, take an [installation archive](BACKUP-RESTORE.md), and record the exact source commit. Restore that archive into a separate checkout of the old adapted commit. Import before setup so the rehearsal starts with the same data and schema.
3. In the rehearsal checkout, fetch the selected seed tag and merge it into a branch based on your adapted commit. If your `origin` is a company fork, add the seed as a separate remote:

   ```sh
   git remote add upstream https://github.com/just-every/run-plinth.git
   git fetch upstream tag "$next_tag"
   git switch -c rehearse-upgrade
   git merge --no-commit --no-ff "$next_tag"
   git status --short
   ```

   Set `next_tag` to the actual release tag you reviewed. Reuse your existing upstream remote if it already points at the seed. Review even a clean merge. Files kept under your company example directory normally merge independently. If you edited the same code or copy as upstream, resolve the conflict using both changes. Inspect `git diff --name-only --diff-filter=U` and use `git merge --abort` to abandon the rehearsal merge.
4. Resolve source and dependency declarations before refreshing generated files. Keep the upstream runtime pins unless your company intentionally maintains a different pin. If both sides changed dependencies, regenerate `pnpm-lock.yaml` with the declared pnpm and review the result. Resolve `CONTRACT.md` first if it changed, then regenerate `ACCEPTANCE.md` and `docs/CLAIMS.md` with `node src/plinth/contract-docs.mjs write`. After staging the resolved source files, regenerate `sources.lock.json` with `node scripts/edition-authoring/cli.mjs lock`, then run the corresponding `check` commands. Review the regenerated diff before committing.
5. Run `rer install` and `rer setup` with the same receiving owner and settings to apply local migrations, then `rer dev`. Verify the company branding, a representative workflow, saved-view exports, and a scoped teammate's access. Stop the app before `rer check` and `rer verify`. Export a fresh archive on the upgraded version and prove it restores.

Apply the reviewed upgrade to your working copy only after the rehearsal passes. If a migration already ran, recover the retained pre-upgrade archive in an empty checkout of the old code. Switching Git revisions leaves the database at its current schema.
