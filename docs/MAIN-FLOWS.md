# Run a job

Start with the client's accepted quote. Book the trades on the schedule, keep daily logs, add client-approved change orders and prepare a pay app that reconciles with what you have already billed.

## Pick up a job mid-claim

Open the active job in **Jobs**. If you land on **Today**, open **Schedule** for earlier work. As a field supervisor, give the office the task, actual dates, **Installed so far** and the reference under **Latest evidence**. Use **Daily logs** for site notes.

For the office review, use **All sections** to find these records.

1. In **Schedule → Baselines, forecasts and actual work**, compare the original promise, selected baseline and actual dates. Check **Named schedule revisions** for why dates moved. A booking or forecast is a plan.
2. Open **Actual work evidence history**. Match the task, unit, cost code and evidence reference. Use only the current observation for each task. Six units replacing eight means six so far. If the latest observation omits quantity, leave it unknown. A correction recorded after a change may describe earlier work. Compare the recorded time with the actual start and finish.
3. In **History**, check the accepted quote and approved changes against their **Approved record** snapshots. A quote snapshot can retain its prepared draft status. Read the decision above it. A pricing review alone leaves the contract unchanged.
4. In **Changes**, check which changes entered the contract since the previous pay app. Include approved credits at their negative value. Exclude proposals, even when a site note mentions the work. Under **Sale and change follow-through**, a contract adjustment sets scope. Check the named linked pay app. It may be an earlier application.
5. In **Billing**, select **Review pay applications and work evidence**. Check **Contract changes**, the previous approved or exported pay app and **Balance before drafts**. Find the **Latest draft** by description, preparer and time. Its **Contract at preparation** and **Balance to finish** belong to that snapshot.
6. For a coded application, check each source line and its progress evidence. A cumulative-only record has no line allocation. Confirm the cutoff, work and valuation against the earlier breakdown before assigning dollars to a task. Neither a quantity, a change price, a daily log nor a receipt alone proves completion.

**Returning after an interruption.** Reload the job and look for the saved draft first. Compare each draft separately. Repeated totals may cover the same work. Only approved positions count toward previous billing. Recheck later field observations, proposals and receipts. A proposal can change the supporting cost ledger without changing the agreed contract. A missing warning does not establish that all sources are current.

To check the calculation without saving, enter the reviewed figures under **Billing plan** and read the **Unsaved preview** or **Unsaved gross preview**. Stop before **Prepare pay app** or **Prepare SOV application**. Unsaved entries disappear on reload. A coded preview starts from the last approved amounts. Re-enter any changes against current records. A matching-total reminder helps find an existing draft, but equal totals cannot establish that the work is identical.

## Agree the quote

1. In **Jobs**, create a job with its name, client email and site address (or press **New job** in the top bar).
2. Open **Quote**. Enter **Scope of work**, **Quote total (including sales tax if applicable)** and any **Terms and inclusions**.
3. Press **Prepare quote revision**. You can prepare a new revision before acceptance; only the latest draft can be accepted.
4. To collect signatures online, invite the signers as clients in **People & access**. Additional signers need access through an authorized contact on the job's **Customer** tab. In **Quote**, choose **Present for online signature**, select the signers and set an expiry. Review the budget allocations and enter why work will be scheduled separately. Press **Present fixed-price proposal**.
5. Each designated client signs in, opens the job's **Quote** tab, reviews the proposal and signs using their account name and the consent checkbox. Each can also decline or ask for a revision. If the terms or expiry change, prepare a new quote revision and present it again.
6. After the last signature, the job becomes active and Plinth freezes the original budget and billing baseline. In **Quote**, select **Download signed proposal** for the complete signed copy.

To record an agreement reached outside Plinth, choose **Record external acceptance**, enter the method and reference, and review the schedule choice and budget allocations before pressing **Record client acceptance**. Use a change order for any scope or price changes after acceptance.

## Book trades on the schedule

In **Schedule**, use **Book a trade**: enter the trade or subcontractor, the work to complete, and the start and end in your local time. Press **Book trade**.

The chart shows every booking as a bar on a weekly grid, with today's line and the job's daily logs as milestones. Select a row to see its dates, who prepared and approved it, and the other trades on the job. A manager's booking is booked directly. Plinth refuses overlapping bookings for the same trade across all jobs ("This trade is already scheduled during this time"). Keep the trade's name consistent across bookings.

An agent-prepared booking appears as a dashed draft on an oxblood-edged row, and the strip under the tabs says what the agent prepared and what waits on you. Select it and press **Approve trade booking**.

