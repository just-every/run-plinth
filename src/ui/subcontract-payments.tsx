import { useEffect, useState } from 'react'
import type { ComplianceCheck } from '../plinth/compliance'
import type { SupplierPayable } from '../plinth/supplier-payments'
import type { JobProps } from './job'
import { Action, api, Field, Form, money, ReadState } from './shared'

type Payables = { version: number; payables: SupplierPayable[]; compliance: ComplianceCheck | null }

export function SubcontractPayments({ job, subcontractId, mutate }: Pick<JobProps, 'job' | 'mutate'> & { subcontractId: string }) {
 const path = `/subcontracts/${subcontractId}/payables`
 const url = `/jobs/${job.id}${path}`
 const [result, setResult] = useState<Payables>()
 const [error, setError] = useState('')
 const [attempt, setAttempt] = useState(0)
 useEffect(() => {
  let current = true
  setError('')
  api(url).then(value => { if (current) setResult(value) })
   .catch(cause => { if (current) setError(cause.message) })
  return () => { current = false }
 }, [url, job.version, attempt])

 if (error || !result)
  return <ReadState label="Reading payment handoff" error={error} loading={!error} retry={async () => setAttempt(value => value + 1)} />
 if (!result.payables.length) return null
 const amount = (value: number) => money(value, job.currency)
 return <section aria-label="Subcontract payment handoff">
  <h3>Payment handoff</h3>
  {result.payables.map(payable => <details key={payable.draw_id}>
   <summary>Draw {payable.number} · {amount(payable.payable_cents)} outstanding</summary>
   <ul>{payable.bills.map(bill => <li key={bill.id}>
    {bill.reference} · Due {bill.due_on} · {amount(bill.amount_cents)} · Posted by {bill.posted_by?.name ?? 'Unknown'}
   </li>)}</ul>
   {!!payable.credits.length && <ul>{payable.credits.map(credit => <li key={credit.id}>
    Credit {credit.reference} · {amount(credit.amount_cents)}
   </li>)}</ul>}
   <dl>
    <dt>Posted bills</dt><dd>{amount(payable.gross_cents)}</dd>
    <dt>Credits</dt><dd>{amount(payable.credit_cents)}</dd>
    <dt>Retainage held</dt><dd>{amount(payable.retained_cents)}</dd>
    <dt>Recorded settlements</dt><dd>{amount(payable.settled_cents)}</dd>
    <dt>Outstanding</dt><dd>{amount(payable.payable_cents)}</dd>
   </dl>
   {payable.blocked ? <p>{payable.blocked.message}</p>
    : <Action action={async () => {
     try {
      await mutate(`${path}/${payable.draw_id}/release`, { reviewed_version: result.version, amount_cents: payable.payable_cents })
     } finally {
      setAttempt(value => value + 1)
     }
    }}>Release {amount(payable.payable_cents)} for manual payment</Action>}
   {result.compliance && [...result.compliance.holds, ...result.compliance.flags].map((issue, index) =>
    <p key={index}>{issue.kind.replaceAll('_', ' ')} · {issue.problem.replaceAll('_', ' ')}</p>)}
   {payable.records.map(({ instruction, settlement }) => <div key={instruction.id}>
    <p>{amount(instruction.amount_cents)} released by {instruction.released_by.name}.
     {settlement ? ` Settled ${settlement.settled_on} · ${settlement.reference}.` : ' Process this instruction once in your payment system.'}</p>
    <a href={`/api/plinth${url}/${payable.draw_id}/instructions/${instruction.id}`} download>Download payment instruction</a>
    {!settlement && payable.can_settle && <Form submit="Record settlement" action={form => mutate(`${path}/${payable.draw_id}/settle`, {
     instruction_id: instruction.id, amount_cents: instruction.amount_cents, settled_on: form.get('settled_on'), reference: form.get('reference'),
     ...(form.get('posting_period') ? { posting_period: form.get('posting_period'), adjustment_reference: form.get('adjustment_reference') } : {}),
    })}>
     <div className="fields">
      <Field name="settled_on" label="Settlement date" type="date" />
      <Field name="reference" label="Bank or payment reference" />
     </div>
     <details>
      <summary>Settlement in a closed month</summary>
      <Field name="posting_period" label="Open posting month" type="month" required={false} />
      <Field name="adjustment_reference" label="Adjustment evidence" required={false} />
     </details>
    </Form>}
   </div>)}
  </details>)}
 </section>
}
