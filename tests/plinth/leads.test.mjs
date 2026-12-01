import test from 'node:test'
import assert from 'node:assert/strict'
import {createFixture} from './helpers.mjs'

test('CRM-002 — a returning customer referral keeps its source and converts to exactly one linked job', async () => {
 const f = await createFixture()
 try {
  const api = (path, options) => f.json('/api/plinth' + path, {cookie:f.owner, ...options})
  const post = (path, body, options) => api(path, {method:'POST', body, ...options})
  const update = (path, body, options) => api(path, {method:'PUT', body, ...options})
  const client = await f.invite('returning-lead@example.com', 'Returning client')
  const estimator = await f.invite('lead-estimator@example.com', 'Lead estimator', 'admin')
  const person = (await api('/team')).value.team.find(row => row.email === 'lead-estimator@example.com')
  assert.equal((await update('/team/' + person.id, {expected_version:0, role:'estimator', job_ids:[]})).status, 200)
  const agent = await f.agent()
  const directory = await post('/customers', {
   name:'Rivera household', kind:'household',
   contacts:[{id:'returning', name:'Rivera client', email:'returning-lead@example.com'}],
   properties:[{id:'home', label:'Home', address:'12 Auburn Lane'}],
  })
  assert.equal(directory.status, 201)
  const customer = directory.value.customer
  const past = await post('/jobs', {
   name:'Completed porch', client_email:'returning-lead@example.com', address:'',
   customer_id:customer.id, property_id:'home', client_contact_ids:['returning'],
  })
  assert.equal(past.status, 201)

  const referral = {
   name:'Returning kitchen project', contact_name:'Rivera client', contact_email:'Returning-Lead@Example.com',
   source:'referral', referred_by:'Morgan Chen', estimator_id:person.id, next_action:'Book a site visit',
  }
  assert.equal((await f.request('/api/plinth/leads')).status, 401)
  assert.equal((await post('/leads', referral, {cookie:client})).status, 403)
  assert.equal((await post('/leads', referral, {token:agent})).status, 403)
  assert.equal((await post('/leads', {...referral, estimator_id:'missing'})).status, 400)
  const created = await post('/leads', referral)
  assert.equal(created.status, 201)
  const initial = created.value.lead
  assert.equal(initial.source, 'referral')
  assert.equal(initial.contact_email, 'returning-lead@example.com')
  const path = '/leads/' + initial.id
  const unassigned = await post('/leads', {name:'Private extension', contact_name:'Other prospect', contact_email:'other-lead@example.com'})
  assert.equal(unassigned.status, 201)
  assert.deepEqual((await api('/leads', {cookie:estimator})).value.leads.map(row => row.id), [initial.id])
  assert.equal((await api('/leads/' + unassigned.value.lead.id, {cookie:estimator})).status, 404)
  assert.equal((await api(path + '/matches', {cookie:estimator})).status, 403)
  assert.equal((await update(path, {expected_version:initial.version, stage:'won'}, {cookie:estimator})).status, 403)
  assert.equal((await post(path + '/convert', {expected_version:initial.version})).value.error, 'lead_not_won')

  const edited = await update(path, {
   expected_version:initial.version, stage:'qualified', next_action:'Site visit booked for Tuesday',
  }, {cookie:estimator})
  assert.equal(edited.status, 200)
  assert.equal(edited.value.lead.next_action, 'Site visit booked for Tuesday')
  assert.equal((await update(path, {expected_version:initial.version, stage:'won'})).status, 409)
  const won = await update(path, {expected_version:edited.value.lead.version, stage:'won'})
  assert.equal(won.status, 200)
  assert.equal(won.value.lead.referred_by, 'Morgan Chen')

  const matching = await api(path + '/matches')
  assert.equal(matching.status, 200)
  assert.deepEqual(matching.value.matches.map(({customer_id, contact_id, properties}) =>
   [customer_id, contact_id, properties.map(property => property.id)]), [[customer.id, 'returning', ['home']]])
  const conversion = {expected_version:won.value.lead.version, customer_id:customer.id, contact_id:'returning', property_id:'home'}
  assert.equal((await post(path + '/convert', conversion, {cookie:estimator})).status, 403)
  assert.equal((await post(path + '/convert', {expected_version:conversion.expected_version})).value.error, 'contact_match')
  assert.equal((await post(path + '/convert', {...conversion, property_id:'unknown'})).status, 400)
  assert.equal((await api('/jobs')).value.jobs.length, 1)

  const attempts = await Promise.all([post(path + '/convert', conversion), post(path + '/convert', conversion)])
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 201])
  const jobId = attempts[0].value.job_id
  assert.ok(jobId)
  assert.equal(attempts[1].value.job_id, jobId)
  const replay = await post(path + '/convert', conversion)
  assert.equal(replay.status, 200)
  assert.equal(replay.value.job_id, jobId)
  const lead = (await api(path)).value.lead
  assert.equal(lead.job_id, jobId)
  assert.equal(lead.source, 'referral')
  assert.equal(lead.referred_by, 'Morgan Chen')
  assert.equal(lead.estimator_id, person.id)

  const jobs = (await api('/jobs')).value.jobs
  assert.equal(jobs.length, 2)
  const job = jobs.find(row => row.id === jobId)
  assert.equal(job.status, 'quoting')
  assert.equal(job.customer_id, customer.id)
  assert.equal(job.property_id, 'home')
  assert.equal(job.address, '12 Auburn Lane')
  assert.deepEqual(job.client_contact_ids, ['returning'])
  assert.equal((await api('/jobs/' + jobId, {cookie:client})).status, 200)
  assert.equal((await api(path, {cookie:client})).status, 403)
  const saved = (await api('/customers')).value.customers
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0], customer, 'A returning customer and their contact are reused without directory writes')
 } finally { await f.close() }
})

