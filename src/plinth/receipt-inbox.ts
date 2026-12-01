import { requireOwner } from './auth'
import { invoiceRows, type InvoiceReceipt } from './invoice-model'
import { need, recordApproval, type Actor, type Input, type Job } from './model'
import { requirePortalFeature } from './portal-policy'

function postedReceipt(row: InvoiceReceipt) {
 return { id: row.id, posted_on: row.received_on, amount_cents: row.amount_cents }
}

/** The posted invoice ledger is the only source of inbox entries and their stable identities. */
export function receiptInbox(job: Job, actor: Actor) {
 need(!actor.agent_door && (actor.role === 'owner' || actor.role === 'member'), 'Payment receipt inbox is available to the owner and assigned clients', 403, 'forbidden')
 const client = actor.role === 'member'
 if (client) requirePortalFeature(job, 'client', 'billing')
 const enabled = job.receipt_inbox_enabled === true
 const receipts = enabled ? invoiceRows(job).flatMap(invoice => {
  const issued = invoice.issued
  if (invoice.status !== 'issued' || !issued || (client && issued.recipient_email !== actor.email.toLowerCase())) return []
  const payments = invoice.receipts.filter(row => (row.method === 'bank' || row.method === 'check') && !row.processor)
  const returns = new Map<string, ReturnType<typeof postedReceipt>[]>()
  for (const row of payments) {
   if (row.amount_cents >= 0 || !row.reversal_of) continue
   const linked = returns.get(row.reversal_of) ?? []
   linked.push(postedReceipt(row))
   returns.set(row.reversal_of, linked)
  }
  return payments.filter(row => row.amount_cents > 0 && !row.reversal_of).map(row => ({
   ...postedReceipt(row),
   method: row.method,
   invoice_id: invoice.id,
   invoice_number: issued.number,
   returns: returns.get(row.id) ?? [],
  }))
 }).sort((a, b) => b.posted_on.localeCompare(a.posted_on)) : []
 return { enabled, receipts }
}

export function setReceiptInbox(job: Job, actor: Actor, input: Input) {
 requireOwner(actor)
 need(!actor.agent_door, 'Use the signed-in owner door', 403, 'forbidden')
 need(typeof input.enabled === 'boolean', 'Choose whether to publish the payment receipt inbox')
 const before = job.receipt_inbox_enabled === true
 const enabled = input.enabled
 job.receipt_inbox_enabled = enabled
 recordApproval(job, actor, 'receipt-inbox.policy', { id: job.id, prepared_by: job.created_by, revision: job.version }, { before, enabled })
 return { enabled }
}
