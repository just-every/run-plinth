import { useEffect, useState } from 'react'
import { CostBillingForm } from './cost-billing'
import type { JobProps } from './job'
import type { Invoice } from '../plinth/invoice-model'
import type { receiptInbox } from '../plinth/receipt-inbox'
import { Action, api, Badge, calendarDay, cents, Field, Form, money, ReadState } from './shared'
import { PayInvoice, PaymentHistory } from './payments'
import { InvoiceCorrections } from './invoice-corrections'
import './invoices.css'

// Invoice list, liability/revenue breakdown and right-hand preparation form derive from the 12ui Billing continuation.
const available=(job:JobProps['job'],deposit:Invoice)=>deposit.receipts.reduce((n,r)=>n+r.amount_cents,0)-(job.invoices??[]).flatMap(i=>i.deposit_applications).filter(a=>a.deposit_invoice_id===deposit.id).reduce((n,a)=>n+a.amount_cents,0)
function InvoiceRecord({invoice:i,job,manager,mutate,role}:Pick<JobProps,'job'|'manager'|'mutate'|'role'>&{invoice:Invoice}) {
 const b=i.balance!,deposits=(job.invoices??[]).filter(d=>d.kind==='deposit'&&d.issued&&available(job,d)>0&&!i.deposit_applications.some(a=>a.deposit_invoice_id===d.id))
 const office=role==='owner'||role==='admin',corrections=i.corrections??[],tax=(i.issued?.tax_cents??0)+corrections.reduce((n,c)=>n+c.document.tax_cents,0),subtotal=(i.issued?.subtotal_cents??0)+corrections.reduce((n,c)=>n+c.document.subtotal_cents,0)
 return <details className="record" id={'invoice-'+i.id}><summary>{i.number??'Draft'} · {i.description} · {money(Math.abs(b.due_cents))} {b.due_cents<0?'customer credit':'remaining'}</summary><p>Due {i.due_on} inclusive in {job.time_zone??'UTC'} · {i.recipient_email}</p><p>{i.terms}</p><dl className="reconciliation">{[['Original gross',b.gross_cents],...(i.issued?[['Current subtotal',subtotal],['Current sales tax',tax]]:[]),['Linked credits',b.credited_cents],['Linked debits',b.debited_cents],['Original withheld',b.withheld_cents],['Released retainage',b.released_retainage_cents],['Current payable',b.payable_cents],['Deposit applied',b.deposit_applied_cents],['Net receipts recorded',b.received_cents],...(office?[['Written-off residual',b.written_off_cents]]:[]),[b.due_cents<0?'Customer credit':'Balance due',Math.abs(b.due_cents)]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{money(value as number)}</dd></div>)}</dl>
 {i.issued&&<div className="button-row"><a href={`/api/plinth/jobs/${job.id}/invoices/${i.id}/document.html`} target="_blank" rel="noreferrer">Open original invoice</a><a href={`/api/plinth/jobs/${job.id}/invoices/${i.id}/document.json`} download>Download invoice JSON</a><a href={`/api/plinth/jobs/${job.id}/invoices/${i.id}/document.csv`} download>Download invoice CSV</a></div>}
 {i.delivery&&<p>{i.delivery.label}</p>}{i.acceptance&&<p>Client acknowledged by {i.acceptance.accepted_by.name}: {i.acceptance.statement}. Acknowledgment is separate from payment.</p>}
 {i.receipts.map(r=><p key={r.id}>{r.received_on} · {money(r.amount_cents)} · {r.method} · {r.reference} · recorded by {r.recorded_by.name}. {r.label}.</p>)}
 {manager&&i.receipts.some(r=>r.accounting_entries?.length)&&<details><summary>Processor accounting entries</summary>{i.receipts.filter(r=>r.accounting_entries?.length).map(r=><section key={r.id}><h4>{r.reference}</h4>{r.accounting_entries!.map((e,n)=><p key={n}>{e.account.replaceAll('_',' ')} · Debit {money(e.debit_cents)} · Credit {money(e.credit_cents)}</p>)}</section>)}</details>}
 {!manager&&i.issued&&b.due_cents>0&&<PayInvoice job={job} invoice={i}/>}
 {i.deposit_applications.map(a=><p key={a.id}>Applied {money(a.amount_cents)} from {(job.invoices??[]).find(d=>d.id===a.deposit_invoice_id)?.number} · {a.recorded_by.name}</p>)}
 <InvoiceCorrections invoice={i} job={job} office={office} mutate={mutate}/>
 {manager&&i.status==='draft'&&<Action action={()=>mutate(`/invoices/${i.id}/issue`)}>Approve and issue invoice</Action>}
 {manager&&i.issued&&!i.delivery&&<Action action={()=>mutate(`/invoices/${i.id}/send`,{confirm:true})}>Approve invoice email</Action>}
 {manager&&i.issued&&b.due_cents>0&&<details><summary>Record an external receipt</summary><Form submit="Record external receipt" action={async f=>mutate(`/invoices/${i.id}/receipt`,{amount_cents:cents(f.get('amount'), 'amount'),received_on:f.get('received_on'),reference:f.get('reference'),method:f.get('method'),confirm:f.get('confirm')==='on'})}><div className="fields"><Field name="amount" label="Receipt amount (USD)" inputMode="decimal"/><Field name="received_on" label="Date funds received" type="date"/><Field name="reference" label="Bank statement or check reference"/><label>Receipt method<select name="method"><option value="bank">Bank</option><option value="check">Check</option></select></label></div><label><input name="confirm" type="checkbox" required/>I checked the external receipt. Plinth did not move or independently verify funds.</label></Form></details>}
 {manager&&i.kind==='milestone'&&i.issued&&b.due_cents>0&&deposits.length>0&&<details><summary>Apply a recorded deposit</summary><Form submit="Apply deposit to invoice" action={async f=>mutate(`/invoices/${i.id}/apply-deposit`,{deposit_invoice_id:f.get('deposit_invoice_id'),amount_cents:cents(f.get('amount'), 'amount')})}><label>Available deposit<select name="deposit_invoice_id">{deposits.map(d=><option key={d.id} value={d.id}>{d.number} · {money(available(job,d))} remaining</option>)}</select></label><Field name="amount" label="Deposit amount to apply (USD)" inputMode="decimal"/></Form></details>}
 {!manager&&i.issued&&!i.acceptance&&<Form submit="Acknowledge this invoice" action={async f=>mutate(`/invoices/${i.id}/accept`,{statement:f.get('statement'),confirm:f.get('confirm')==='on'})}><Field name="statement" label="Invoice acknowledgment statement"/><label><input type="checkbox" name="confirm" required/>I acknowledge this exact invoice. This is not a payment or an electronic signature.</label></Form>}
 </details>
}

