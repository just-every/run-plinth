# Native actuals refresh preview

The signed-in owner can review receipts, stored materials and the projected
billing position in **Billing → Actuals refresh**. A saved preview is separate
from a pay app draft.

## Return to a saved review

After an interruption, choose **Reload sources**. In **Preview history**, match the
reference, date and reviewer. Open **Saved review inputs** to see the assumptions
and allocations on file. **Save private refresh preview** starts a new review.
Check the history first if you are unsure whether the earlier save finished.

## Check the sources

Open **Review sources and prepare preview**. Reload sources before reviewing
a new receipt, native bill or correction. The review retains the source identities,
revisions, recorded dates, review states and checksums of any captured originals.
Older receipt references without captured originals are labelled on the screen.

Enter fresh assumptions for every ledger code: remaining quantity, minutes per unit,
hourly labor cents, unbought cents, risk cents and evidence. Blank assumptions leave the
forecast unavailable. Existing native calculations combine posted actuals with open
commitments and explicit unbought costs. Matched commitments enter once. Pending
scenarios never create approved revenue.

## Read the billing projection

Allocate materials still stored to each schedule of values (SOV) row and its
issued purchase orders (POs).
The preview freezes completed-work values at the last human-approved application.
Shared receipt capacity is allocated once, and approved contract retainage rules
calculate prospective gross, withheld and net values. Missing approved SOV or
retainage terms remain unavailable; an unsupported allocation has a reason.
Under **Prospective SOV and retainage**, compare **Previously billed** with
**Prospective cumulative**. The difference is **Prospective current**. Subtract
the prospective cumulative value from the scheduled total for the projected
balance to finish. A zero increase can be a valid comparison. The preview
reserves nothing. Expand **Stored materials by line** when materials remain
in storage. Match the retained PO allocations and receipt references to the stock
on hand. To review newly installed work, use the
[pay app and its evidence](MAIN-FLOWS.md#pick-up-a-job-mid-claim).
A daily note cannot certify completion.

## Compare saved reviews

Each saved preview retains its assumptions, exact source inventory, unresolved
exception owners and dates, and per-code differences from the prior saved preview.
A source correction marks earlier reviews stale. Historical snapshots remain readable
as history, with stale and inactive review labels. An exact retry with the same
operation ID cannot add another preview or change the reviewed inputs.
Archives retain the history. The destination owner creates a fresh preview.

The private HTTP door is at `/api/plinth/jobs/:id/actuals-refresh`: GET lists current
sources and history, POST saves an explicitly confirmed review, and GET with a preview
ID requires its current source revision and local review. Owner sessions alone use
these doors. Bearer agents and other roles gain no new access.

This preview does not approve field time or production, post a bill, approve or issue
a claim or invoice, publish dates, clear an exception, send or pay. Native discrepancies
remain unresolved, and external accounting actuals remain explicitly unavailable
without authorized synchronization and independent reconciliation.
