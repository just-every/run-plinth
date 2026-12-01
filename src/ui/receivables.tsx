import { useEffect, useState } from 'react'
import type { receivables } from '../plinth/remittances'
import type { JobProps } from './job'
import { api, cents, Field, Form, money, ReadState } from './shared'

type Report = ReturnType<typeof receivables>
type InvoiceRow = Report['invoices'][number]
type Receipt = Report['remittances'][number]
type Mutate = JobProps['mutate']
const agingLabels = { current: 'Current', '1-30': '1–30 days overdue', '31-60': '31–60 days overdue', '61-90': '61–90 days overdue', '91+': '91+ days overdue' }

function allocations(form: FormData, invoices: InvoiceRow[]) {
 return invoices.flatMap(invoice => {
  const value = form.get(invoice.invoice_id)
  return value ? [{ invoice_id: invoice.invoice_id, amount_cents: cents(value, invoice.invoice_id) }] : []
 })
}

function AllocationFields({ invoices }: { invoices: InvoiceRow[] }) {
 if (!invoices.length) return <p>No issued milestone invoices currently have a balance due.</p>
 return <fieldset><legend>Invoice allocations (USD)</legend>
  <p>Leave an invoice blank to skip it.</p>
  <div className="fields">{invoices.map(invoice => <Field key={invoice.invoice_id} name={invoice.invoice_id} label={`Allocate to ${invoice.number} (${money(invoice.due_cents)} due)`} inputMode="decimal" required={false}/>)}</div>
 </fieldset>
}

function RemittanceRecord({ row, invoices, eligible, today, mutate }: { row: Receipt; invoices: InvoiceRow[]; eligible: InvoiceRow[]; today: string; mutate: Mutate }) {
 const path = `/remittances/${row.id}`
 const earliestReturn = row.allocations.reduce((date, allocation) => allocation.applied_on > date ? allocation.applied_on : date, row.received_on)
 return <details className="record">
  <summary>{row.reference} · {money(row.amount_cents)} · {row.returned ? 'Returned' : `${money(row.unapplied_cents)} unapplied`}</summary>
  <p>{row.method === 'bank' ? 'Bank' : 'Check'} · Received {row.received_on} · Recorded by {row.prepared_by.name}</p>
  <p>Receipt evidence: {row.evidence}</p>
  {row.allocations.length > 0 && <ul>{row.allocations.map(allocation => {
   const invoice = invoices.find(item => item.invoice_id === allocation.invoice_id)
   return <li key={allocation.receipt_id}>{invoice?.number ?? 'Invoice'} · {money(allocation.amount_cents)} applied {allocation.applied_on}</li>
  })}</ul>}
  {row.returned ? <><p>{money(row.returned.amount_cents)} returned {row.returned.returned_on} · {row.returned.reference}</p><p>{row.returned.reason}</p></> : <>
   {row.unapplied_cents > 0 && eligible.length > 0 && <details><summary>Allocate unapplied funds</summary>
    <Form submit="Apply allocations" action={async form => mutate(path + '/allocate', {
     applied_on: form.get('applied_on'), allocations: allocations(form, eligible), confirm: form.get('confirm') === 'on',
    })}>
     <Field name="applied_on" label="Allocation date" type="date" min={row.received_on} defaultValue={today}/>
     <AllocationFields invoices={eligible}/>
     <label><input name="confirm" type="checkbox" required/>I checked the evidence for these allocations.</label>
    </Form>
   </details>}
   <details><summary>Record a full return</summary>
    <p>A full return reverses all allocations and clears this receipt’s unapplied balance.</p>
    <Form submit="Record full return" action={async form => mutate(path + '/return', {
     returned_on: form.get('returned_on'), reference: form.get('reference'), reason: form.get('reason'), confirm: form.get('confirm') === 'on',
    })}>
     <div className="fields">
      <Field name="returned_on" label="Return date" type="date" min={earliestReturn} defaultValue={today}/>
      <Field name="reference" label="Bank or check return reference" maxLength={500}/>
     </div>
     <label>Return reason<textarea name="reason" maxLength={2000} required/></label>
     <label><input name="confirm" type="checkbox" required/>I checked the evidence that the funds were returned.</label>
    </Form>
   </details>
  </>}
 </details>
}

