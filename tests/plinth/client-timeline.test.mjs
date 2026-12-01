import test from 'node:test'
import assert from 'node:assert/strict'
import { createActiveJob, createFixture, setPortalFeatures } from './helpers.mjs'

test('CLIENT-001 — household contacts and builder share searchable published record threads through the job door', async () => {
 const f = await createFixture({ now: Date.parse('2026-10-22T02:00:00Z') })
 try {
  const primaryEmail = 'timeline-primary@example.com'
  const secondEmail = 'timeline-second@example.com'
  const primary = await f.invite(primaryEmail, 'Alex Client')
  const second = await f.invite(secondEmail, 'Sam Client')
  const unrelated = await f.invite('timeline-other@example.com', 'Another client')
  const agent = await f.agent()
  const created = await post('/api/plinth/jobs', { name: 'Orchard kitchen', client_email: primaryEmail, address: '22 Example Street', time_zone: 'America/Los_Angeles' })
  assert.equal(created.status, 201)
  let job = created.value.job
  const root = `/api/plinth/jobs/${job.id}`
  const timeline = root + '/timeline'
  function post(path, body, cookie = f.owner) { return f.json(path, { method: 'POST', body, cookie }) }
  async function change(path, body = {}, token) {
   const result = await f.json(root + path, { method: 'POST', cookie: token ? undefined : f.owner, token, body: { expected_version: job.version, ...body } })
   assert.equal(result.status, 200, JSON.stringify(result.value))
   job = result.value.job
   return result.value.record
  }
  await change('/quotes', {
   lines: [{ id: 'material', description: 'Framing material', cost_code: '06-100', phase: 'Framing', category: 'material', quantity: '1', unit: 'job', unit_cents: 100000, cost_unit_cents: 70000 }],
  })
  const rate = await post('/api/plinth/pricing-rates', {
   jurisdiction: 'Synthetic construction tax', kind: 'sales', percent: '10', effective_on: '2026-01-01',
   reference: 'Reviewed fixture rate', human_reviewed: true,
  })
  assert.equal(rate.status, 201)
  const price = { basis: 'sell', as_of: '2026-10-21', rules: [], tax: { rate_id: rate.value.rate.id, taxable_line_ids: ['material'] } }
  const preview = await post(root + '/pricing/preview', { expected_version: job.version, ...price })
  assert.equal(preview.status, 200, JSON.stringify(preview.value))
  const quote = await change('/pricing/apply', { ...price, digest: preview.value.preview.digest })
  await change(`/quotes/${quote.id}/accept`, {
   method: 'signed', evidence: 'Signed quote returned by the client', schedule_choice: { kind: 'none', reason: 'Schedule planned separately' },
  })
  await change('/sov')
  const customerResult = await post('/api/plinth/customers', {
   name: 'Orchard household', kind: 'household',
   contacts: [{ id: 'second', name: 'Sam Client', email: secondEmail }],
   properties: [{ id: 'home', label: 'Home', address: '22 Example Street' }],
  })
  assert.equal(customerResult.status, 201)
  const link = { customer_id: customerResult.value.customer.id, property_id: 'home' }
  await change('/customer', { ...link, client_contact_ids: ['second'] })

  const draftLog = await change('/diary', { date: '2026-10-18', note: 'Internal draft about the bid margin' }, agent)
  const log = await change('/diary', { date: '2026-10-19', note: 'The framing inspection passed.' })
  const selectionInput = {
   room: 'Kitchen', category: 'Backsplash', allowance_cents: 20000, cost_code: '09-300',
   decision_on: '2026-11-04', lead_days: 14,
   options: [{ name: 'Matte porcelain', supplier: 'Example Supply', specifications: 'Warm white', price_cents: 18000 }],
  }
  const selection = await change('/selections', selectionInput)
  await change(`/selections/${selection.id}/present`, { revision_id: selection.revisions[0].id })
  await change(`/selections/${selection.id}/revise`, { ...selectionInput, category: 'Unpresented marble revision' })
  const invoiceInput = {
   kind: 'deposit', recipient_email: primaryEmail, due_on: '2026-11-01', terms: 'Due by check',
   description: 'Contract deposit', amount_cents: 10000,
  }
  const invoice = await change('/invoices', invoiceInput)
  await change(`/invoices/${invoice.id}/issue`)
  const draftInvoice = await change('/invoices', { ...invoiceInput, description: 'Unissued office invoice' })
  const noMail = f.messages.length
  assert.equal((await post(root + '/correspondence', { kind: 'note', body: 'Office slate margin discussion' })).status, 201)
  assert.match(JSON.stringify((await f.json(root + '/correspondence', { cookie: f.owner })).value), /Office slate margin/)

  const read = (cookie, query = '') => f.json(timeline + '?q=' + encodeURIComponent(query), { cookie })
  const replyPath = (kind, id) => `${timeline}/${kind}/${id}/replies`
  const reply = (cookie, kind, id, body) => post(replyPath(kind, id), { body }, cookie)
  assert.equal((await f.request(timeline)).status, 401)
  assert.equal((await f.request(timeline, { token: agent })).status, 403)
  assert.equal((await f.request(replyPath('diary', log.id), { method: 'POST', body: { body: 'Agent reply' }, token: agent })).status, 403)
  assert.equal((await f.request(replyPath('diary', log.id), { method: 'POST', body: { body: 'Cross-origin reply' }, cookie: primary, headers: { origin: 'https://unrelated.example' } })).status, 403)
  assert.equal((await read(unrelated)).status, 404)
  assert.equal((await reply(unrelated, 'diary', log.id, 'Unauthorized reply')).status, 404)
  assert.equal((await reply(primary, 'diary', draftLog.id, 'Draft log reply')).status, 404)
  assert.equal((await reply(primary, 'invoice', draftInvoice.id, 'Draft invoice reply')).status, 404)
  assert.equal((await reply(primary, 'selection', log.id, 'Wrong record kind')).status, 404)
  assert.equal((await reply(primary, 'diary', log.id, '   ')).status, 400)
  assert.match((await f.request(timeline, { cookie: primary })).headers.get('cache-control'), /no-store/)

  const expected = [
   ['diary', log.id, 'Alex Client', 'Will the framing stay exposed until Friday?', primary],
   ['diary', log.id, 'Builder', 'Yes, insulation starts on Monday.', f.owner],
   ['diary', log.id, 'Sam Client', 'Friday works for our walkthrough.', second],
   ['selection', selection.id, 'Sam Client', 'Can we see the porcelain in daylight?', second],
   ['invoice', invoice.id, 'Builder', 'The deposit covers the kickoff.', f.owner],
  ]
  for (const [kind, id, author, body, cookie] of expected) {
   const result = await post(replyPath(kind, id), { body, author: 'Forged author', audience_role: 'builder' }, cookie)
   assert.equal(result.status, 201)
   assert.equal(result.value.reply.author, author)
   assert.equal(result.value.reply.audience_role, cookie === f.owner ? 'builder' : 'client')
  }
  for (const cookie of [primary, second, f.owner]) {
   const result = await read(cookie)
   assert.equal(result.status, 200)
   assert.deepEqual(new Set(result.value.entries.map(e => e.id)), new Set([log.id, selection.id, invoice.id]))
   assert.deepEqual(result.value.entries.map(e => [e.kind, e.date]), [
    ['selection', '2026-10-21'], ['invoice', '2026-10-21'], ['diary', '2026-10-19'],
   ])
   for (const entry of result.value.entries) {
    assert.deepEqual(entry.replies.map(r => [r.author, r.body]),
     expected.filter(([, id]) => id === entry.id).map(([, , author, body]) => [author, body]))
   }
   for (const [query, id] of [['FRAMING friday', log.id], ['porcelain', selection.id], ['kickoff', invoice.id]]) {
    assert.deepEqual((await read(cookie, query)).value.entries.map(e => e.id), [id])
   }
   for (const query of ['margin', 'unpresented marble', 'unissued office']) assert.deepEqual((await read(cookie, query)).value.entries, [])
  }
  for (const cookie of [primary, second]) {
   assert.doesNotMatch(JSON.stringify((await f.json(root + '/correspondence', { cookie })).value), /Office slate margin/)
  }
  assert.equal(f.messages.length, noMail, 'In-app replies leave mail delivery untouched')

  const otherJob = await createActiveJob(f, 'Another job', 'timeline-other@example.com')
  const otherTimeline = `/api/plinth/jobs/${otherJob.id}/timeline`
  assert.deepEqual((await f.json(otherTimeline, { cookie: unrelated })).value.entries, [])
  assert.equal((await post(`${otherTimeline}/diary/${log.id}/replies`, { body: 'Wrong job' }, unrelated)).status, 404)
  job = await setPortalFeatures(f, job.id, ['photos', 'billing', 'selections'])
  assert.deepEqual((await read(primary)).value.entries, [])
  assert.equal((await reply(second, 'diary', log.id, 'Blocked by portal settings')).status, 404)
  job = await setPortalFeatures(f, job.id)
  assert.equal((await read(second, 'walkthrough')).value.entries[0].replies.length, 3)
  await change('/customer', { ...link, client_contact_ids: [] })
  assert.equal((await read(second)).status, 404)
  assert.equal((await reply(second, 'diary', log.id, 'Removed contact')).status, 404)
  assert.equal((await read(primary, 'walkthrough')).value.entries[0].replies.length, 3)
 } finally { await f.close() }
})
