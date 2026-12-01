import { requireManager } from './auth'
import { auditStatement } from './audit'
import { evaluate, rules, today } from './compliance'
import { supplierCostHolds } from './cost-ledger'
import { allocate, costs, period, type CostBill } from './cost-model'
import { requireOpenCostPeriod } from './cost-periods'
import type { Draw } from './lien-waiver-model'
import { cents, DomainError, find, need, recordApproval, stamp, sum, text, usdOnly, type Actor, type Input, type Job } from './model'
import { localDate } from './remittances'
import type { Subcontract } from './subcontracts'
import type { PaymentAllocation, PaymentBill, SupplierPaymentInstruction } from './supplier-payment-model'
import { getVendor } from './vendors'

const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }

function paymentAccess(actor: Actor, action: 'view' | 'approve') {
 requireManager(actor)
 const grant = actor.permissions
 need(!grant || grant.financial && grant.matrix.orders.view && grant.matrix.bills.view &&
  (action === 'view' || grant.matrix.orders.approve && grant.matrix.bills.approve),
 'Subcontract payment access requires current purchasing and bill permissions', 403, 'forbidden')
}

function billSummary(bill: CostBill): PaymentBill {
 return { id: bill.id, reference: bill.reference, due_on: bill.due_on, amount_cents: bill.amount_cents, posted_by: bill.posted_by }
}

function drawPayable(job: Job, sub: Subcontract, draw: Draw, holds: ReturnType<typeof supplierCostHolds>) {
 const state = costs(job)
 const entries = state.bills.filter(bill => bill.status === 'posted')
 const bills = entries.filter(bill => bill.kind === 'bill' &&
  bill.lines.some(line => line.matches.some(match => match.draw_id === draw.id)))
 const billIds = new Set(bills.map(bill => bill.id))
 const credits = entries.filter(bill => bill.credit_of && billIds.has(bill.credit_of))
 const orders = new Set(job.orders.filter(order => order.source?.kind === 'award' && order.source.subcontract_id === sub.id).map(order => order.id))
 const mixed = bills.some(bill => bill.lines.some(line =>
  sum(line.matches.map(match => match.amount_cents)) !== line.subtotal_cents ||
  line.matches.some(match => match.draw_id !== draw.id || !orders.has(match.order_id))))
 const records = (state.supplier_payments ?? []).filter(row => row.instruction.draw_id === draw.id)
 const settled = records.filter(row => row.settlement)
 const pending = records.find(row => !row.settlement)?.instruction
 const gross_cents = sum(bills.map(bill => bill.amount_cents))
 const credit_cents = sum(credits.map(credit => credit.amount_cents))
 const drawHolds = holds.filter(hold => hold.draw_id === draw.id)
 const retained_cents = sum(drawHolds.map(hold => hold.amount_cents))
 const settled_cents = sum(settled.map(row => row.settlement!.amount_cents))
 const payable_cents = Math.max(0, sum([gross_cents, -credit_cents, -retained_cents, -settled_cents]))
 const priorAllocations = settled.flatMap(row => row.instruction.allocations)
 const lines = bills.flatMap(bill => {
  const billCredits = credits.filter(credit => credit.credit_of === bill.id)
  return [...new Set(bill.lines.map(line => line.cost_code))].map(cost_code => {
   const billLines = bill.lines.filter(line => line.cost_code === cost_code)
   const creditLines = billCredits.flatMap(credit => credit.lines.filter(line => line.cost_code === cost_code))
   const net = sum([...billLines.map(line => line.amount_cents), ...creditLines.map(line => -line.amount_cents)])
   const matched = (lines: CostBill['lines']) => sum(lines.flatMap(line => line.matches
    .filter(match => match.draw_id === draw.id).map(match => match.amount_cents)))
   const basis = sum([matched(billLines), -matched(creditLines)])
   const paid = sum(priorAllocations.filter(row => row.bill_id === bill.id && row.cost_code === cost_code).map(row => row.amount_cents))
   return { bill_id: bill.id, cost_code, basis, net, paid, held: 0 }
  })
 })
 for (const hold of drawHolds) {
  const coded = lines.filter(line => line.cost_code === hold.cost_code)
  const weights = coded.map(line => Math.max(0, line.basis))
  if (!weights.some(Boolean)) continue
  allocate(hold.amount_cents, weights).forEach((share, i) => { coded[i]!.held = share })
 }
 const allocationWeights = lines.map(line => Math.max(0, sum([line.net, -line.paid, -line.held])))
 const allocations: PaymentAllocation[] = allocationWeights.some(Boolean)
  ? allocate(payable_cents, allocationWeights).flatMap((amount_cents, i) => amount_cents
   ? [{ bill_id: lines[i]!.bill_id, cost_code: lines[i]!.cost_code, amount_cents }] : [])
  : []
 return { draw_id: draw.id, number: draw.number, through_date: draw.through_date, bills: bills.map(billSummary),
  credits: credits.map(billSummary), gross_cents, credit_cents, retained_cents, settled_cents, payable_cents,
  allocations, records, pending, mixed }
}

