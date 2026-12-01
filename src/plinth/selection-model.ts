import { delegationProof } from './selection-delegation-model'
import { cents, find, need, object, stamp, text, type Actor, type Input, type Job, type Stamp } from './model'
import { day, fulfillment } from './purchase-order-model'
import { nextDate, wallClock } from './time-zone'
import { productDiscontinued } from './product-source'

export interface SelectionOption { id: string; name: string; specifications: string; supplier: string; price_cents: number; product_notices?: string[]; product_source?: import('./product-model').ProductSource }
export interface SelectionDecision { id: string; revision_id: string; kind: 'request' | 'reminder' | 'dispute' | 'withdraw'; reason: string; by: Stamp; attachments: import('./model').Attachment[] }
export interface Substitution { previous_revision_id: string; previous_option: SelectionOption; unavailable_reason: string; available_on: string; previous_available_on: string; specification_comparison: string; date_impact_days: number; proposed_by: Stamp; builder_approved_by?: Stamp }
export interface SelectionRevision { substitution?: Substitution; id: string; revision: number; room: string; category: string; allowance_cents: number; cost_code: string; decision_on: string; lead_days: number; options: SelectionOption[]; procurement?: ReturnType<typeof selectionTracker>; schedule_case?: SelectionScheduleCase; status: 'draft' | 'presented' | 'signed'; prepared_by: Stamp; presented_by?: Stamp; signature?: { option: SelectionOption; by: Stamp; statement: string; delegation?: import('./selection-delegation-model').DelegatedSignature } }
export interface Selection { installation_task_id?: string; delegations?: import('./selection-delegation-model').SelectionDelegation[]; decisions?: SelectionDecision[]; id: string; revisions: SelectionRevision[]; comments: { id: string; revision_id: string; text: string; by: Stamp }[] }
interface SelectionScheduleCase {
 status: 'open' | 'closed'
 deadline?: { latest_safe_on: string; lead_days: number }
 installation?: { description: string; starts_on: string }
 reminder?: { message: string; substitute?: { option_id: string; price_difference_cents: number } }
}

export function selectionDeadline(job: Job, selection: Selection, revision: SelectionRevision) {
 const task = job.schedules.find(t => t.id === selection.installation_task_id && t.status === 'booked')
 if (!task) return
 const starts_on = wallClock(Date.parse(task.start), job.time_zone ?? 'UTC').date
 // Before the client chooses, allow enough time for the slowest offered option.
 const options = revision.signature ? [revision.signature.option] : revision.options
 const lead_days = Math.max(...options.map(option => option.product_source?.lead_days ?? revision.lead_days))
 const latest_safe_on = nextDate(starts_on, -lead_days)
 const window_start = nextDate(latest_safe_on, -7)
 const remind_on = revision.decision_on < window_start ? revision.decision_on : window_start
 return { deadline: { latest_safe_on, lead_days }, installation: { description: task.description, starts_on }, remind_on }
}

export function selectionDecisionDue(revision: SelectionRevision, safeOn = revision.schedule_case?.deadline?.latest_safe_on) {
 return safeOn && safeOn < revision.decision_on ? safeOn : revision.decision_on
}

export function selectionScheduleCase(job: Job, selection: Selection, revision: SelectionRevision, procurement: ReturnType<typeof selectionTracker>, client: boolean): SelectionScheduleCase | undefined {
 if (!selection.installation_task_id || revision !== selection.revisions.at(-1)) return
 const held = decisionHeld(selection, revision.id)
 const closed = revision.status === 'signed' && !held && procurement.some(p => p.delivery_status === 'received')
 const result: SelectionScheduleCase = { status: closed ? 'closed' : 'open' }
 const schedule = selectionDeadline(job, selection, revision)
 if (!schedule) return result
 result.deadline = schedule.deadline
 if (client) return result
 result.installation = schedule.installation
 const today = wallClock(Date.now(), job.time_zone ?? 'UTC').date
 if (revision.status === 'presented' && !held && today >= schedule.remind_on) {
  const [primary, ...alternates] = revision.options
  const alternate = alternates.find(option => !option.product_source || !productDiscontinued(job, option.product_source))
  const decision_on = selectionDecisionDue(revision, schedule.deadline.latest_safe_on)
  result.reminder = {
   message: `Please review the ${revision.room} · ${revision.category} options by ${decision_on} so we can order in time for installation.`,
   ...(primary && alternate ? { substitute: { option_id: alternate.id, price_difference_cents: alternate.price_cents - primary.price_cents } } : {}),
  }
 }
 return result
}

