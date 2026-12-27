import { useState, type ChangeEvent } from 'react'
import { claimPosition, type ClaimPosition } from '../plinth/claim-position'
import type { Claim } from '../plinth/model'
import type { SovApplicationLine, SovLine, SovRevision } from '../plinth/sov-model'
import type { JobProps } from './job'
import { AmountPreview } from './claim-review'
import { Field, FieldError, Form, money } from './shared'
import { PricedChange } from './priced-change'
import { RetainageBilling, RetainageAmounts } from './retainage'

function amount(input: FormDataEntryValue | null, key: string) {
  const text = String(input ?? '')
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) throw new FieldError('Enter dollars with at most two decimal places.', key)
  const sign = text.startsWith('-') ? -1 : 1, [whole, fraction = ''] = text.replace('-', '').split('.')
  const value = sign * (Number(whole) * 100 + Number(fraction.padEnd(2, '0')))
  if (!Number.isSafeInteger(value)) throw new FieldError('Amount is too large.', key)
  return value
}

/** Read the frozen allocation, never today's receipts or an inferred split. */
export function StoredMaterials({ row }: { row: SovApplicationLine }) {
  if (!row.stored_orders?.length) return row.stored_cents ? <p>
    Stored allocation details unavailable.{!!row.order_ids?.length && <> Referenced POs · {row.order_ids.join(', ')}</>}
  </p> : null
  return <>{row.stored_orders.map(order => <p key={order.id}>
    Stored allocation · {money(order.allocated_cents)} · PO {order.id}
    {order.receipts.map(r => <span key={r.id}> · Receipt {r.reference}</span>)}
    {order.returns?.map(r => <span key={r.id}> · Return {r.reference}</span>)}
  </p>)}</>
}

export function SovSummary({ claim }: { claim: Claim }) {
  const app = claim.sov
  if (!app) return null
  return <details open><summary>Schedule of values · revision {app.sov_revision.revision}</summary>
    {app.retainage && <RetainageAmounts value={app.retainage}/>}
    {app.lines.map(row => <section className="record" key={row.id}>
      <h4>{row.cost_code} · {row.description}</h4>
      <p>{row.source.kind === 'variation' ? 'Approved change' : 'Accepted quote'} · revision {row.source.revision}</p>
      <dl className="reconciliation">{[
        ['Scheduled', row.scheduled_cents], ['Prior earned', row.previous_cents], ['Completed to date', row.completed_cents],
        ['Stored materials', row.stored_cents], ['This application', row.current_cents], ['Cumulative earned', row.total_cents], ['Remaining', row.balance_cents],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{money(value as number)}</dd></div>)}</dl>
      {row.evidence && <p>Progress evidence · {row.evidence}</p>}
      <StoredMaterials row={row}/>
    </section>)}
  </details>
}

const dollars = (value: number) => (value / 100).toFixed(2)

/** Gross arithmetic only. Receipt capacity and reviewed sources are checked on preparation. */
function linePreview(row: SovLine, prior: SovApplicationLine | undefined, edits: Record<string, string>) {
  const completed = edits[row.id + '-completed'] ?? dollars(prior?.completed_cents ?? Math.min(row.scheduled_cents, 0))
  const stored = edits[row.id + '-stored'] ?? dollars(prior?.stored_cents ?? 0)
  const previous = prior?.total_cents ?? 0
  try {
    const work = amount(completed, row.id + '-completed'), materials = amount(stored, row.id + '-stored')
    const total = work + materials
    const changed = work !== (prior?.completed_cents ?? 0) || materials !== (prior?.stored_cents ?? 0)
    const issue = row.scheduled_cents < 0
      ? work !== row.scheduled_cents || materials !== 0 ? 'Use the full approved credit with zero stored.' : ''
      : work < 0 || materials < 0 || total < previous || total > row.scheduled_cents
        ? 'Use nonnegative amounts. Their sum must be between prior earned and scheduled value.' : ''
    return { completed, stored, previous, total, changed, issue }
  } catch (error) {
    if (!(error instanceof FieldError)) throw error
    return { completed, stored, previous, total: 0, changed: true, issue: error.message }
  }
}