export function ReceivablesPanel({ job, mutate }: Pick<JobProps, 'job' | 'mutate'>) {
 const [report, setReport] = useState<Report>()
 const [error, setError] = useState('')
 const [loading, setLoading] = useState(true)
 const [retry, setRetry] = useState(0)
 useEffect(() => {
  let active = true
  setLoading(true)
  setError('')
  api(`/jobs/${job.id}/receivables`).then(data => {
   if (active) setReport(data)
  }).catch(error => {
   if (active) setError(error.message)
  }).finally(() => {
   if (active) setLoading(false)
  })
  return () => { active = false }
 }, [job.id, job.version, retry])

 const milestones = report?.invoices.filter(invoice => invoice.kind === 'milestone') ?? []
 const eligible = milestones.filter(invoice => invoice.due_cents > 0)
 const overdue = eligible.filter(invoice => invoice.days_overdue > 0).reduce((total, invoice) => total + invoice.due_cents, 0)
 return <section className="side-section receivables-panel" aria-label="Receivables and bank remittances">
  <h3>Receivables and bank remittances</h3>
  <ReadState label="Loading receivables" loading={loading} error={error} retry={async () => setRetry(value => value + 1)}/>
  {report && <>
   <p>Milestone aging as of {report.as_of} ({report.time_zone}). Balances reflect the current ledger.</p>
   <dl className="reconciliation">
    <div><dt>Overdue balance</dt><dd>{money(overdue)}</dd></div>
    <div><dt>Unapplied cash</dt><dd>{money(report.unapplied_cents)}</dd></div>
    <div><dt>Unreleased retainage</dt><dd>{money(report.held_retainage_cents)}</dd></div>
   </dl>
   {milestones.length > 0 && <>
    <dl className="reconciliation" aria-label="Milestone aging buckets">{Object.entries(agingLabels).map(([bucket, label]) =>
     <div key={bucket}><dt>{label}</dt><dd>{money(report.aging[bucket])}</dd></div>)}</dl>
    <div className="invoice-table-scroll" role="region" aria-label="Milestone invoice balances" tabIndex={0}>
     <table className="invoice-table">
      <thead><tr>{['Invoice', 'Due date', 'Age', 'Balance'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{milestones.map(invoice => <tr key={invoice.invoice_id}>
       <th scope="row"><a href={'#invoice-' + invoice.invoice_id}>{invoice.number}</a></th><td>{invoice.due_on}</td>
       <td>{invoice.due_cents <= 0 ? '—' : invoice.days_overdue ? `${invoice.days_overdue} days overdue` : 'Current'}</td>
       <td>{money(invoice.due_cents)}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </>}
   <p>{report.funds_label}.</p>
   <details className="record"><summary>Record a bank or check receipt</summary>
    <Form submit="Record remittance" action={async form => mutate('/remittances', {
     method: form.get('method'), amount_cents: cents(form.get('amount'), 'amount'), received_on: form.get('received_on'),
     reference: form.get('reference'), evidence: form.get('evidence'), allocations: allocations(form, eligible), confirm: form.get('confirm') === 'on',
    })}>
     <div className="fields">
      <label>Receipt method<select name="method"><option value="bank">Bank (including ACH)</option><option value="check">Check</option></select></label>
      <Field name="amount" label="Remittance amount (USD)" inputMode="decimal"/>
      <Field name="received_on" label="Date funds received" type="date" defaultValue={report.as_of}/>
      <Field name="reference" label="Bank statement or check reference" maxLength={500}/>
     </div>
     <label>Remittance evidence<textarea name="evidence" maxLength={4000} required/></label>
     <AllocationFields invoices={eligible}/>
     <label><input name="confirm" type="checkbox" required/>I checked the external receipt evidence.</label>
    </Form>
   </details>
   {report.remittances.length > 0 && <h4>Recorded remittances</h4>}
   {report.remittances.map(row => <RemittanceRecord key={row.id} row={row} invoices={report.invoices} eligible={eligible} today={report.as_of} mutate={mutate}/>)}
  </>}
 </section>
}
