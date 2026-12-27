import { useState, type ChangeEvent } from 'react'
import { claimAmounts, claimOrders, type ClaimPosition } from '../plinth/claim-position'
import type { Claim, Job, Variation } from '../plinth/model'
import type { JobProps } from './job'
import { ActualWorkHistory } from './progress-evidence'
import { jobZone, scheduleInstant } from './schedule-views'
import { cents, Field, FieldError, Form, money } from './shared'

export function ScopeSummary({ job, position }: { job: Job; position: ClaimPosition }) {
  const { quote, variation_cents, contract_cents } = position
  return <dl className="reconciliation">
    <div><dt>Accepted quote {quote.revision}</dt><dd>{money(quote.total_cents, job.currency)}</dd></div>
    <div><dt>Approved changes</dt><dd>{money(variation_cents, job.currency)}</dd></div>
    <div><dt>Current contract</dt><dd>{money(contract_cents, job.currency)}</dd></div>
  </dl>
}

/** Match the saved source identity, never the description, position or net dollar total. */
export function ChangeInDraft({ change, previous, draft }: { change: Variation; previous?: Claim; draft?: Claim }) {
  if (change.status === 'draft') return <span>Proposed · excluded from the contract and pay app calculations.</span>
  const includes = (claim: Claim) => claim.reconciliation.variations.some(v => v.id === change.id && v.amount_cents === change.amount_cents)
  const row = draft?.sov?.lines.find(l => l.source.kind === 'variation' && l.source.id === change.id)
  return <>
    {previous && <span>{includes(previous) ? 'Already in the previous pay app’s contract.' : 'Added to the contract since the previous pay app.'}</span>}
    {draft && <span>{!includes(draft) ? 'Outside the latest draft’s saved contract. Review the revised scope in Billing.'
      : row ? <>Latest draft · {money(row.current_cents, draft.reconciliation.currency)} this period for this change.</>
      : 'The draft includes this change in its contract but assigns no separate amount to it.'}</span>}
  </>
}

export function ClaimReview({ job, position, go }: Pick<JobProps, 'job' | 'go'> & { position: ClaimPosition }) {
  const { previous, previous_cents, contract_cents, approved } = position
  const proposals = job.variations.filter(v => v.status === 'draft')
  const drafts = job.claims.filter(c => c.status === 'draft')
  return <>
    <ScopeSummary job={job} position={position} />
    <dl className="reconciliation">
      <div><dt>Previously billed</dt><dd>{money(previous_cents, job.currency)}</dd></div>
      <div><dt>Balance before drafts</dt><dd>{money(contract_cents - previous_cents, job.currency)}</dd></div>
    </dl>
    <p className="job-reference">{previous ? <>Through “{previous.description}” ({previous.status}). </> : 'No approved pay apps yet. '}Approved pay apps count even before export. Drafts reserve nothing.</p>
    {drafts.length > 1 && <p className="notice">{drafts.length} saved drafts. Compare each with the approved position. Adding drafts together can count the same work twice.</p>}
    {(approved.length > 0 || proposals.length > 0) && <details className="side-section">
      <summary>Contract changes · {approved.length} approved · {proposals.length} excluded</summary>
      <ul className="rows">{[...approved, ...proposals].map(v => <li className="row" key={v.id}>
        <div className="row-main"><strong>{v.description}</strong>
          <span>{v.status === 'approved' ? 'Approved' : 'Proposal · excluded'} · {money(v.amount_cents, job.currency)}</span>
          {v.status === 'approved' && <ChangeInDraft change={v} previous={previous} draft={drafts.at(-1)}/>}
          {v.approved_by && <span className="muted">{scheduleInstant(v.approved_by.at, jobZone(job))}</span>}
        </div></li>)}</ul>
      <button className="link-button" onClick={() => go('Changes')}>Review change orders</button>
    </details>}
    <ActualWorkHistory job={job} />
    <p>Compare <button className="link-button" onClick={() => go('Schedule')}>Schedule</button> and <button className="link-button" onClick={() => go('Daily logs')}>Daily logs</button> with the claim. A change sets scope. Field quantities, log entries and receipts alone cannot establish earned value.</p>
  </>
}

/** Flag observable differences only. This is not the full source check at approval. */
function changedSources(c: Claim, job: Job, position: ClaimPosition) {
  const r = c.reconciliation, reasons: string[] = []
  if (r.accepted_quote_id !== position.quote.id || r.contract_cents !== position.contract_cents ||
    r.variations.length !== position.approved.length ||
    position.approved.some(v => !r.variations.some(s => s.id === v.id && s.amount_cents === v.amount_cents))) reasons.push('approved scope')
  if (r.previous_cents !== position.previous_cents) reasons.push('previous billing')
  if (r.budget_revision !== job.budgets?.at(-1)?.revision) reasons.push('budget revision')
  if (c.sov?.sov_revision.id !== job.sov?.at(-1)?.id) reasons.push('schedule of values')
  const orders = claimOrders(job)
  // A receipt and a return can cancel in the totals while changing the saved evidence.
  const receipts = r.cost_ledger?.rows.flatMap(row => row.sources?.procurement ?? []).filter(p => p.kind === 'receipt')
  const newReceipt = receipts && job.orders.some(o => o.status !== 'draft' &&
    [...o.receipts, ...(o.returns ?? [])].some(item => item.amount_cents !== 0 &&
      !receipts.some(p => p.order_id === o.id && p.receipt_id === item.id)))
  if (newReceipt || r.orders.length !== orders.length || orders.some(o => !r.orders.some(s =>
    s.id === o.id && s.amount_cents === o.amount_cents && s.received_cents === o.received_cents))) reasons.push('supplier orders or receipts')
  return reasons
}