export type SupplierPayable = ReturnType<typeof drawPayable> & {
 blocked: { code: string; message: string } | null
 can_settle: boolean
}

function waiverReview(sub: Subcontract, draw: Draw) {
 const accepted = draw.waivers.filter(waiver => waiver.kind === 'conditional' && waiver.status === 'accepted')
 const missing = (sub.lien?.parties ?? []).filter(party => !accepted.some(waiver => waiver.party_id === party.id))
 return { accepted, missing }
}

function releaseBlock(actor: Actor, sub: Subcontract, draw: Draw, payable: ReturnType<typeof drawPayable>,
 compliance: Awaited<ReturnType<typeof currentCompliance>>) {
 if (draw.payment) return { code: 'payment_recorded', message: 'Payment was already recorded for this draw' }
 if (payable.pending) return { code: 'payment_pending', message: 'A released instruction is awaiting settlement' }
 if (sub.status !== 'released') return { code: 'payment_scope', message: 'The subcontract scope must be released' }
 if (payable.mixed) return { code: 'payment_scope', message: 'Each posted bill must be fully matched to this one draw' }
 if (!payable.bills.length || !payable.payable_cents || !payable.allocations.length)
  return { code: 'payment_balance', message: 'There is no outstanding posted payable for this draw' }
 if (payable.bills.some(bill => !bill.posted_by || bill.posted_by.id === actor.id))
  return { code: 'payment_separation', message: 'A different authorized person must release payment', status: 403 }
 const { missing } = waiverReview(sub, draw)
 if (!sub.lien || missing.length)
  return { code: 'waiver_required', message: 'Accept the conditional waiver from each lien party before payment release', details: { parties: missing.map(party => party.name) } }
 if (compliance.holds.length)
  return { code: 'compliance_hold', message: 'Current insurance or license requirements are on hold', details: compliance }
 return null
}

async function currentCompliance(db: D1Database, sub: Subcontract) {
 const [vendor, policy, on] = await Promise.all([getVendor(db, sub.vendor_id), rules(db), today(db)])
 return evaluate(vendor, sub.trade, policy, on)
}

export async function supplierPaymentRead(db: D1Database, job: Job, actor: Actor, path: string[]) {
 paymentAccess(actor, 'view')
 const sub = find(job.subcontracts ?? [], path[0])
 if (path.length === 2) {
  const holds = supplierCostHolds(job)
  const payables = (sub.draws ?? []).filter(draw => !draw.payment)
   .map(draw => ({ draw, payable: drawPayable(job, sub, draw, holds) }))
   .filter(({ payable }) => payable.bills.length || payable.records.length)
  if (!payables.length) return Response.json({ version: job.version, compliance: null, payables: [] }, { headers })
  const compliance = await currentCompliance(db, sub)
  const canApprove = !actor.permissions || actor.permissions.matrix.orders.approve && actor.permissions.matrix.bills.approve
  return Response.json({ version: job.version, compliance, payables: payables.map(({ draw, payable }) => ({
   ...payable, blocked: !canApprove ? { code: 'forbidden', message: 'This account can view the payable' } : releaseBlock(actor, sub, draw, payable, compliance),
   can_settle: canApprove && !!payable.pending,
  })) }, { headers })
 }
 need(path.length === 5 && path[3] === 'instructions', 'Unknown payment handoff route', 404, 'not_found')
 const draw = find(sub.draws ?? [], path[2])
 const row = find((job.cost_records?.supplier_payments ?? []).filter(p => p.instruction.draw_id === draw.id)
  .map(p => p.instruction), path[4])
 await db.batch([auditStatement(db, actor, { kind: 'export', action: 'cost.supplier_payment.download',
  job_id: job.id, subject_kind: 'supplier_payment', subject_id: row.id })])
 return Response.json(row, { headers: { ...headers, 'content-disposition': `attachment; filename="plinth-payment-${row.id}.json"` } })
}