function ReceiptInbox({ job, role, mutate }: Pick<JobProps, 'job' | 'role' | 'mutate'>) {
 const [data, setData] = useState<ReturnType<typeof receiptInbox>>()
 const [error, setError] = useState('')
 const [attempt, setAttempt] = useState(0)
 useEffect(() => {
  let current = true
  setError('')
  api('/jobs/' + job.id + '/receipt-inbox').then(
   result => { if (current) setData(result) },
   cause => { if (current) { setData(undefined); setError(cause.message) } },
  )
  return () => { current = false }
 }, [job.id, job.version, attempt])
 if (!data) return <ReadState label="Loading payment receipts" loading={!error} error={error} retry={async () => setAttempt(n => n + 1)}/>
 if (role === 'client' && !data.enabled) return null
 return <section className="side-section" aria-label="Payment receipt inbox">
  <h3>Payment receipt inbox</h3>
  {role === 'owner' && <Action action={async () => {
   const { record } = await mutate('/receipt-inbox', { enabled: !data.enabled })
   if (!record.enabled) setData({ enabled: false, receipts: [] })
  }}>{data.enabled ? 'Disable client receipt inbox' : 'Enable client receipt inbox'}</Action>}
  {data.enabled
   ? <><p>Bank and check payments and returns recorded by your builder.</p>
    {data.receipts.length ? <ul className="rows">{data.receipts.map(receipt => <li key={receipt.id} className="row">
     <div className="row-main">
      <strong>{receipt.invoice_number} · {money(receipt.amount_cents)}</strong>
      <span>{receipt.method === 'bank' ? 'Bank payment' : 'Check payment'} · {calendarDay(receipt.posted_on)}</span>
      {receipt.returns.length > 0 && <ul>{receipt.returns.map(returned => <li key={returned.id}>
       Return of {money(-returned.amount_cents)} · {calendarDay(returned.posted_on)}
      </li>)}</ul>}
     </div>
    </li>)}</ul> : <p>No bank or check payments posted to these invoices yet.</p>}
   </> : <p>Enable to give each assigned client access to receipts and returns for their invoices.</p>}
 </section>
}

