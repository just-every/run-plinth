import assert from 'node:assert/strict'
import test from 'node:test'
import { createFixture, setPortalFeatures } from './helpers.mjs'

test('EST-006 — two designated clients sign one current fixed-price proposal and freeze one original baseline', async () => {
 const f = await createFixture({ now: Date.now() })
 try {
  const first = await f.invite('sam@example.com', 'Sam Builderclient')
  const second = await f.invite('taylor@example.com', 'Taylor Builderclient')
  const observer = await f.invite('observer@example.com', 'Observer')
  const outsider = await f.invite('outside@example.com', 'Outside Client')
  const agent = await f.agent()
  const post = (path, body, cookie = f.owner, extra) => f.json(path, { method: 'POST', cookie, body, ...extra })
  const ok = async (promise, status = 200) => {
   const response = await promise
   assert.equal(response.status, status, JSON.stringify(response.value))
   return response.value
  }
  const customer = (await ok(post('/api/plinth/customers', {
   kind: 'household', name: 'Household', contacts: [
    { id: 'sam', name: 'Sam Builderclient', email: 'sam@example.com' },
    { id: 'taylor', name: 'Taylor Builderclient', email: 'taylor@example.com' },
    { id: 'observer', name: 'Observer', email: 'observer@example.com' },
   ], properties: [{ id: 'oak', label: 'Site', address: '12 Example Lane' }],
  }), 201)).customer
  const { job } = await ok(post('/api/plinth/jobs', {
   name: 'Oak remodel', client_email: 'sam@example.com', customer_id: customer.id, property_id: 'oak',
   client_contact_ids: ['sam', 'taylor', 'observer'],
  }), 201)
  const root = '/api/plinth/jobs/' + job.id
  const read = async (cookie = f.owner) => (await ok(f.json(root, { cookie }))).job
  const inbox = (cookie = f.owner) => ok(f.json(root + '/quotes/proposals', { cookie }))
  const act = async (path, body, cookie = f.owner, extra) => post(root + path, {
   expected_version: (await read()).version, ...body,
  }, cookie, extra)
  const options = (await inbox()).signers
  assert.deepEqual(options.map(option => option.name).sort(), ['Observer', 'Sam Builderclient', 'Taylor Builderclient'])
  const signerIds = options.filter(option => option.name !== 'Observer').map(option => option.id)
  const expiry = (ms = 60000) => new Date(f.now() + ms).toISOString()
  const plan = {
   allowances: [{ cost_code: '06-100', amount_cents: 12000 }],
   commitment_plan: [{ cost_code: '06-100', amount_cents: 90000, description: 'Reviewed lumber allowance' }],
  }
  const offer = (expires_at = expiry()) => ({
   signer_ids: signerIds, expires_at, no_tasks_reason: 'Schedule follows the site meeting', budget: plan,
  })
  const prepare = async (description, price) => (await ok(act('/quotes', {
   lines: [
    { id: 'framing', description, cost_code: '06-100', phase: 'Remodel', category: 'material', unit: 'each', quantity: 2, unit_cents: price, cost_unit_cents: 51000 },
    { id: 'alt', description: 'Excluded balcony option', cost_code: '06-100', phase: 'Remodel', category: 'material', unit: 'each', quantity: 1, unit_cents: 280000, alternate_group: 'balcony', alternate_option: 'yes' },
   ], notes: 'Replace siding\nKeep the existing entry.', inclusions: ['Jobsite cleanup'], exclusions: ['Painting'],
  }))).record
  const action = (row, verb) => `/quotes/${row.id}/${verb}`
  const present = async (quote, body = offer()) => (await ok(act(action(quote, 'present'), body))).record
  const signature = (row, name = 'Sam Builderclient') => ({ digest: row.digest, confirm: true, name })
  const sign = (row, cookie = first, name) => act(action(row, 'sign'), signature(row, name), cookie)
  const file = (row, cookie) => f.request(root + action(row, 'document.html'), { cookie })
  const refused = async (request, status, error) => {
   const before = await read()
   const rows = (await inbox()).proposals
   const result = await request()
   assert.equal(result.status, status, JSON.stringify(result.value))
   if (error) assert.equal(result.value.error, error)
   assert.deepEqual(await read(), before, 'A refusal leaves the job and budget unchanged')
   assert.deepEqual((await inbox()).proposals, rows, 'A refusal leaves the proposals unchanged')
  }

  const expiredQuote = await prepare('First estimate', 100000)
  await refused(() => act(action(expiredQuote, 'present'), { ...offer(), signer_ids: [crypto.randomUUID()] }), 403, 'proposal_signer')
  await refused(() => act(action(expiredQuote, 'present'), offer(), f.owner, { token: agent }), 403)
  await refused(() => act(action(expiredQuote, 'present'), { ...offer(), budget: { allowances: [{ cost_code: '06-100', amount_cents: 500000 }] } }), 400)
  const expired = await present(expiredQuote, offer(expiry(1000)))
  assert.equal((await file(expired, first)).status, 409)
  assert.equal((await sign(expired)).value.record.signatures.length, 1)
  f.setNow(f.now() + 1000)
  assert.equal((await inbox(second)).proposals[0].status, 'expired')
  await refused(() => sign(expired, second, 'Taylor Builderclient'), 409, 'proposal_expired')
  assert.equal((await read()).status, 'quoting')
  assert.equal((await read()).budgets, undefined)

  const needsRevision = await present(await prepare('Estimate requiring clarification', 110000))
  const revisionRequest = await ok(act(action(needsRevision, 'request-revision'), {
   digest: needsRevision.digest, reason: 'Please clarify which wall is included.',
  }, second))
  assert.equal(revisionRequest.record.status, 'revision requested')
  assert.equal(revisionRequest.record.decision.by.name, 'Taylor Builderclient')
  await refused(() => sign(needsRevision), 409, 'proposal_revision_requested')

  const older = await present(await prepare('Revised estimate', 110000))
  const currentQuote = await prepare('Final framing <north>', 125000)
  assert.equal((await inbox(first)).proposals.find(row => row.id === older.id).status, 'superseded')
  await refused(() => sign(older), 409, 'proposal_superseded')
  const current = await present(currentQuote)
  const maySign = action(current, 'sign')
  const firstSignature = signature(current)
  const clientDoc = (await inbox(first)).proposals.find(row => row.id === current.id)
  assert.deepEqual(clientDoc.document, current.document)
  assert.equal(current.digest, Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(current.document)))).toString('hex'))
  assert.equal(clientDoc.plan, undefined)
  assert.equal(clientDoc.signer_versions, undefined)
  assert.deepEqual(clientDoc.document.lines, [{ description: 'Final framing <north>', quantity: 2, unit: 'each', total_cents: 250000 }])
  assert.equal((await read(first)).quotes.length, 0, 'Presentation does not publish draft estimates')
  assert.deepEqual((await inbox(observer)).proposals, [])
  assert.equal((await f.request(root + '/quotes/proposals', { cookie: outsider })).status, 404)
  assert.equal((await f.request(root + '/quotes/proposals')).status, 401)
  assert.equal((await f.request(root + '/quotes/proposals', { token: agent })).status, 403)
  await refused(() => sign(current, observer, 'Observer'), 404)
  await refused(() => sign(current, outsider, 'Outside Client'), 404)
  await refused(() => sign(current, f.owner, 'Builder'), 403)
  await refused(() => act(maySign, firstSignature, first, { headers: { origin: 'https://example.com' } }), 403, 'origin')
  await refused(() => act(maySign, { ...firstSignature, digest: older.digest }, first), 409, 'proposal_digest')
  await refused(() => act(maySign, { ...firstSignature, confirm: false }, first), 400)
  await refused(() => act(action(current, 'accept'), { method: 'signed', evidence: 'External acceptance' }), 409, 'proposal_pending')

  await setPortalFeatures(f, job.id, ['contracts'])
  assert.equal((await f.request(root + '/quotes/proposals', { cookie: first })).status, 404)
  await refused(() => sign(current), 404)
  await setPortalFeatures(f, job.id)
  const firstResult = await ok(sign(current))
  assert.equal(firstResult.record.status, 'presented')
  assert.equal(firstResult.record.signatures.length, 1)
  assert.equal((await read()).status, 'quoting')
  assert.equal((await read()).budgets, undefined)
  assert.equal((await file(current, first)).status, 409)
  await refused(() => sign(current), 409, 'proposal_already_signed')

  const finalInput = { ...signature(current, 'Taylor Builderclient'), expected_version: (await read()).version }
  const final = () => post(root + maySign, finalInput, second)
  const responses = await Promise.all([final(), final()])
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409])
  const completed = responses.find(response => response.status === 200).value.record
  assert.equal(completed.status, 'signed')
  assert.deepEqual(completed.document, current.document)
  assert.deepEqual(completed.signatures.map(s => s.signed_by.name), ['Sam Builderclient', 'Taylor Builderclient'])
  for (const evidence of completed.signatures) {
   assert.equal(evidence.document_digest, current.digest)
   assert.equal(evidence.consent, current.document.consent)
   assert.ok(Date.parse(evidence.signed_by.at) < Date.parse(current.document.expires_at))
  }
  await refused(() => sign(current, second, 'Taylor Builderclient'), 409, 'proposal_signed')
  const active = await read()
  assert.equal(active.status, 'active')
  assert.equal(active.quotes.filter(quote => quote.status === 'accepted').length, 1)
  assert.equal(active.quotes.at(-1).acceptance.method, 'electronic signature')
  assert.equal(active.approvals.filter(approval => approval.kind === 'quote').length, 1)
  assert.equal(active.budgets.length, 1)
  const baseline = active.budgets[0]
  assert.equal(baseline.contract_cents, 250000)
  assert.deepEqual(baseline.source, { kind: 'quote', id: current.id, revision: current.document.revision })
  assert.deepEqual(baseline.schedule, { kind: 'none', reason: 'Schedule follows the site meeting' })
  assert.deepEqual(baseline.allowances, plan.allowances)
  assert.deepEqual(baseline.commitment_plan, plan.commitment_plan)
  assert.deepEqual(baseline.billing_lines, [{ id: 'quote:framing', cost_code: '06-100', description: 'Final framing <north>', scheduled_cents: 250000 }])
  assert.equal(baseline.codes[0].cost_cents, 102000)
  assert.equal(active.continuity.length, 1)

  const signedFile = await file(current, first)
  assert.equal(signedFile.status, 200)
  assert.match(signedFile.headers.get('content-disposition'), /^attachment;/)
  assert.equal(signedFile.headers.get('cache-control'), 'private, no-store')
  const html = await signedFile.text()
  for (const evidence of [current.digest, 'Final framing &lt;north&gt;', 'Sam Builderclient', 'Taylor Builderclient', 'Jobsite cleanup', 'Painting', '2,500.00']) {
   assert.ok(html.includes(evidence), evidence)
  }
  assert.ok(!html.includes('Excluded balcony option') && !html.includes('Reviewed lumber allowance'))
  assert.equal((await file(current, observer)).status, 404)
  assert.equal((await file(current, outsider)).status, 404)
  f.setNow(Date.parse(current.document.expires_at) + 1)
  assert.equal(await (await file(current, second)).text(), html, 'Both signers get the same immutable copy after expiry')
  const claim = await ok(act('/claims', { description: 'First draw', cumulative_cents: 100000 }))
  assert.equal(claim.record.reconciliation.accepted_quote_id, current.id)
  assert.equal(claim.record.reconciliation.budget_revision, 1)
  assert.equal(claim.record.reconciliation.contract_cents, 250000)
 } finally {
  await f.close()
 }
})
