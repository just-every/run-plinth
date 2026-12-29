import { CollectionReviews } from './collection-reviews'
import { ActualsRefresh } from './actuals-refresh'
import { Invoices } from './invoices'
import { SovBilling, SovSummary } from './sov'
import { claimPosition } from '../plinth/claim-position'
import { ClaimReview, CumulativeForm, SavedClaim } from './claim-review'
import { jobZone, scheduleInstant } from './schedule-views'
import { fulfillment, orderRevision } from '../plinth/purchase-order-model'
import { useState } from 'react'
import { Badge, Action, cents, dateTime, Download, Field, Form, money } from './shared'
import type { JobProps } from './job'
import type { Claim, Order, Reconciliation } from '../plinth/model'

function OrderDelivery({ order, jobId, mutate }: { order: Order; jobId: string; mutate: JobProps['mutate'] }) {
 const path = `/orders/${order.id}`
 const delivery = order.delivery
 const uncertain = delivery?.status === 'sending' || delivery?.status === 'uncertain'
 const canSend = !!order.vendor_email && delivery && (delivery.status !== 'accepted' || delivery.revision !== orderRevision(order))
 return <>
  {delivery && <a href={`/api/plinth/jobs/${jobId}${path}/document`} download>Download approved PO</a>}
  {canSend && <details><summary>Send approved PO to supplier</summary>
   <Form submit="Send approved PO" action={form => mutate(`${path}/send`, { vendor_not_received: form.get('not-received') === 'on' })}>
    <label><input type="checkbox" required /> I approve sending this PO to {order.vendor_email}.</label>
    {uncertain && <label><input type="checkbox" name="not-received" required /> The supplier confirmed the previous send did not arrive.</label>}
   </Form>
  </details>}
  {order.acknowledgment ? <span className="muted">Supplier acknowledged {order.acknowledgment.acknowledged_on} · {order.acknowledgment.by_name} · {order.acknowledgment.reference}</span> :
   <details><summary>Record supplier acknowledgment</summary>
    <Form submit="Save supplier acknowledgment" action={form => mutate(`${path}/acknowledge`, {
     acknowledged_on: form.get('acknowledged-on'), by_name: form.get('contact'),
     reference: form.get('reference'), promised_on: form.get('promised-on') || undefined,
    })}>
     <div className="fields">
      <Field label="Acknowledgment date" name="acknowledged-on" type="date" />
      <Field label="Supplier contact" name="contact" />
      <Field label="Acknowledgment reference" name="reference" />
      <Field label="Promised delivery date" name="promised-on" type="date" required={false} />
     </div>
    </Form>
   </details>}
 </>
}