## Publish a daily log

In **Daily logs**, select the **Log date** and record the work, conditions and decisions. Add up to five PNG or JPEG photos, each no larger than 2 MB. Press **Publish daily log**.

Published logs and their photos are available to the job's authorized people. Open a photo to retrieve it. An agent can prepare a log, but a manager must publish that draft. Photo bytes are included in the installation's [backup archive](BACKUP-RESTORE.md).

## Get a change order approved

1. In **Changes**, describe the exact change in **Change and agreed scope** and enter the **Additional amount**.
2. Press **Prepare change order for client**.
3. Invite the client through **People & access**, using the email on the job. They follow their invitation, sign in and open the job's **Changes** tab.
4. The client reviews the scope and amount, then presses **Approve this change order for…**.

Only an authorized client contact for that job can approve. The contract changes only after approval. A negative amount records a credit. A credit cannot reduce the contract below what has already been billed. Approval history retains the exact scope, amount and approver.

For example, a $418,600.00 accepted quote and an approved $3,240.00 change order give a current contract of $421,840.00.

## Record supplier commitments and deliveries

1. In **Purchasing**, enter the supplier, goods or services and order amount. Press **Prepare purchase order**.
2. Review the draft and press **Approve and issue PO**.
3. Send the approved details to the supplier through your usual channel.
4. As deliveries arrive, enter the **Received value** and **Delivery ticket or receipt reference**, then press **Record supplier receipt**.

Issuing records a commitment in Plinth; it does not send an order or pay the supplier. A receipt adds the delivered value against the issued order. The pay app reconciliation shows supplier commitments, receipts and the outstanding balance.

## Prepare and export a pay app

For a cumulative pay app, enter a milestone in **Pay app description or milestone** and the full cumulative amount in **Billed to date**. Include earlier approved work once. Use the highest approved or exported cumulative position, even when the last approved pay app is still awaiting export. Never add the earlier cumulative totals together.

For a schedule of values (SOV), enter **Completed to date** and the value of **Stored materials** still on hand for each line. Check the issued orders supporting stored amounts. A line with $400 completed and $200 stored previously earned $600. Moving $100 into completed work gives $500 completed and $100 stored, still $600. If completed work reaches $900 with $100 still stored, this application adds $400 on that line. Review the evidence for revised amounts. A newly approved change may need a revised SOV. Keep earlier cumulative-only records intact.

The preview shows gross arithmetic. Confirm the evidence, current scope, prior billing and supplier records separately. The owner’s [actuals refresh preview](ACTUALS-REFRESH.md) keeps approved completed work fixed.

For example, a proposed $780.00 lighting change stays outside this calculation. The earlier pay apps reached $96,410.00 cumulatively. The proposed new total is $142,350.00.

| Record | Amount |
| --- | ---: |
| Accepted quote | $418,600.00 |
| Approved change orders | $3,240.00 |
| Current contract | $421,840.00 |
| Previously billed | $96,410.00 |
| Balance before drafts ($421,840.00 less $96,410.00) | $325,430.00 |
| Billed to date | $142,350.00 |
| This pay app | $45,940.00 |
| Balance to finish | $279,490.00 |

**This pay app** is the increase over previous billing. **Balance to finish** is the contract less the proposed cumulative total. It does not measure the physical work left on site.

When ready to save, use **Prepare pay app** or **Prepare SOV application**. The office reviews the saved draft separately. For a cumulative pay app, **Approve pay app** reserves its billed-to-date position even before export. **Record export to your books**, **Download pay app CSV** and **Download full reconciliation** belong to the later export step. Complete earlier approved exports in order before exporting a later pay app. The billed-to-date value must exceed earlier approved pay apps and stay within the approved contract.

If the contract, earlier pay apps or PO receipts change after preparation, approval asks you to prepare a fresh pay app. Approved records stay fixed. Once exported, download the same approved record again whenever needed.

Use the same gross basis as the accepted quote. A pay app reconciliation records a billing position. It provides no evidence of payment.

## Inspect the history

Open **History** to see each approval, its preparer, approver and revision. Expand **Approved record** to see the snapshot the person approved. The **Job log** under the schedule shows the latest four.

The owner can permanently erase a job from this tab. Read [Backup and restore](BACKUP-RESTORE.md#erase-a-job-and-carry-the-erasure-forward) before doing so.

For automated preparation, see [Agent commands](COMMANDS.md). An agent credential can prepare drafts; people retain approval, receipt, export, import and erasure authority.