export async function supplierPaymentWrite(db: D1Database, job: Job, actor: Actor, path: string[], input: Input) {
 paymentAccess(actor, 'approve')
 usdOnly(job)
 need(path.length === 4 && ['release', 'settle'].includes(path[3]!), 'Unknown payment handoff action', 404, 'not_found')
 const sub = find(job.subcontracts ?? [], path[0]), draw = find(sub.draws ?? [], path[2])
 const state = costs(job)
 if (path[3] === 'release') {
  const payable = drawPayable(job, sub, draw, supplierCostHolds(job))
  const compliance = await currentCompliance(db, sub)
  const blocked = releaseBlock(actor, sub, draw, payable, compliance)
  if (blocked) throw new DomainError(blocked.code, blocked.message, blocked.status ?? 409, blocked.details)
  need(input.reviewed_version === job.version && cents(input.amount_cents) === payable.payable_cents,
   'The payable changed. Review the current amount and try again.', 409, 'payment_changed')
  const instruction: SupplierPaymentInstruction = { format: 'plinth-supplier-payment-v1', id: crypto.randomUUID(),
   job_id: job.id, subcontract_id: sub.id, draw_id: draw.id, vendor_id: sub.vendor_id, payee: sub.vendor_name,
   currency: 'USD', amount_cents: payable.payable_cents, bills: payable.bills, credits: payable.credits,
   retained_cents: payable.retained_cents, allocations: payable.allocations, compliance,
   waiver_ids: waiverReview(sub, draw).accepted.map(waiver => waiver.id), released_by: stamp(actor),
   instructions: 'For manual processing. Verify the payee in your payment system and process this instruction ID once.' }
  ;(state.supplier_payments ??= []).push({ instruction })
  recordApproval(job, actor, 'cost.supplier_payment.release', { id: instruction.id, prepared_by: payable.bills[0]!.posted_by! }, instruction)
  return { instruction }
 }
 const id = text(input.instruction_id, 'Payment instruction', 100)
 const row = (state.supplier_payments ?? []).find(p => p.instruction.id === id && p.instruction.draw_id === draw.id)
 need(row, 'Payment instruction not found', 404, 'not_found')
 need(!row.settlement, 'Settlement is already recorded for this instruction', 409, 'immutable')
 const amount_cents = cents(input.amount_cents), settled_on = localDate(input.settled_on, 'Settlement date')
 const reference = text(input.reference, 'Settlement reference', 200)
 need(amount_cents === row.instruction.amount_cents, 'Record the exact amount of the released instruction', 409, 'payment_amount')
 need(settled_on >= row.instruction.compliance.checked_on && settled_on >= draw.through_date && settled_on <= await today(db),
  'Settlement date must be on or after the release and draw through-date, and cannot be in the future')
 need(!state.supplier_payments?.some(p => p.instruction.vendor_id === sub.vendor_id &&
  p.settlement?.reference.toLowerCase() === reference.toLowerCase()), 'This settlement reference was already recorded for the payee', 409, 'payment_duplicate')
 const sourcePeriod = settled_on.slice(0, 7)
 const posting_period = period(input.posting_period ?? sourcePeriod)
 requireOpenCostPeriod(job, posting_period)
 const adjustment_reference = posting_period === sourcePeriod ? undefined : text(input.adjustment_reference, 'Settlement adjustment evidence', 200)
 row.settlement = { amount_cents, settled_on, reference, recorded_by: stamp(actor), posting_period,
  ...(adjustment_reference ? { adjustment_reference } : {}) }
 recordApproval(job, actor, 'cost.supplier_payment.settle', { id, prepared_by: row.instruction.released_by }, row)
 return row
}
