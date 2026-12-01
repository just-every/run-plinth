import assert from 'node:assert/strict'
import test from 'node:test'
import { createActiveJob, createFixture } from './helpers.mjs'
import { costFixture } from './cost-support.mjs'

test('AGENT-002 — compare late-delivery recoveries and publish one confirmed, current option as the builder', async () => {
 const f = await createFixture({ now: Date.parse('2026-11-06T12:00:00Z') })
 try {
  const c = await costFixture(f)
  const crewResult = await c.api('/resources', { name: 'Finish crew', kind: 'crew', capacity: 1, reason: 'One company crew' })
  assert.equal(crewResult.status, 201)
  const crew = crewResult.value.resource
  const instant = (day, hour) => `2026-11-${day}T${hour}:00:00.000Z`
  const calendar = { weekdays: [1, 2, 3, 4, 5], start_hour: 8, end_hour: 17, holidays: [] }
  const tasks = [
   { id: 'recovery-install', description: 'Install framing package', trade: 'Framing', start: instant('09', '08'), duration_minutes: 240 },
   { id: 'recovery-finish', description: 'Finish independent room', trade: 'Finishes', start: instant('10', '08'), duration_minutes: 480, resources: [{ resource_id: crew.id, units: 1 }] },
   { id: 'recovery-handover', description: 'Client handover', trade: 'Builder', start: instant('10', '08'), duration_minutes: 0, milestone: true, predecessors: [{ id: 'recovery-install', lag_minutes: 0 }, { id: 'recovery-finish', lag_minutes: 0 }] },
  ]
  const schedule = await c.ok('/schedule/preview', { calendar, tasks })
  await c.ok('/schedule/publish', { calendar, tasks, digest: schedule.preview.digest })
  await c.ok('/schedule-baseline', { name: 'Original handover', reason: 'Accepted builder schedule' })
  await c.ok(`/orders/${c.order.id}/promise`, { promised_on: '2026-11-12', reason: 'Supplier moved the remaining framing package to Thursday' })
  const forecast = await c.ok('/costs/forecasts', {
   as_of: '2026-11-06', source_as_of: 'Reviewed open PO and remaining work',
   codes: [
    { cost_code: '06-100', remaining_quantity: '0', minutes_per_unit: '0', labor_hour_cents: 0, outstanding_commitment_cents: 100000, unbought_cents: 0, risk_cents: 0, reference: 'Current framing commitment' },
    { cost_code: '01-100', remaining_quantity: '10', minutes_per_unit: '60', labor_hour_cents: 5000, outstanding_commitment_cents: 0, unbought_cents: 0, risk_cents: 0, reference: 'Ten hours of remaining labor' },
   ],
  })
  const input = { order_id: c.order.id, delayed_task_id: 'recovery-install', pull_task_id: 'recovery-finish', wait_cost_cents: 12500, pull_cost_cents: 7500, cost_reference: 'Supplier standby estimate and crew remobilization quote' }
  const preview = '/schedule-recovery/preview', publish = '/schedule-recovery/publish'
  const client = await f.invite(c.job.client_email)
  const initial = await c.read()
  const { comparison } = await c.ok(preview, input)
  const [wait, pull] = comparison.options
  assert.equal(comparison.forecast.id, forecast.record.id)
  assert.equal(comparison.delivery_start, instant('12', '08'))
  assert.deepEqual(comparison.options.map(option => [option.kind, option.plan.completion_before, option.plan.completion_after, option.added_cost_cents, option.projected_cost_cents, option.projected_margin_cents]), [
   ['wait', instant('10', '16'), instant('13', '11'), 12500, 162500, 137500],
   ['pull_forward', instant('10', '16'), instant('12', '12'), 7500, 157500, 142500],
  ])
  assert.equal(wait.plan.tasks.find(task => task.id === 'recovery-finish').start, instant('12', '12'))
  assert.equal(pull.plan.tasks.find(task => task.id === 'recovery-finish').start, instant('09', '08'))
  for (const option of comparison.options) {
   assert.equal(option.window_fits, true)
   assert.deepEqual(option.plan.conflicts, [])
   assert.deepEqual(option.confirmations.map(item => item.id), ['supplier', 'trade:recovery-install', 'trade:recovery-finish', 'client'])
  }
  assert.deepEqual(await c.read(), initial, 'Comparison leaves the booked schedule, approvals and purchase order untouched')

  const fallback = await c.ok(preview, { ...input, remaining_uncommitted_cents: 50000 })
  assert.deepEqual(fallback.comparison.forecast, { kind: 'estimate', actual_cents: 0, open_commitment_cents: 100000, uncommitted_cents: 50000, final_cents: 150000, margin_cents: 150000 })
  assert.equal(fallback.comparison.options[1].projected_margin_cents, 142500)
  assert.equal((await c.act(preview, { ...input, pull_task_id: 'recovery-install' })).value.error, 'recovery_dependency')

  const approval = {
   ...input, option: pull.kind, digest: pull.digest, revision_name: 'Shorten delivery delay', reason: 'Builder reviewed the supplier and trade responses',
   confirmations: { supplier: 'Supplier call note Thursday opening', 'trade:recovery-install': 'Framing crew Thursday confirmation', 'trade:recovery-finish': 'Finishes crew Monday confirmation', client: 'Client email agrees to Thursday handover' },
  }
  const conflictJob = await createActiveJob(f, 'Other site')
  const conflict = await c.api(`/jobs/${conflictJob.id}/schedules`, { expected_version: conflictJob.version, trade: 'Cabinetry', description: 'Crew at other site', start: instant('09', '08'), end: instant('09', '10'), resources: [{ resource_id: crew.id, units: 1 }] })
  assert.equal(conflict.status, 200)
  const foreign = await c.api(`/jobs/${conflictJob.id}${preview}`, { ...input, expected_version: conflict.value.job.version })
  assert.equal(foreign.value.error, 'recovery_delivery', 'A purchase order from another job cannot be used')
  const blocked = await c.ok(preview, input)
  assert.deepEqual(blocked.comparison.options[0].plan.conflicts, [])
  assert.equal(blocked.comparison.options[1].plan.conflicts[0].reason, 'capacity')
  assert.equal((await c.act(publish, approval)).value.error, 'recovery_conflict')
  assert.equal((await c.read()).version, initial.version)
  const cancelled = await c.api(`/jobs/${conflictJob.id}/schedules/${conflict.value.record.id}/cancel`, { expected_version: conflict.value.job.version })
  assert.equal(cancelled.status, 200)

  const agent = await f.agent()
  for (const [actor, status] of [[{}, 401], [{ cookie: client }, 403], [{ token: agent }, 403]]) {
   for (const route of [preview, publish]) {
    const response = await f.json(`/api/plinth/jobs/${initial.id}${route}`, { method: 'POST', body: { ...approval, expected_version: initial.version }, ...actor })
    assert.equal(response.status, status)
   }
  }
  assert.equal((await c.act(publish, { ...approval, pull_cost_cents: 7501 })).value.error, 'recovery_review')
  assert.equal((await c.act(publish, { ...approval, confirmations: { supplier: 'Supplier call only' } })).status, 400)
  assert.equal((await c.act(publish, { ...approval, revision_name: '' })).status, 400)
  assert.deepEqual(await c.read(), initial, 'Failed publications leave no dates or approval records behind')

  await c.ok(`/orders/${c.order.id}/promise`, { promised_on: '2026-11-13', reason: 'Supplier changed the date again' })
  assert.equal((await c.act(publish, { ...approval, expected_version: initial.version })).value.error, 'stale_version')
  assert.equal((await c.act(publish, approval)).value.error, 'cost_forecast_stale')
  const refreshedInput = { ...input, remaining_uncommitted_cents: 50000 }
  const refreshed = (await c.ok(preview, refreshedInput)).comparison.options[1]
  assert.equal(refreshed.plan.completion_after, instant('13', '12'))
  const confirmed = { ...approval, ...refreshedInput, digest: refreshed.digest, confirmations: { ...approval.confirmations, supplier: 'Supplier call note Friday opening', 'trade:recovery-install': 'Framing crew Friday confirmation', client: 'Client email agrees to Friday handover' } }
  const beforePublish = await c.read()
  const published = await c.ok(publish, confirmed)
  assert.deepEqual(published.job.schedules.map(task => [task.id, task.start, task.end]), refreshed.plan.tasks.map(task => [task.id, task.start, task.end]))
  assert.deepEqual(published.job.orders, beforePublish.orders, 'Schedule approval does not change the order or record receipt')
  assert.deepEqual(published.job.schedule_baselines, beforePublish.schedule_baselines)
  assert.equal(published.job.schedule_revisions.at(-1).name, confirmed.revision_name)
  const recovery = published.job.approvals.find(item => item.kind === 'schedule.recovery')
  assert.equal(recovery.approved_by.id, initial.created_by.id)
  assert.deepEqual(recovery.snapshot, published.record)
  assert.equal(recovery.snapshot.projected_margin_cents, 142500)
  assert.equal(recovery.snapshot.confirmations.at(-1).evidence, confirmed.confirmations.client)
  assert.equal((await c.act(publish, confirmed)).status, 409, 'A reviewed decision can only be published once')
  const clientView = (await c.api(`/jobs/${initial.id}`, undefined, client)).value.job
  assert.equal(clientView.schedules.find(task => task.id === 'recovery-handover').start, instant('13', '12'))
  assert.ok(!clientView.approvals.some(item => item.kind === 'schedule.recovery'), 'The client sees the new dates without private costs or references')
 } finally {
  await f.close()
 }
})