export function SavedClaim({ job, claim, latest, position }: { job: Job; claim: Claim; latest?: Claim; position?: ClaimPosition }) {
  const draft = claim.status === 'draft', prepared = Date.parse(claim.prepared_by.at)
  const changed = position && draft ? changedSources(claim, job, position) : []
  return <>
    <p className="muted">{draft && <strong>{latest?.id === claim.id ? 'Latest draft' : 'Earlier draft'} · </strong>}Prepared by {claim.prepared_by.name} · {scheduleInstant(claim.prepared_by.at, jobZone(job))}</p>
    {changed.length > 0 && <p className="notice">Out of date · {changed.join(', ')} changed since preparation. These are saved figures. Reconcile a fresh draft against the current job.</p>}
    {draft && !claim.reconciliation.cost_ledger && <p>No saved cost ledger for this draft. Check the original supporting orders and receipts separately.</p>}
    {draft && job.variations.some(v => v.status === 'draft' && Date.parse(v.prepared_by.at) > prepared) &&
      <p className="notice">A proposal was recorded after this draft. It stays outside the approved contract but can change the supporting cost ledger. Recheck the draft against current sources.</p>}
    {draft && job.schedule_actuals?.some(a => Date.parse(a.recorded_by.at) > prepared) &&
      <p className="notice">Field evidence was recorded after this draft. Check the latest observations against its saved amounts.</p>}
    {!claim.sov && <p>Cumulative only · no line allocations. Check the supporting work records before attributing this amount to a task or change.</p>}
  </>
}

export function GrossAmounts({ previous, cumulative, current, remaining, currency, prospective = false }: {
  previous: number; cumulative: number; current: number; remaining: number; currency?: string; prospective?: boolean
}) {
  return <dl className="reconciliation">
    <div><dt>Previously billed</dt><dd>{money(previous, currency)}</dd></div>
    <div><dt>{prospective ? 'Prospective cumulative' : 'Billed to date'}</dt><dd>{money(cumulative, currency)}</dd></div>
    <div className="is-key"><dt>{prospective ? 'Prospective current' : 'This pay app'}</dt><dd>{money(current, currency)}</dd></div>
    <div><dt>{prospective ? 'Projected balance to finish' : 'Balance to finish'}</dt><dd>{money(remaining, currency)}</dd></div>
  </dl>
}

export function AmountPreview({ job, position, cumulative }: { job: Job; position: ClaimPosition; cumulative: number }) {
  const amounts = claimAmounts(position, cumulative)
  if (amounts.current_cents < 0) return <p>To increase the claim, enter more than {money(amounts.previous_cents, job.currency)} in total.</p>
  if (amounts.remaining_cents < 0) return <p>Above the approved contract by {money(-amounts.remaining_cents, job.currency)}. Check the amounts and exclude proposed changes.</p>
  const matching = job.claims.findLast(c => c.status === 'draft' && c.cumulative_cents === cumulative)
  return <>
    <GrossAmounts previous={amounts.previous_cents} cumulative={cumulative} current={amounts.current_cents} remaining={amounts.remaining_cents} currency={job.currency}/>
    {amounts.current_cents === 0 && <p>No new amount. A new application must increase the approved total.</p>}
    {matching && <p className="notice job-reference">“{matching.description}” is already a draft at this total. Check its saved scope and evidence before preparing another.</p>}
  </>
}

export function CumulativeForm({ job, position, mutate }: Pick<JobProps, 'job' | 'mutate'> & { position: ClaimPosition }) {
  const [input, setInput] = useState('')
  let value: number | undefined, error: string | undefined
  if (input) {
    try { value = cents(input) } catch (cause) {
      if (!(cause instanceof FieldError)) throw cause
      error = cause.message
    }
  }
  return <>
    <h2>Prepare the next pay app</h2>
    <p className="card-lead">Include the {money(position.previous_cents, job.currency)} already billed in the total. After an interruption, check saved drafts first.</p>
    <Form submit="Prepare pay app" action={async f => {
      await mutate('/claims', { description: f.get('description'), cumulative_cents: cents(f.get('amount'), 'amount') })
      setInput('')
    }}>
      <Field label="Pay app description or milestone" name="description" placeholder="Pay app 1 · demolition and framing" />
      <Field label="Billed to date" name="amount" inputMode="decimal" onChange={(event: ChangeEvent<HTMLInputElement>) => setInput(event.target.value)} />
      <div role="status">
        {input && (value === undefined ? <p>{error}</p> : <>
          <strong>Unsaved preview · {job.currency ?? 'USD'}</strong>
          <AmountPreview job={job} position={position} cumulative={value}/>
        </>)}
      </div>
    </Form>
  </>
}