test('CRM-002 — manual lead conversion creates its customer and site together and follows job erasure', async () => {
 const f = await createFixture()
 try {
  const api = (path, method = 'GET', body) => f.json('/api/plinth' + path, {cookie:f.owner, method, body})
  const created = await api('/leads', 'POST', {
   name:'New sunroom project', contact_name:'New prospect', contact_email:'manual-lead@example.com', source:'manual',
  })
  assert.equal(created.status, 201)
  const path = '/leads/' + created.value.lead.id
  const won = await api(path, 'PUT', {expected_version:created.value.lead.version, stage:'won'})
  assert.equal(won.status, 200)
  assert.deepEqual((await api(path + '/matches')).value.matches, [])
  assert.equal((await api(path + '/convert', 'POST', {expected_version:won.value.lead.version})).status, 400)
  assert.deepEqual((await api('/customers')).value.customers, [])
  assert.deepEqual((await api('/jobs')).value.jobs, [])

  const addressed = await api(path, 'PUT', {expected_version:won.value.lead.version, address:'35 Sunset Drive'})
  assert.equal(addressed.status, 200)
  const body = {expected_version:addressed.value.lead.version}
  const attempts = await Promise.all([api(path + '/convert', 'POST', body), api(path + '/convert', 'POST', body)])
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 201])
  const jobId = attempts[0].value.job_id
  assert.equal(attempts[1].value.job_id, jobId)
  const customers = (await api('/customers')).value.customers
  assert.equal(customers.length, 1)
  const [customer] = customers
  assert.equal(customer.contacts.length, 1)
  assert.equal(customer.contacts[0].email, 'manual-lead@example.com')
  assert.equal(customer.properties.length, 1)
  const jobs = (await api('/jobs')).value.jobs
  assert.equal(jobs.length, 1)
  const [job] = jobs
  assert.equal(job.id, jobId)
  assert.equal(job.customer_id, customer.id)
  assert.equal(job.property_id, customer.properties[0].id)
  assert.equal(job.address, '35 Sunset Drive')
  assert.equal((await api(path)).value.lead.source, 'manual')

  assert.equal((await api('/jobs/' + job.id, 'DELETE', {expected_version:job.version})).status, 200)
  assert.equal((await api(path)).status, 404)
  assert.equal((await api(path + '/convert', 'POST', body)).status, 404)
  assert.deepEqual((await api('/jobs')).value.jobs, [])
 } finally { await f.close() }
})