export function Orders({job,manager,mutate}: JobProps) {
  return <div className="split"><section className="card"><div className="card-head"><h2>Purchase orders</h2><span className="muted">{money(job.orders.filter(o => o.status === 'issued').reduce((sum,o) => sum+o.amount_cents,0), job.currency)} committed</span></div>
    {job.orders.length === 0 && <p className="empty">No purchase orders yet.</p>}
    <ol className="rows">{job.orders.map(o => { const state = fulfillment(o), received = state.received_cents; return <li className={`row${o.status === 'draft' ? ' is-waiting' : ''}`} key={o.id}><div className="row-main"><strong>{o.supplier}</strong><span className="muted">{o.description}</span>
      <div className="meter" role="img" aria-label={`${money(received, job.currency)} of ${money(o.amount_cents, job.currency)} received`}><span style={{width:`${Math.round(received / o.amount_cents * 100)}%`}} /></div><span className="muted">Received: {money(received, job.currency)}</span>
      {o.receipts.map(r => <span key={r.id} className="muted receipt">{r.reference} · {money(r.amount_cents, job.currency)} · {r.recorded_by.name}</span>)}
      {o.lines && <span className="muted">{o.lines.map((l, i) => `${l.cost_code} ${l.description}: ${state.lines[i]!.received} of ${l.quantity} ${l.unit} received${state.lines[i]!.returned !== '0' ? `, ${state.lines[i]!.returned} returned` : ''}`).join(' · ')}</span>}
      {o.status !== 'draft' && <span className="muted">Delivery: {state.delivery_status.replace('_', ' ')}{o.promised_on ? ` · promised ${o.promised_on}` : ''}{o.delivery ? ` · ${o.delivery.label}` : ''}</span>}
      {manager && o.status === 'draft' && <Action className="primary" action={() => mutate('/orders/'+o.id+'/issue')}>Approve and issue PO</Action>}
      {manager && o.status === 'issued' && <OrderDelivery order={o} jobId={job.id} mutate={mutate} />}
      {manager && o.status === 'issued' && state.delivery_status !== 'received' && state.lines.some(line => line.outstanding !== '0') && <div className="inline-form"><Form submit="Record line receipt" action={async f => mutate('/orders/'+o.id+'/receive',{lines:o.lines!.filter(l => f.get('q-'+l.id)).map(l => ({line_id:l.id,quantity:String(f.get('q-'+l.id))})),reference:f.get('reference')})}><div className="fields">{o.lines!.filter((_, i) => state.lines[i]!.outstanding !== '0').map(l => <Field key={l.id} label={`${l.description} (${l.unit})`} name={'q-'+l.id} inputMode="decimal" required={false} />)}<Field label="Delivery ticket or receipt reference" name="reference" /></div></Form></div>}
      {manager && o.status === 'issued' && received < o.amount_cents && !o.lines && <div className="inline-form"><Form submit="Record supplier receipt" action={async f => mutate('/orders/'+o.id+'/receive',{amount_cents:cents(f.get('amount')),reference:f.get('reference')})}><div className="fields"><Field label="Received value" name="amount" inputMode="decimal" /><Field label="Delivery ticket or receipt reference" name="reference" /></div></Form></div>}
    </div><div className="row-end"><strong className="amount">{money(o.amount_cents, job.currency)}</strong><Badge>{o.status}</Badge></div></li> })}</ol></section>
    {manager && <aside className="card side"><h2>Prepare a purchase order</h2><p className="card-lead">Issuing records your commitment. Send the approved order to your supplier through your usual channel.</p><Form submit="Prepare purchase order" action={async f => mutate('/orders',{supplier:f.get('supplier'),description:f.get('description'),vendor_email:f.get('vendor_email'),amount_cents:cents(f.get('amount'))})}><Field label="Supplier" name="supplier" /><Field label="Supplier email" name="vendor_email" type="email" required={false}/><label>Goods or services<textarea name="description" required rows={3} /></label><Field label="Order amount" name="amount" inputMode="decimal" /></Form></aside>}</div>
}
const values: [keyof Reconciliation,string][] = [['base_cents','Accepted quote'],['variation_cents','Approved change orders'],['contract_cents','Contract at preparation'],['previous_cents','Previously billed'],['cumulative_cents','Billed to date'],['current_cents','This pay app'],['remaining_cents','Balance to finish'],['commitments_cents','Supplier commitments'],['received_cents','Supplier receipts'],['outstanding_cents','Outstanding orders']]
function csv(claim: Claim) {
  const r = claim.export?.reconciliation || claim.reconciliation
  const cell = (value: unknown) => '"'+(/^[=+@\-\t\r]/.test(String(value)) ? "'"+String(value) : String(value)).replaceAll('"','""')+'"'
  return ['claim_id,description,currency,'+values.map(v=>v[0]).join(','),[claim.id,claim.description,claim.reconciliation.currency,...values.map(v=>r[v[0]])].map(cell).join(',')].join('\r\n')+'\r\n'
}
export function Billing({job,manager,mutate,role,refresh,go}: JobProps) {
  const [last, setLast] = useState('')
  const shown = manager ? values : values.slice(0, 7)
  const position = manager ? claimPosition(job) : undefined
  const latest = job.claims.findLast(c => c.status === 'draft')
  return <>
    {position && <p><a href="#pay-applications">Review pay applications and work evidence</a></p>}
    {role === 'owner' && <CollectionReviews jobId={job.id} version={job.version} refresh={refresh}/>}
    {role === 'owner' && <ActualsRefresh jobId={job.id} version={job.version}/>}
    <Invoices job={job} manager={manager} mutate={mutate} role={role}/>
    <div className="split">
      <section className="card" id="pay-applications" tabIndex={-1}>
        <div className="card-head"><h2>Pay applications</h2><span className="muted">{job.claims.length} {job.claims.length === 1 ? 'pay app' : 'pay apps'}</span></div>
        {position && <ClaimReview job={job} position={position} go={go}/>}
        {job.claims.length === 0 && <p className="empty">No pay apps prepared yet.</p>}
        {[...job.claims].reverse().map(c => <article className="record" key={c.id} id={'pay-app-'+c.id} tabIndex={-1}>
          <div className="record-head"><h3>{c.description}</h3><Badge>{c.status}</Badge></div>
          {manager && <SavedClaim job={job} claim={c} latest={latest} position={position}/>}
          <dl className="reconciliation">{shown.map(([key,label]) => <div className={key === 'current_cents' ? 'is-key' : undefined} key={key}>
            <dt>{label}</dt><dd>{money(c.reconciliation[key] as number, c.reconciliation.currency ?? job.currency)}</dd>
          </div>)}</dl>
          {manager && <SovSummary claim={c}/>}
          {c.approved_by && <p className="muted">Approved by {c.approved_by.name} · {scheduleInstant(c.approved_by.at, jobZone(job))}</p>}
          {manager && c.status === 'draft' && <Action className="primary" action={() => mutate('/claims/'+c.id+'/approve')}>Approve pay app</Action>}
          {manager && c.status === 'approved' && <Action className="primary" action={async () => { await mutate('/claims/'+c.id+(c.sov?'/issue':'/export')); setLast(c.id) }}>{c.sov?'Issue payment application':'Record export to your books'}</Action>}
          {last === c.id && <p role="status" className="notice">Export recorded. Download the reconciled pay application below.</p>}
          {manager && c.status === 'exported' && <div className="button-row">{c.sov&&<><a href={`/api/plinth/jobs/${job.id}/claims/${c.id}/application.html`} target="_blank" rel="noreferrer">Open printable application</a><a href={`/api/plinth/jobs/${job.id}/claims/${c.id}/application.csv`} download>Download SOV CSV</a><a href={`/api/plinth/jobs/${job.id}/claims/${c.id}/application.json`} download>Download application sources</a></>}<Download filename={'pay-app-'+c.id+'.csv'} data={csv(c)} label="Download pay app CSV" /><Download filename={'pay-app-'+c.id+'.json'} data={JSON.stringify(c.export,null,2)} label="Download full reconciliation" /></div>}
        </article>)}
      </section>
      {manager && <aside className="card side"><h2>Billing plan</h2>
        <SovBilling job={job} mutate={mutate}/>
        {!job.sov?.length && position && <CumulativeForm key={job.id} job={job} position={position} mutate={mutate}/>}
      </aside>}
    </div>
  </>
}