export function Invoices({job,manager,mutate,role}:Pick<JobProps,'job'|'manager'|'mutate'|'role'>) {
 const invoices=job.invoices??[],earned=invoices.reduce((n,i)=>n+(i.issued?.earned_revenue_cents??0),0),deposits=invoices.filter(i=>i.kind==='deposit'),received=deposits.flatMap(i=>i.receipts).reduce((n,r)=>n+r.amount_cents,0),liability=job.invoice_deposit_liability_cents??0
 return <>{(role==='owner'||role==='admin')&&<CostBillingForm job={job} mutate={mutate}/>}<div className="split invoice-workspace"><section className="card"><div className="card-head"><h2>Invoices and deposits</h2><span>{invoices.length} records</span></div><p>Numbered invoices, recorded external receipts and deposit allocations. Email delivery and client acknowledgment do not record funds.</p>
 {invoices.length?<div className="invoice-table-scroll" role="region" aria-label="Invoice totals" tabIndex={0}><table className="invoice-table"><thead><tr>{['Invoice','Type','Due date','Gross','Retainage','Deposit applied','Received','Balance'].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{invoices.map(i=><tr key={i.id}><td><a href={'#invoice-'+i.id}>{i.number??'Draft'}</a></td><td>{i.kind}<Badge>{i.status}</Badge></td><td>{i.due_on}</td>{[i.balance!.gross_cents,i.balance!.withheld_cents,i.balance!.deposit_applied_cents,i.balance!.received_cents,i.balance!.due_cents].map((v,n)=><td key={n}>{money(v)}</td>)}</tr>)}</tbody></table></div>:<p>No invoices prepared yet.</p>}
 <section className="side-section"><h3>Deposit and revenue breakdown</h3><div className="invoice-breakdown"><section><h4>Client deposit liability</h4><strong className="amount">{money(liability)}</strong><p>Recorded funds still available to apply.</p><dl className="reconciliation"><div><dt>Deposit receipts recorded</dt><dd>{money(received)}</dd></div><div><dt>Applied to invoices</dt><dd>{money(received-liability)}</dd></div></dl></section><section><h4>Earned construction revenue</h4><strong className="amount">{money(earned)}</strong><p>Issued construction value before tax. Deposits, withheld value and allocations do not create a second earning event.</p></section></div></section>
 <PaymentHistory job={job} manager={manager} mutate={mutate} role={role}/>
 {(role === 'owner' || role === 'client') && <ReceiptInbox key={job.id} job={job} role={role} mutate={mutate}/>}
 <h3>Invoice activity and decisions</h3>{invoices.map(invoice=><InvoiceRecord key={invoice.id} invoice={invoice} job={job} manager={manager} mutate={mutate} role={role}/>)}</section>
 {manager&&<aside className="card side"><h2>Create a draft invoice</h2><p>Request a deposit or bill one issued SOV application as a fixed milestone. Reviewed tax, budgets, approved changes and retainage sources stay with the exact issue.</p><Form submit="Prepare invoice" action={async f=>{const kind=String(f.get('kind'));await mutate('/invoices',{kind,description:f.get('description'),recipient_email:f.get('recipient_email'),due_on:f.get('due_on'),terms:f.get('terms'),...(kind==='deposit'?{amount_cents:cents(f.get('amount'), 'amount')}:{source_application_id:f.get('source_application_id')})})}}><label>Invoice type<select name="kind"><option value="deposit">Client deposit</option><option value="milestone">Milestone from issued application</option></select></label><Field name="description" label="Invoice description"/><Field name="recipient_email" label="Authorized billing email" type="email" defaultValue={job.client_email}/><Field name="due_on" label="Invoice due date" type="date"/><Field name="terms" label="Invoice payment terms"/><Field name="amount" label="Deposit request (USD)" inputMode="decimal" required={false}/><label>Issued SOV application<select name="source_application_id"><option value="">Choose for a milestone invoice</option>{job.claims.filter(c=>c.status==='exported'&&c.sov&&!invoices.some(i=>i.issued&&i.source_application_id===c.id)).map(c=><option key={c.id} value={c.id}>{c.description} · {money(c.reconciliation.current_cents)}</option>)}</select></label></Form></aside>}
 </div></>
}
