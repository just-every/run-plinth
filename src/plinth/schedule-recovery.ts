import { canReviewRecovery } from './auth'
import { recoveryCostBasis } from './cost-forecast'
import { digest } from './cost-model'
import { active, cents, need, object, recordApproval, stamp, sum, text, type Actor, type Input, type Job, type Schedule } from './model'
import { fulfillment } from './purchase-order-model'
import { latestActual } from './schedule-baseline-model'
import { recordRevision } from './schedule-baselines'
import { nextWork, workingCalendar, workingMinutes } from './schedule-calendar'
import { previewSchedule, publishSchedule } from './schedule-plan'
import { resourceConflicts, scopedConflicts } from './schedule-resources'
import type { ScheduleResource } from './schedule-resource-model'
import { wallClock, zonedInstant } from './time-zone'

type Confirmation = { id: string; label: string }
type RecoveryOption = {
 kind: 'wait' | 'pull_forward'
 plan: Awaited<ReturnType<typeof previewSchedule>>
 added_cost_cents: number
 projected_cost_cents: number
 projected_margin_cents: number
 confirmations: Confirmation[]
 window_fits: boolean
 digest: string
}

function requireRecoveryAccess(actor: Actor) {
 need(canReviewRecovery(actor), 'Sign in as a builder with schedule and cost access to review recovery', 403, 'forbidden')
}

function affectedTasks(booked: Schedule[], start: string): Set<string> {
 const affected = new Set([start])
 for (const parent of affected) for (const task of booked) {
  if (task.predecessors?.some(dependency => dependency.id === parent)) affected.add(task.id)
 }
 return affected
}

export type RecoveryComparison = Awaited<ReturnType<typeof previewRecovery>>['comparison']

export async function previewRecovery(job: Job, actor: Actor, input: Input, all: Job[], catalog: ScheduleResource[]) {
 requireRecoveryAccess(actor); active(job)
 const order = job.orders.find(row => row.id === input.order_id)
 need(order?.status === 'issued' && order.promised_on && fulfillment(order).outstanding_cents > 0,
  'Choose an issued purchase order with an outstanding delivery and a recorded supplier promise', 409, 'recovery_delivery')
 const booked = job.schedules.filter(task => task.status === 'booked')
 const delayed = booked.find(task => task.id === input.delayed_task_id)
 const pull = booked.find(task => task.id === input.pull_task_id)
 need(delayed && pull && !delayed.milestone && !pull.milestone && !latestActual(job, delayed.id) && !latestActual(job, pull.id),
  'Choose two booked work tasks with no recorded actual start', 409, 'recovery_tasks')
 const delayedPath = affectedTasks(booked, delayed.id), pullPath = affectedTasks(booked, pull.id)
 need(!delayedPath.has(pull.id) && !pullPath.has(delayed.id), 'Choose work independent of the delivery-dependent task', 409, 'recovery_dependency')
 const movable = new Set([...delayedPath, ...pullPath])
 const calendar = workingCalendar(job.schedule_calendar, job.time_zone), zone = calendar.time_zone ?? 'UTC'
 const deliveryStart = new Date(nextWork(zonedInstant(order.promised_on, 0, zone), calendar)).toISOString()
 const todayStart = zonedInstant(wallClock(Date.now(), zone).date, 0, zone)
 const windowStart = new Date(nextWork(Math.max(todayStart, Date.parse(delayed.start)), calendar)).toISOString()
 need(deliveryStart > windowStart, 'The supplier promise must leave a working window after the delayed task was due to start', 409, 'recovery_window')
 const tasks = job.schedules.map(task => {
  if (!movable.has(task.id) || task.duration_minutes !== undefined || latestActual(job, task.id)) return task
  const duration = workingMinutes(Date.parse(task.start), Date.parse(task.end), calendar)
  need(Number.isInteger(duration) && duration > 0, 'Give the affected booking a working duration in the schedule planner first', 409, 'recovery_duration')
  return { ...task, duration_minutes: duration }
 })
 const costReference = text(input.cost_reference, 'Added cost estimate reference', 1000)
 const base = await recoveryCostBasis(job, input.remaining_uncommitted_cents)
 const waitCost = cents(input.wait_cost_cents, 'Waiting cost')
 const pullCost = cents(input.pull_cost_cents, 'Pull-forward cost')
 const reviewedInputs = { job_id: job.id, order_id: order.id, delayed_task_id: delayed.id, pull_task_id: pull.id, costReference, base, waitCost, pullCost }
 const proposal = (pullStart: string) => ({
  calendar, tasks: tasks.map(task => task.id === delayed.id ? { ...task, start: deliveryStart } : task.id === pull.id ? { ...task, start: pullStart } : task),
 })

 // Compute the delivery-dependent finish with the same calendar and predecessors used to publish.
 const pullInput = proposal(windowStart)
 const pullPlan = await previewSchedule(job, actor, pullInput, all, movable)
 const delayedFinish = pullPlan.tasks.find(task => task.id === delayed.id)!.end
 const waitInput = proposal(pull.start > delayedFinish ? pull.start : delayedFinish)
 const waitPlan = await previewSchedule(job, actor, waitInput, all, movable)
 const pulled = pullPlan.tasks.find(task => task.id === pull.id)!

 async function option(kind: RecoveryOption['kind'], plan: RecoveryOption['plan'], added: number, windowFits: boolean): Promise<RecoveryOption> {
  const conflicts = [...plan.conflicts, ...resourceConflicts(catalog, all, { ...job, schedules: plan.tasks })]
  plan.conflicts = scopedConflicts(conflicts, actor)
  const confirmations: Confirmation[] = [
   { id: 'supplier', label: `Delivery timing and terms from ${order!.supplier}` },
   ...plan.tasks.filter(task => task.status === 'booked' && !task.milestone && booked.some(old => old.id === task.id && (old.start !== task.start || old.end !== task.end)))
    .map(task => ({ id: 'trade:' + task.id, label: `Availability from ${task.trade} for ${task.description}` })),
  ]
  if (plan.completion_after !== plan.completion_before) confirmations.push({ id: 'client', label: 'Client agreement to the revised handover' })
  const economics = { added_cost_cents: added, projected_cost_cents: sum([base.final_cents, added]), projected_margin_cents: sum([base.margin_cents, -added]) }
  const approvalDigest = await digest({ reviewedInputs, kind, plan: plan.digest, economics, confirmations, windowFits })
  return { kind, plan, ...economics, confirmations, window_fits: windowFits, digest: approvalDigest }
 }
 const options = await Promise.all([
  option('wait', waitPlan, waitCost, true),
  option('pull_forward', pullPlan, pullCost, pulled.start < pull.start && pulled.end <= deliveryStart),
 ])
 return {
  comparison: { order: { id: order.id, supplier: order.supplier, promised_on: order.promised_on }, delivery_start: deliveryStart, forecast: base, cost_reference: costReference, options },
  proposals: { wait: waitInput, pull_forward: pullInput }, movable,
 }
}

