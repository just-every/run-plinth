# Plinth source reuse

The following pinned sibling files were fetched read-only from GitHub on 15 October 2026 and read before adaptation. No sibling checkout was changed. These are source adaptations, not an assertion that the sibling applications or their full policy surfaces were incorporated.

| Pinned source | Functions / command branches read and adapted | Plinth implementation and adaptation |
| --- | --- | --- |
| [Glove `commands/quotes.ts`](https://github.com/just-every/run-glove/blob/778474d80bf5f440b42fb8f3364a191908d0e4b9/src/glove/commands/quotes.ts) | `revision`, `approval`, `selfApproval`; `quote.draft`, `quote.revise`, `quote.approve`, `quote.accept` | `src/plinth/quotes.ts` `prepareQuote` / `acceptQuote` and `model.ts` `recordApproval`: append numbered quote revisions, freeze accepted prices, snapshot the exact human decision, retain preparer identity. Plinth records the client's actual acceptance method and evidence in a manager's acceptance action. Native bearer credentials are always agents and cannot make a decision. |
| [Glove `commands/dispatch.ts`](https://github.com/just-every/run-glove/blob/778474d80bf5f440b42fb8f3364a191908d0e4b9/src/glove/commands/dispatch.ts) | `conflicts`, `reviewed`, `book`; `visit.book` | `src/plinth/operations.ts` `checkConflicts` / `prepareSchedule` / `approveSchedule`: compare half-open trade intervals across jobs. This release refuses overlaps instead of offering an override. `store.ts` pins the installation clock observed before reading those intervals so two concurrent managers cannot each commit an overlapping booking. |
| [Locket `agreements.ts`](https://github.com/just-every/run-locket/blob/82478229f356d017bda62b4944b584138ef9671c/src/locket/agreements.ts) | `uploadVersion`, `versionOutcome`, `updateRequest`, `attachRendition` | `src/plinth/quotes.ts` `prepareQuote`: a changed draft creates another revision, supersedes the former draft and requires a fresh decision. An accepted version has no edit path; later economics must use an independently approved variation. |
| [Locket `obligations.ts`](https://github.com/just-every/run-locket/blob/82478229f356d017bda62b4944b584138ef9671c/src/locket/obligations.ts) | `termProposal`, `confirmTermsWrites`, `decideTerm`, `approveNotice` | `src/plinth/quotes.ts` `prepareVariation` / `approveVariation`: a proposed change has no economic effect until a separate recorded human decision. Plinth requires the authenticated client matching the job email to approve, retains immutable wording and cents, and prevents a credit variation from reducing the contract below approved cumulative claims. |
| [Purse `orders.ts`](https://github.com/just-every/run-purse/blob/d0c05bc917909262de43ecb99e1f7ed48432744e/src/purse/orders.ts) | `linePosition`, `commitment`, `remainingValue`; `orders` convert/issue/receipt branches | `src/plinth/operations.ts` `prepareOrder` / `issueOrder` / `receiveOrder`: distinguish draft purchasing from an issued commitment, preserve the issuing person's approval and immutable PO amount, and accumulate append-only partial receipts without exceeding the outstanding amount. This release receives value in integer cents rather than maintaining a supplier catalogue and quantity ledger. |
| [Gauge `billing.ts`](https://github.com/just-every/run-gauge/blob/89dad1e9e7bcb6baaa621931fccfdfa20d3c595a/src/gauge/billing.ts) | `billingCommand` `packet:create` / `packet:approve` | `src/plinth/claims.ts` `reconcile` / `prepareClaim` / `approveClaim` / `exportClaim`: pin source economics at preparation, recheck them at approval, and preserve the approved report. A cumulative claim reserves the increase above previous approved claims exactly once; contract and purchasing changes invalidate an unapproved draft. Re-downloading an exported report returns its same immutable artifact without creating another financial event or approval. |
| [Chest `blobs.ts`](https://github.com/just-every/run-chest/blob/7bf6e3eff153323fedfdd2ef6abb7bfd0222419a/src/chest/blobs.ts) | `digest`, `fromBase64`, `inspect`, `retain`, `serve` | `src/plinth/attachments.ts` `digest` / `fromBase64` / `media` / `prepareDiary` / `serveAttachment`: signature-based photo types, safe names, SHA-256 custody metadata, bounded original bytes and integrity checks on delivery. Plinth stores original bytes as a transactional D1 BLOB, capped at 2 MB per photo and five photos per entry, rather than using an object bucket. Authenticated client delivery is limited to published diary entries on that client's job. |

The multi-week job ledger, client-scoped change-order authority, cumulative pay app reconciliation and native SQL concurrency integration are Plinth work. All money enters as bounded integer USD cents; whole-number quantities extend into checked cent totals. Issued commitments and accepted receipts are shown separately from the contract and claim amounts. The pay app export prepares external bookkeeping and is not an invoice.

Each direct `/api/plinth/**` request authenticates using Base's native session or native fenced credential. Native member accounts are clients only for jobs whose client email matches. Owner/admin sessions manage jobs. A bearer credential, even when minted by an owner, has draft preparation authority and cannot approve, accept, issue, receive, export or erase. Mutation batches repeat authority and record-version checks inside the real D1 transaction. Owner erasure uses the shared portability erasure checkpoint through `src/plinth/import-erasure.ts` as well as native tombstones, so restoring an old journal cannot revive erased custody.

`tests/plinth/domain.test.mjs` exercises the end-to-end lifecycle through actual Worker HTTP handlers and migrated Miniflare D1, with native invitations, provider-edge mail observation and native credential step-up. Import lifecycle tests share the same fixture. No application mock or fallback service is used.

## Plinth visual assets

The stepladder mark (public/brand/mark.svg, with hand-tuned 16 and 32 px favicons) is original Plinth artwork vectorised from the design desk's approved raster; the run site's plates are the desk's approved drawings with their copy removed and rebuilt in HTML. The Lobby, setup and sign-in pages reuse the run site's chalk-line elevation strip (`public/site/band-1536.webp`). Inter and JetBrains Mono are self-hosted under their OFL licences, with provenance in `public/fonts/README.md`. The run-site section components implement the desk-approved page, and the workspace (`src/ui`) implements the owner-picked app screen (desk pick A, 18 Oct 2026), converted through 12ui. The native operator-auth source remains byte-exact to the recorded Base revision; Plinth styles it through its declared theme.

## Demo runtime adoption

Shared Base sources track `rer-v0.2.80` (`11f94fec479228d71ba6d7dd6ea7796c0d42c544`). The verbatim copies and their hashes are recorded in `base-copies.json`; intentional adaptations have origin mappings and retained comparison snapshots in `edition.json`. Applied migrations retain their original bytes and provenance. Demo samples are Plinth domain records; [DEMO.md](../DEMO.md) describes their lifecycle and outbound policy.

PDF rendering for EST-004 uses [Mozilla PDF.js](https://github.com/mozilla/pdf.js), distributed as `pdfjs-dist` under Apache-2.0. Its worker renders retained job PDF originals locally in the installed browser; measured quantities and commercial approvals remain Plinth records.

## Shared company agent door

The agent door tracks Base’s `rer-v0.2.191` commit
`9adaa7ddd1b59e660a05511798ed5ade659ce205` with Plinth’s recorded custody
adaptations. Business settings retain their `rer-v0.2.190` revision. The byte-exact operator auth
copy and its supporting assets retain their revisions in `base-copies.json`.
The 4 December migrations add replay custody, Business-scoped decision relay,
and retired policy and roster references. The native adapters under
`src/plinth/agent-door` apply current grants and Plinth’s draft-only authority
before native writes. `pnpm run verify:adopted` runs the pinned rer verifier with
the checked-in agent-door conformance suite.
