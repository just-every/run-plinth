import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './helpers.mjs'
import { costFixture, original } from './cost-support.mjs'

test('PAY-003 — current waivers and coverage gate a second person’s manual instruction, and only recorded settlement reduces the payable', async () => {
 const f = await createFixture({ now: Date.parse('2026-10-24T12:00:00Z') })
 try {
  const c = await costFixture(f)
  const reviewer = await f.invite('payment-reviewer@example.com', 'Payments reviewer', 'admin')
  const client = await f.invite('synthetic-plinth-client@example.com')
  const api = (path, method, body) => f.json('/api/plinth' + path, { cookie: f.owner, method, body })
  const requirements = [{ trade: 'Framing', kind: 'general_liability', enforcement: 'hold' }]
  assert.equal((await api('/compliance-rules', 'PUT', { expected_version: 0, reviewers: [], requirements })).status, 200)
  assert.equal((await api('/lien-waiver-templates', 'PUT', { expected_version: 0, templates: [
   { state: 'VT', name: 'Progress waiver', form: 'conditional_progress', wording: 'Owner-provided sample progress waiver' },
  ] })).status, 200)
  let vendor = (await c.api('/vendors', { kind: 'subcontractor', name: 'Synthetic framing subcontractor', trades: ['Framing'], contacts: [] })).value.vendor
  const vendorWrite = async (path, body) => {
   const result = await c.api(`/vendors/${vendor.id}${path}`, { expected_version: vendor.version, ...body })
   assert.equal(result.status, 200, JSON.stringify(result.value))
   vendor = result.value.vendor
   return result.value.record
  }
  const insure = async (reference, expires_on) => {
   const evidence = await vendorWrite('/compliance', { kind: 'general_liability', issuer: 'Sample carrier', reference,
    effective_on: '2026-10-01', expires_on, document: original })
   await vendorWrite(`/compliance/${evidence.id}/review`, { decision: 'verified', note: 'Reviewed original coverage' })
  }
  await vendorWrite('/qualifications', { trade: 'Framing', status: 'qualified', evidence: 'Reviewed trade references' })
  await insure('October policy', '2026-10-24')
  const { record: sub } = await c.ok('/subcontracts', { vendor_id: vendor.id, trade: 'Framing',
   scope: 'Framing labor', contact_ids: [], awarded_on: '2026-10-23', amount_cents: 80_000 })
  const scope = `/subcontracts/${sub.id}`
  await c.ok(scope + '/release')
  await c.ok(scope + '/lien', { state: 'VT' })
  await c.ok(scope + '/retainage', { contract_reference: 'Signed framing terms', rate_bps: 1000,
   milestones: [{ id: 'frame', name: 'Framing complete', completion_requirements: [], waiver_requirements: [] }] })
  const { record: draw } = await c.ok(scope + '/draws', { through_date: '2026-10-23', amount_cents: 40_000 })
  const drawPath = `${scope}/draws/${draw.id}`
  await c.ok(drawPath + '/exception', { reason: 'Allow bill posting while the signed waiver is collected' })
  const { record: order } = await c.ok('/orders', { supplier: vendor.name, description: 'Framing progress',
   source: { kind: 'award', subcontract_id: sub.id }, lines: [{ id: 'work', cost_code: '06-100', description: 'Framing', quantity: '1', unit: 'lot', unit_cents: 40_000 }] })
  await c.ok(`/orders/${order.id}/issue`)
  await c.ok(`/orders/${order.id}/receive`, { lines: [{ line_id: 'work', quantity: '1' }], reference: 'Accepted framing work' })
  await c.read()
  const receipt = c.job.orders.find(row => row.id === order.id).receipts[0]
  const line = { cost_code: '06-100', description: 'Partial framing invoice', subtotal_cents: 30_000, taxable: false,
   matches: [{ order_id: order.id, receipt_id: receipt.id, cost_code: '06-100', draw_id: draw.id, amount_cents: 30_000 }] }
  const { record: bill } = await c.ok('/costs/bills', { ...c.bill('Framing invoice 1'), vendor: vendor.name, lines: [line] })
  await c.ok(`/costs/bills/${bill.id}/post`)
  await c.read()

  const payablesPath = scope + '/payables'
  const action = `${payablesPath}/${draw.id}`
  const url = `/api/plinth/jobs/${c.job.id}${payablesPath}`
  const review = async () => {
   const response = await f.json(url, { cookie: reviewer })
   assert.equal(response.status, 200)
   return response.value.payables[0]
  }
  const release = (cookie = reviewer, amount_cents = 27_000) =>
   c.act(action + '/release', { reviewed_version: c.job.version, amount_cents }, cookie)
  assert.equal((await release()).value.error, 'waiver_required', 'The bill-posting exception does not authorize payment')
  const figures = { amount_cents: 40_000, through_date: '2026-10-23' }
  const waiverPath = drawPath + '/waivers'
  const { record: waiver } = await c.ok(waiverPath, { party_id: vendor.id, kind: 'conditional' })
  await c.ok(`${waiverPath}/${waiver.id}/release`, { ...figures, signer_name: 'Framing representative', document: original })
  assert.equal((await release()).value.error, 'waiver_required', 'A received release still needs human review')
  await c.ok(`${waiverPath}/${waiver.id}/accept`, figures)
  f.setNow(Date.parse('2026-10-25T12:00:00Z'))
  const expired = await release()
  assert.equal(expired.status, 409)
  assert.equal(expired.value.error, 'compliance_hold')
  assert.deepEqual(expired.value.details.holds, [{ kind: 'general_liability', problem: 'expired' }])
  await insure('Replacement policy', '2027-10-25')
  const agent = await f.agent()
  const alone = await release(f.owner)
  assert.equal(alone.status, 403)
  assert.equal(alone.value.error, 'payment_separation')
  assert.equal((await c.act(action + '/release', { amount_cents: 27_000 }, f.owner, agent)).status, 403)
  assert.equal((await review()).payable_cents, 27_000)
  assert.equal((await release(reviewer, 26_999)).value.error, 'payment_changed')
  assert.equal(await c.read().then(job => job.approvals.filter(a => a.kind === 'cost.supplier_payment.release').length), 0)

  const attempts = await Promise.all([release(), release()])
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409])
  const instruction = attempts.find(result => result.status === 200).value.record.instruction
  assert.equal(instruction.payee, vendor.name)
  assert.equal(instruction.amount_cents, 27_000)
  assert.equal(instruction.retained_cents, 3_000)
  assert.equal(instruction.released_by.name, 'Payments reviewer')
  assert.deepEqual(instruction.waiver_ids, [waiver.id])
  const download = `${url}/${draw.id}/instructions/${instruction.id}`
  const first = await f.request(download, { cookie: reviewer })
  assert.equal(first.status, 200)
  assert.match(first.headers.get('content-disposition'), /attachment.*\.json/)
  const bytes = await first.text()
  assert.deepEqual(JSON.parse(bytes), instruction)
  assert.equal(await (await f.request(download, { cookie: reviewer })).text(), bytes)
  for (const credentials of [{ cookie: client }, { token: agent }]) {
   assert.equal((await f.request(url, credentials)).status, 403)
   assert.equal((await f.request(download, credentials)).status, 403)
  }
  assert.equal((await f.request(download.replace(`/subcontracts/${sub.id}`, '/subcontracts/foreign'), { cookie: reviewer })).status, 404)
  assert.equal((await review()).payable_cents, 27_000)
  assert.equal((await c.ledger()).totals.payable_cents, 27_000)
  const versionAfterRelease = c.job.version + 1
  assert.equal((await c.read()).version, versionAfterRelease, 'Downloads did not write or repeat the release')
  assert.equal((await c.act(drawPath + '/payment')).value.error, 'payment_handoff')
  const settlement = { instruction_id: instruction.id, amount_cents: 27_000, settled_on: '2026-10-25', reference: 'External check 204' }
  assert.equal((await c.act(action + '/settle', { ...settlement, amount_cents: 26_999 }, reviewer)).value.error, 'payment_amount')
  assert.equal((await c.act(action + '/settle', settlement, client)).status, 403)
  assert.equal((await review()).payable_cents, 27_000)
  const settled = await c.act(action + '/settle', settlement, reviewer)
  assert.equal(settled.status, 200, JSON.stringify(settled.value))
  await c.read()
  assert.equal((await c.act(action + '/settle', settlement, reviewer)).value.error, 'immutable')
  assert.equal(await (await f.request(download, { cookie: reviewer })).text(), bytes)
  assert.equal((await review()).payable_cents, 0)
  const ledger = await c.ledger()
  assert.equal(ledger.totals.payable_cents, 0)
  assert.equal(ledger.totals.recorded_supplier_payment_cents, 27_000)
  assert.equal(ledger.totals.posted_actual_cents, 30_000)
  assert.equal(ledger.totals.supplier_retained_cents, 3_000)
 } finally { await f.close() }
})