export function selectionRevision(input: Input, actor: Actor, revision: number): SelectionRevision {
 need(Array.isArray(input.options) && input.options.length > 0 && input.options.length <= 30, 'Provide one to 30 priced options')
 const options = input.options.map(value => { const o = object(value); return { id: crypto.randomUUID(), name: text(o.name, 'option name', 200), specifications: text(o.specifications, 'specifications', 4000), supplier: text(o.supplier, 'supplier', 200), price_cents: cents(o.price_cents, 'option price') } })
 const lead_days = input.lead_days; need(typeof lead_days === 'number' && Number.isInteger(lead_days) && lead_days >= 0 && lead_days <= 3650, 'Lead time must be zero to 3650 calendar days')
 return { id: crypto.randomUUID(), revision, room: text(input.room, 'room', 200), category: text(input.category, 'category', 200), allowance_cents: cents(input.allowance_cents, 'allowance'), cost_code: text(input.cost_code, 'cost code', 40), decision_on: day(input.decision_on, 'decision date'), lead_days, options, status: 'draft', prepared_by: stamp(actor) }
}
export function selected(job: Job, selectionId: string, revisionId: string) {
 const selection = find(job.selections ?? [], selectionId), revision = find(selection.revisions, revisionId)
 need(revision.status === 'signed' && revision.signature, 'The selection needs a client signature before ordering', 409, 'selection_unsigned')
 need(!decisionHeld(selection, revision.id), 'This decision is disputed, withdrawn or superseded by a proposed substitute; obtain a fresh client and builder decision', 409, 'selection_held')
 return { selection, revision, option: revision.signature.option }
}
/** Client tracker exposes only the chosen selection's fulfillment facts, never the office PO. */
export function selectionTracker(job: Job, selectionId: string, revisionId: string, officeDetails = false) {
 return job.orders.filter(o => o.source?.kind === 'selection' && o.source.selection_id === selectionId && o.source.revision_id === revisionId && (officeDetails || o.status !== 'draft')).map(o => {
  const f = fulfillment(o)
  return { order_id: o.id, delivery_status: f.delivery_status, acknowledged_on: officeDetails ? o.acknowledgment?.acknowledged_on : undefined, promised_on: o.promised_on, quantities: f.lines.map(l => ({ ordered: l.ordered, received: l.received, returned: l.returned, outstanding: l.outstanding })) }
 })
}
export function decisionHeld(selection: Selection, revisionId: string) {
 const index=selection.revisions.findIndex(r=>r.id===revisionId)
 return !!selection.decisions?.some(d=>d.revision_id===revisionId&&['dispute','withdraw'].includes(d.kind)) || selection.revisions.slice(index+1).some(r=>r.substitution)
}
export function clientSelections(job: Job): Selection[] {
 return (job.selections ?? []).map(({ installation_task_id, ...s }) => ({ ...s, delegations: s.delegations?.map(d=>delegationProof(d) as import('./selection-delegation-model').SelectionDelegation), decisions: s.decisions?.filter(d=>s.revisions.some(r=>r.id===d.revision_id&&r.status!=='draft')), revisions: s.revisions.filter(r => r.status !== 'draft').map(r => { const { cost_code, ...visible } = r; return visible as SelectionRevision }), comments: s.comments.filter(c => s.revisions.some(r => r.id === c.revision_id && r.status !== 'draft')) })).filter(s => s.revisions.length > 0)
}