export function CodedApplication({ job, mutate, current, position }: Pick<JobProps, 'job' | 'mutate'> & {
  current: SovRevision; position: ClaimPosition
}) {
  const [edits, setEdits] = useState<Record<string, string>>({})
  const update = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target
    setEdits(values => ({ ...values, [name]: value }))
  }
  const issued = job.orders.filter(o => o.status === 'issued')
  const previous = new Map(position.previous?.sov?.lines.map(l => [l.id, l]))
  const rows = current.lines.map(row => {
    const prior = previous.get(row.id)
    return { row, prior, ...linePreview(row, prior, edits) }
  })
  const stale = current.contract_cents !== position.contract_cents ||
    current.lines.some(l => l.source.kind === 'quote' && (l.source.id !== position.quote.id || l.source.revision !== position.quote.revision)) ||
    current.lines.filter(l => l.source.kind === 'variation').length !== position.approved.length ||
    position.approved.some(v => !current.lines.some(l => l.source.kind === 'variation' && l.source.id === v.id && l.source.revision === v.revision && l.scheduled_cents === v.amount_cents))
  return <section className="side-section">
    <h3>Prepare a coded payment application</h3>
    {stale && <p className="notice">The schedule of values no longer matches approved scope. Review the revision before preparing a new application.</p>}
    <p>Enter cumulative completed work and materials still stored in USD. Moving stored value into completed work leaves total earned unchanged. Review any earlier draft before preparing another.</p>
    <Form submit="Prepare SOV application" action={async f => {
      await mutate('/claims', { description: f.get('description'), lines: current.lines.map(row => ({
        line_id: row.id,
        completed_cents: amount(f.get(row.id + '-completed'), row.id + '-completed'),
        stored_cents: amount(f.get(row.id + '-stored'), row.id + '-stored'),
        evidence: f.get(row.id + '-evidence'), order_ids: f.getAll(row.id + '-orders').map(String).filter(Boolean),
      })) })
      setEdits({})
    }}>
      <Field label="Application description" name="description"/>
      {rows.map(({ row, prior, completed, stored, previous, total, changed, issue }) => <section className="record fields" key={row.id}>
        <h4>{row.cost_code} · {row.description}</h4>
        <p>{row.source.kind === 'variation' ? 'Approved change' : 'Accepted quote'} · scheduled {money(row.scheduled_cents)}</p>
        <p>Prior earned {money(previous)} · completed {money(prior?.completed_cents)} + stored {money(prior?.stored_cents)}</p>
        <Field label={`Completed to date: ${row.description}`} name={row.id + '-completed'} value={completed} onChange={update} inputMode="decimal"/>
        <Field label={`Stored materials: ${row.description}`} name={row.id + '-stored'} value={stored} onChange={update} inputMode="decimal"/>
        <p>{issue || <>This application {money(total - previous)} · cumulative {money(total)} · remaining {money(row.scheduled_cents - total)}</>}</p>
        {changed && prior?.evidence && <p className="hint">Prior evidence · {prior.evidence}. Record evidence for the revised amounts.</p>}
        <Field label={`Progress evidence: ${row.description}`} name={row.id + '-evidence'} value={edits[row.id + '-evidence'] ?? (changed ? '' : prior?.evidence ?? '')} onChange={update}/>
        <label>Stored-material PO references
          <select name={row.id + '-orders'} multiple={issued.length > 1} defaultValue={issued.length > 1 ? prior?.order_ids ?? [] : prior?.order_ids?.[0] ?? ''}>
            <option value="">No stored materials</option>
            {issued.map(o => <option key={o.id} value={o.id}>PO {o.id} · {o.supplier} · {o.description}</option>)}
          </select>
        </label>
      </section>)}
      <div role="status">
        <strong>Unsaved gross preview · USD</strong>
        {stale || rows.some(r => r.issue) ? <p>Check the schedule of values and line amounts before comparing totals.</p>
          : <AmountPreview job={job} position={position} cumulative={rows.reduce((n, r) => n + r.total, 0)}/>}
      </div>
      <p className="hint">Verify installed work separately. Check all issued PO references for materials still stored. The preview does not validate receipts or calculate retainage.</p>
    </Form>
  </section>
}

export function SovBilling({ job, mutate }: Pick<JobProps, 'job' | 'mutate'>) {
  const current = job.sov?.at(-1), position = claimPosition(job)
  if (!position) return <p>Accept the quote before preparing a schedule of values.</p>
  const sources = [
    ...position.quote.lines.filter(l => l.included !== false).map(l => ({ id: 'quote:' + l.id, name: l.description, code: l.cost_code })),
    ...position.approved.map(v => ({ id: 'variation:' + v.id, name: v.description, code: v.pricing?.base_lines[0]?.cost_code })),
  ]
  const cumulativeOnly = job.claims.some(c => c.status !== 'draft' && !c.sov)
  return <>
    {cumulativeOnly ? <p>An earlier pay app has no coded line history. {current
      ? 'Review the original records with the office before continuing. Earlier progress cannot be assigned to lines automatically.'
      : 'Continue with the cumulative total in Billed to date.'}</p> :
      <details className="side-section" open={!current}><summary>{current ? `SOV revision ${current.revision} · ${money(current.contract_cents)}` : 'Set up a schedule of values'}</summary>
        <p>Freeze the accepted selling lines and approved changes by cost code. Every source needs its retained human-reviewed pricing and tax.</p>
        <Form key={current?.id ?? 'new'} reset={false} submit={current ? 'Record revised schedule of values' : 'Record schedule of values'} action={async f => mutate('/sov', { code_assignments: Object.fromEntries(sources.map(s => [s.id, f.get(s.id)])) })}>
          {sources.map(s => <Field key={s.id} label={`Billing code: ${s.name}`} name={s.id} defaultValue={s.code ?? current?.lines.find(l => l.id === s.id)?.cost_code ?? ''}/>)}
        </Form>
        {current && <p>Original revision retained. Source changes create a new revision and never replace issued applications.</p>}
      </details>}
    {current && !cumulativeOnly && <CodedApplication key={current.id + ':' + (position.previous?.id ?? '')} job={job} current={current} position={position} mutate={mutate}/>}
    <RetainageBilling job={job} mutate={mutate}/><PricedChange job={job} mutate={mutate}/>
    <p>Commercial AIA-style applications are not licensed AIA G702/G703 forms, tax invoices or payment receipts. Obtain any contract-required licensed forms and professional certification separately.</p>
  </>
}