export async function publishRecovery(job: Job, actor: Actor, input: Input, all: Job[], catalog: ScheduleResource[]) {
 const kind = input.option
 requireRecoveryAccess(actor)
 need(kind === 'wait' || kind === 'pull_forward', 'Choose a reviewed recovery option')
 const { comparison, proposals, movable } = await previewRecovery(job, actor, input, all, catalog)
 const chosen = comparison.options.find(option => option.kind === kind)!
 need(chosen.digest === input.digest, 'The recovery assumptions changed. Compare both options again', 409, 'recovery_review')
 need(chosen.window_fits, 'The independent trade cannot finish within the late delivery window', 409, 'recovery_window')
 need(!chosen.plan.conflicts.length, 'Resolve trade and resource conflicts before publishing recovery', 409, 'recovery_conflict', { conflicts: chosen.plan.conflicts })
 const supplied = object(input.confirmations)
 const confirmations = chosen.confirmations.map(item => ({ ...item, evidence: text(supplied[item.id], item.label + ' reference', 1000) }))
 const plan = await publishSchedule(job, actor, { ...proposals[kind], digest: chosen.plan.digest }, all, movable)
 const publication = job.approvals.at(-1)!
 recordRevision(job, actor, input)
 const record = {
  publication_id: publication.id, option: kind, digest: chosen.digest, order: comparison.order,
  delayed_task_id: input.delayed_task_id, pull_task_id: input.pull_task_id, completion_before: plan.completion_before, completion_after: plan.completion_after,
  forecast: comparison.forecast, cost_reference: comparison.cost_reference, added_cost_cents: chosen.added_cost_cents,
  projected_cost_cents: chosen.projected_cost_cents, projected_margin_cents: chosen.projected_margin_cents, confirmations,
 }
 recordApproval(job, actor, 'schedule.recovery', { id: publication.id, prepared_by: stamp(actor) }, record)
 return record
}
